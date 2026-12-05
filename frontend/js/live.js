// ── ETORO LIVE VRSTVA ────────────────────────────────────────────────────────
// WebSocket transport (wss://ws.etoro.com/ws) + dispatch live cien do UI
// a cache otvorených pozícií (etoroPositionsAll, TTL 60s). REST 15s je fallback.
// Pozn.: WS watchdog setInterval ostáva zatiaľ v dashboard.js (top-level exec
// sa konsoliduje do main.js v poslednom kroku splitu).

// ── ETORO WEBSOCKET LIVE CENY ────────────────────────────────────────────────
let etoroWs = null;
let wsReconnectTimer = null;
const wsSubscribed = new Set();    // instrumentId-y odoberané na aktuálnom spojení
let wsReconcileTimer = null;
const wsLivePrices = {};           // { instrumentId: { bid, ask, last, date } }
let wsAuthenticated = false;
const lastAppliedQuoteMs = {};

let _wsLastTickMs = 0;
let _wsStatusState = '';
function setWsStatus(state) {
  // state: 'live' | 'connecting' | 'down'
  if (state === _wsStatusState && state === 'live') return; // ticky neprepisuju DOM
  _wsStatusState = state;
  const dot = document.getElementById('ws-status-dot');
  const txt = document.getElementById('ws-status-txt');
  const box = document.getElementById('ws-status');
  if (!dot || !txt) return;
  if (state === 'live') {
    dot.style.background = 'var(--up)';
    txt.textContent = 'live';
    if (box) box.title = `eToro WebSocket — live ceny (posledný tick ${new Date(_wsLastTickMs || Date.now()).toLocaleTimeString()})`;
  } else if (state === 'connecting') {
    dot.style.background = 'var(--yellow)';
    txt.textContent = 'WS…';
    if (box) box.title = 'eToro WebSocket — pripájam';
  } else {
    dot.style.background = 'var(--down)';
    txt.textContent = 'offline';
    if (box) box.title = 'eToro WebSocket odpojený — ceny len z REST (15s)';
  }
}

function wsConnect() {
  if (etoroWs && etoroWs.readyState <= 1) return;
  try {
    etoroWs = new WebSocket('wss://ws.etoro.com/ws');

    etoroWs.onopen = () => {
      console.log('eToro WS connected');
      setWsStatus('connecting');
      wsAuthenticated = false;
      // Autentifikuj s kľúčmi prvého aktívneho účtu
      wsAuth();
    };

    etoroWs.onmessage = (evt) => {
      try {
        const msg = JSON.parse(evt.data);
        if (msg.operation === 'Authenticate' && msg.success) {
          wsAuthenticated = true;
          setWsStatus('live');
          console.log('eToro WS authenticated');
          // Subscribe na všetky sledované instrumenty
          wsSubscribeAll();
          return;
        }
        for (const m of (msg.messages || [])) {
          if (m.type === 'Trading.Instrument.Rate') {
            const c = typeof m.content === 'string' ? JSON.parse(m.content) : m.content;
            const topic = m.topic || '';
            const iid = parseInt(topic.replace('instrument:', ''));
            if (wsSubscribed.has(iid)) {
              const quoteMs = liveQuoteTimeMs(c.Date);
              if (!Number.isFinite(quoteMs) || quoteMs < (lastAppliedQuoteMs[iid] ?? -Infinity)) continue;
              wsLivePrices[iid] = {
                bid:  parseFloat(c.Bid),
                ask:  parseFloat(c.Ask),
                last: parseFloat(c.LastExecution),
                date: c.Date,
              };
              _wsLastTickMs = Date.now();
              setWsStatus('live');
              onLivePriceUpdate(iid);
            }
          }
        }
      } catch(e) {}
    };

    etoroWs.onclose = () => {
      console.log('eToro WS closed, reconnect in 5s');
      setWsStatus('down');
      wsAuthenticated = false;
      clearTimeout(wsReconnectTimer);
      wsReconnectTimer = setTimeout(wsConnect, 5000);
    };

    etoroWs.onerror = (e) => { console.warn('eToro WS error', e); etoroWs.close(); };
  } catch(e) { console.warn('WS connect failed:', e); }
}

async function wsAuth() {
  try {
    const r = await fetch(`${API}/api/etoro/ws-keys?account=${activeAccount||'1'}`);
    if (!r.ok) return;
    const keys = await r.json();
    if (!keys.api_key || !keys.user_key) { console.log('WS: kľúče nedostupné, skip auth'); return; }
    if (etoroWs && etoroWs.readyState === 1) {
      etoroWs.send(JSON.stringify({
        id: crypto.randomUUID(),
        operation: 'Authenticate',
        data: { userKey: keys.user_key, apiKey: keys.api_key }
      }));
    }
  } catch(e) { console.warn('WS auth failed:', e); }
}

function wsSubscribe(instrumentId) {
  const iid = Number(instrumentId);
  if (!Number.isInteger(iid) || iid <= 0 || wsSubscribed.has(iid)) return;
  wsSubscribeIds([iid]);
}

function wsSubscribeIds(ids) {
  if (!ids.length || !wsAuthenticated || etoroWs?.readyState !== 1) return;
  etoroWs.send(JSON.stringify({
    id: crypto.randomUUID(),
    operation: 'Subscribe',
    data: { topics: ids.map(iid => `instrument:${iid}`), snapshot: true }
  }));
  for (const iid of ids) wsSubscribed.add(iid);
}

function desiredWsInstrumentIds() {
  const desired = new Set();
  const add = (symbol, instrumentId) => {
    const iid = Number(instrumentId) || instrumentIdCache[String(symbol || '').trim().toUpperCase()];
    if (Number.isInteger(iid) && iid > 0) {
      cacheInstrumentId(symbol, iid);
      desired.add(iid);
    }
  };
  const addPortfolioRows = rows => {
    for (const row of rows || []) {
      if (row) add(row.symbol, row.instrumentId);
    }
  };
  for (const item of watchlist) add(item.symbol, item.instrumentId);
  for (const data of [...Object.values(portfolioAccountData), ...Object.values(portState).map(state => state.data)]) {
    addPortfolioRows(data?.positions);
    addPortfolioRows(data?.orders);
  }
  for (const rows of Object.values(etoroPositionsAll)) addPortfolioRows(rows);
  for (const rows of Object.values(etoroOrdersAll)) addPortfolioRows(rows);
  for (const id of Object.keys(registry)) {
    add(document.getElementById(id)?.querySelector('.p-sym')?.value);
  }
  add(document.getElementById('tickerInput')?.value);
  return desired;
}

function reconcileWsSubscriptions(reconnecting = false) {
  const desired = desiredWsInstrumentIds();
  const removed = [...wsSubscribed].filter(iid => !desired.has(iid));
  if (!reconnecting && removed.length && wsAuthenticated && etoroWs?.readyState === 1) {
    etoroWs.send(JSON.stringify({
      id: crypto.randomUUID(),
      operation: 'Unsubscribe',
      data: { topics: removed.map(iid => `instrument:${iid}`) }
    }));
  }
  for (const iid of removed) {
    wsSubscribed.delete(iid);
    delete wsLivePrices[iid];
    delete lastAppliedQuoteMs[iid];
    _livePending.delete(iid);
  }
  if (reconnecting) wsSubscribed.clear();
  wsSubscribeIds([...desired].filter(iid => !wsSubscribed.has(iid)));
}

function scheduleWsReconciliation() {
  clearTimeout(wsReconcileTimer);
  wsReconcileTimer = setTimeout(() => reconcileWsSubscriptions(), 2000);
}

function wsSubscribeAll() {
  reconcileWsSubscriptions(true);
}

function rememberLiveInstruments(rows) {
  (rows || []).forEach(row => {
    if (!row) return;
    cacheInstrumentId(row.symbol, row.instrumentId);
  });
  scheduleWsReconciliation();
}

function updatePositionRowsWithLive(rows, sym, livePrice, priceObj) {
  let touched = false;
  for (const pos of (rows || [])) {
    if ((pos.symbol || '').toUpperCase() !== sym) continue;
    pos.currentRate = livePrice;
    pos._livePnl = estimatePositionLivePnl(pos, livePrice, priceObj);
    const previousClose = Number(pos._previousClose ?? pos.previousClose ?? 0);
    const units = Number(pos.units || 0);
    const direction = pos.isBuy === false ? -1 : 1;
    const dailyValuationPrice = valuationPriceForDirection(direction, livePrice, priceObj);
    if (Number.isFinite(previousClose) && previousClose > 0 && Number.isFinite(units) && units > 0) {
      pos._liveDailyPnl = (dailyValuationPrice - previousClose) * units * direction;
      pos.dailyPnl = pos._liveDailyPnl;
    }
    touched = true;
  }
  return touched;
}

function applyPredictiveLivePrice(sym, livePrice) {
  const activeSym = (document.getElementById('tickerInput')?.value || '').trim().toUpperCase();
  if (!activeSym || activeSym !== sym || !pc_lastData) return;
  if (typeof pc_refreshPositionLabels === 'function') pc_refreshPositionLabels();
  const daily = pc_lastData.daily_candles;
  if (Array.isArray(daily) && daily.length) {
    const last = daily[daily.length - 1];
    last.high = Math.max(Number(last.high) || livePrice, livePrice);
    last.low = Math.min(Number(last.low) || livePrice, livePrice);
    last.close = livePrice;
    try { pc_dailySeries?.update(last); } catch(e) {}
    try { pc_dailyMainSeries?.update(last); } catch(e) {}
  }
  const weekly = pc_lastData.candles;
  if (Array.isArray(weekly) && weekly.length) {
    const last = weekly[weekly.length - 1];
    last.high = Math.max(Number(last.high) || livePrice, livePrice);
    last.low = Math.min(Number(last.low) || livePrice, livePrice);
    last.close = livePrice;
    try { pc_realSeries?.update(last); } catch(e) {}
  }
  const status = document.getElementById('statusMsg');
  if (status) status.textContent = `✓ ${sym} · live ${fmtPrice(livePrice)} · ${new Date().toLocaleTimeString('sk')}`;
}

function liveQuoteTimeMs(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? (value < 1e12 ? value * 1000 : value) : NaN;
  if (typeof value !== 'string' || !value.trim()) return NaN;
  const text = value.trim();
  return Date.parse(/(?:Z|[+-]\d{2}:?\d{2})$/i.test(text) ? text : text + 'Z');
}

function liveIntervalMs(interval) {
  const units = { '1m': 60e3, '5m': 5 * 60e3, '15m': 15 * 60e3, '30m': 30 * 60e3,
    '1h': 60 * 60e3, '4h': 4 * 60 * 60e3, '12h': 12 * 60 * 60e3,
    '1d': 24 * 60 * 60e3, '1wk': 7 * 24 * 60 * 60e3 };
  return units[interval] || null;
}

function liveCandleBucketStart(lastTime, tickMs, interval) {
  const lastMs = typeof lastTime === 'number' ? lastTime * 1000 : Date.parse(lastTime);
  if (!Number.isFinite(lastMs) || !Number.isFinite(tickMs) || tickMs < lastMs) return null;
  if (interval === '1mo') {
    const start = new Date(lastMs), tick = new Date(tickMs);
    const months = (tick.getUTCFullYear() - start.getUTCFullYear()) * 12 + tick.getUTCMonth() - start.getUTCMonth();
    const lastDayOfTargetMonth = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + months + 1, 0)).getUTCDate();
    const bucketMs = Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + months,
      Math.min(start.getUTCDate(), lastDayOfTargetMonth), start.getUTCHours(), start.getUTCMinutes(), start.getUTCSeconds());
    return bucketMs > lastMs ? bucketMs : null;
  }
  const span = liveIntervalMs(interval);
  if (!span || tickMs < lastMs + span) return null;
  return lastMs + Math.floor((tickMs - lastMs) / span) * span;
}

function liveChartTimeFromMs(referenceTime, ms) {
  if (typeof referenceTime === 'number') return ms / 1000;
  const iso = new Date(ms).toISOString();
  return String(referenceTime).includes('T') ? iso : iso.slice(0, 10);
}

function updateLiveCandle(current, livePrice, tickMs, interval) {
  const currentMs = typeof current.time === 'number' ? current.time * 1000 : Date.parse(current.time);
  if (!Number.isFinite(tickMs) || tickMs < currentMs) return null;
  const bucketMs = liveCandleBucketStart(current.time, tickMs, interval);
  if (bucketMs != null) return { rolled: true, candle: { time: liveChartTimeFromMs(current.time, bucketMs),
    open: livePrice, high: livePrice, low: livePrice, close: livePrice } };
  return { rolled: false, candle: { ...current, high: Math.max(Number(current.high) || livePrice, livePrice),
    low: Math.min(Number(current.low) || livePrice, livePrice), close: livePrice } };
}

// WS posiela desiatky tickov za sekundu. Spracovanie každého zvlášť
// (prepočet súhrnu, SPOLU riadku a triedenia Portfólia + hlavička) stálo
// ~75 ms na tick — v staršej karte to zahltilo hlavné vlákno (53 s zo 60)
// a natívne <select> sa otvárali aj 10 s (2026-12-05). Ticky sa preto zbierajú
// a spracúvajú dávkovo; súhrnné prepočty bežia raz za dávku, nie raz za tick.
const LIVE_FLUSH_MS = 250;
const _livePending = new Set();
let _liveFlushTimer = null;

function onLivePriceUpdate(instrumentId) {
  _livePending.add(instrumentId);
  if (!_liveFlushTimer) _liveFlushTimer = setTimeout(flushLivePriceUpdates, LIVE_FLUSH_MS);
}

function flushLivePriceUpdates() {
  _liveFlushTimer = null;
  const ids = [..._livePending];
  _livePending.clear();
  const syms = new Set();
  for (const iid of ids) {
    const sym = applyLivePriceUpdate(iid);
    if (sym) syms.add(sym);
  }
  if (!syms.size && !ids.length) return;
  if (activeMainTab === 'rates') updateRatesCells();
  if (!syms.size) return;
  // Skryté Portfólio netreba patchovať: switchMainTab('portfolio') ho prekreslí
  // celé z aktuálnych dát (renderPortMainView → renderPortPanel).
  const portfolioVisible = activeMainTab === 'portfolio';
  for (const [pid, state] of Object.entries(portState)) {
    if (!state?.data) continue;
    recalcPortfolioLiveSummary(state.data);
    if (!portfolioVisible) continue;
    updatePortfolioSummaryDom(pid, state.data);
    // Filtrované/zoradené riadky raz za dávku — zdieľajú ich bunky, SPOLU aj triedenie.
    const rows = getFilteredPositions(state);
    for (const sym of syms) {
      updatePortfolioTickerRowsDom(pid, state, sym, true, rows);
      if (typeof updatePortfolioOrderRowsDom === 'function') updatePortfolioOrderRowsDom(pid, state, sym);
    }
    updatePortfolioTotalsDom(pid, state, rows);
    if (typeof reorderPortRowsIfSorted === 'function') reorderPortRowsIfSorted(pid, state, rows);
  }
  for (const data of Object.values(portfolioAccountData)) {
    if (!data || Object.values(portState).some(state => state?.data === data)) continue;
    recalcPortfolioLiveSummary(data);
  }
  updateHeaderEquities();
  if (typeof updateHomeKpiLive === 'function') updateHomeKpiLive();
}

// Aplikuje jeden tick na dáta, watchlist a grafy. Súhrnné prepočty Portfólia
// robí volajúci (flushLivePriceUpdates) raz za dávku. Vracia symbol alebo null.
function applyLivePriceUpdate(instrumentId) {
  const price = wsLivePrices[instrumentId];
  if (!price) return;
  const livePrice = [price.last, price.bid, price.ask]
    .map(Number)
    .find(v => Number.isFinite(v) && v > 0);
  if (!Number.isFinite(livePrice)) return;
  const tickMs = liveQuoteTimeMs(price.date);
  if (!Number.isFinite(tickMs) || tickMs < (lastAppliedQuoteMs[instrumentId] ?? -Infinity)) return;
  lastAppliedQuoteMs[instrumentId] = tickMs;
  const sym = symbolForInstrumentId(instrumentId);

  // 1. Watchlist sidebar — patchni len cenu/% bunky, nerob full re-render ani
  // localStorage/server save na každý tick (viacero tickov/s pri likvidnom
  // tickeri by inak stálo desiatky ms + zbytočný PUT /api/watchlist).
  // chg sa počíta proti dennému previousClose (z fetchWatchlistPrice), nie
  // tick-na-tick — inak by % po prvom ticku ukazovalo šum namiesto denného pohybu.
  for (const item of watchlist) {
    if (Number(item.instrumentId) === Number(instrumentId)) {
      item.price = livePrice;
      if (Number.isFinite(item.previousClose) && item.previousClose > 0) {
        item.chg = (livePrice - item.previousClose) / item.previousClose * 100;
      }
      if (typeof updateSidebarPriceCell === 'function') updateSidebarPriceCell(item.symbol);
    }
  }

  // 2. Dáta pozícií (Ceny tab a súhrnné DOM prepočty robí flushLivePriceUpdates)
  if (sym) {
    updatePositionRowsWithLive(etoroPositions, sym, livePrice, price);
    for (const rows of Object.values(etoroPositionsAll || {})) {
      updatePositionRowsWithLive(rows, sym, livePrice, price);
    }
    for (const state of Object.values(portState)) {
      if (!state?.data) continue;
      updatePositionRowsWithLive(state.data.positions, sym, livePrice, price);
      if (typeof updateOrderRowsWithLive === 'function') updateOrderRowsWithLive(state.data.orders, sym, livePrice);
    }
    for (const data of Object.values(portfolioAccountData)) {
      if (!data || Object.values(portState).some(state => state?.data === data)) continue;
      updatePositionRowsWithLive(data.positions, sym, livePrice, price);
      if (typeof updateOrderRowsWithLive === 'function') updateOrderRowsWithLive(data.orders, sym, livePrice);
    }
    applyPredictiveLivePrice(sym, livePrice);
  }

  // 4. Grafy — aktualizuj poslednú sviečku live cenou
  for (const [pid, r] of Object.entries(registry)) {
    const panelSym = document.getElementById(pid)?.querySelector('.p-sym')?.value?.trim()?.toUpperCase();
    if (!panelSym) continue;
    const panelIid = instrumentIdCache[panelSym];
    if (Number(panelIid) !== Number(instrumentId)) continue;
    // Aktualizuj p-price badge
    const priceEl = document.getElementById(pid)?.querySelector('.p-price');
    if (priceEl) priceEl.textContent = fmtPrice(livePrice);
    // HA is server-derived from raw OHLC, which the client does not have. Do not
    // blend a raw live price into a derived candle; a stale HA candle is truthful.
    if (r.candleSeries && r._chartData?.length && !r.indicators?.ha) {
      const last = r._chartData[r._chartData.length - 1];
      if (last) {
        try {
          const interval = document.getElementById(pid)?.querySelector('.interval-sel')?.value;
          const state = r._liveCandle?.time === last.time ? r._liveCandle : last;
          const update = updateLiveCandle(state, livePrice, tickMs, interval);
          if (!update) continue;
          if (update.rolled) r._chartData.push(update.candle);
          else r._chartData[r._chartData.length - 1] = update.candle;
          if (r._rawChartData?.length) {
            if (update.rolled) r._rawChartData.push({ ...update.candle, volume: 0 });
            else r._rawChartData[r._rawChartData.length - 1] = { ...r._rawChartData[r._rawChartData.length - 1], ...update.candle };
          }
          r._liveCandle = update.candle;
          r.candleSeries.update(update.candle);
          if (update.rolled) r.volSeries?.update({ time: update.candle.time, value: 0, color: '#00c99a22' });
        } catch(e) {}
      }
    }
    updateChartLiveBadges(pid);
  }
  return sym || null;
}

async function wsSubscribeSymbol(sym) {
  let iid = instrumentIdCache[sym];
  if (!iid) iid = await getInstrumentId(sym);
  if (desiredWsInstrumentIds().has(Number(iid))) wsSubscribe(iid);
}

// Štart WS pri inicializácii
function initWebSocket() {
  setWsStatus('connecting');
  try { wsConnect(); } catch(e) {
    console.warn('WS init failed:', e);
    setWsStatus('down');
  }
}

// Cache pozícií pre oba účty { '1': [...], '2': [...] }
const etoroPositionsAll = { '1': [], '2': [] };
const etoroPositionsFetchedAt = { '1': 0, '2': 0 };
const etoroPositionsStale = { '1': false, '2': false };
// 24h (2026-07-09, raised from 30 min), zrkadlí backend POSITIONS_CACHE_TTL —
// pri štýle max pár obchodov týždenne sa zoznam pozícií/objednávok mení
// zriedka, živé ceny idú aj tak nezávisle cez WS. Manuálne obnovenie:
// ⟳ v Portfóliu (loadPortData force=true).
const ETORO_POSITIONS_TTL_MS = 24 * 60 * 60 * 1000;
function positionsStale(acct) {
  // Pozor: NEkontrolovať podľa .length — účet bez otvorených pozícií (0 dlžka)
  // by inak vyzeral "stale" navždy a fetchoval by sa pri každom otvorení grafu.
  return etoroPositionsStale[acct] || !etoroPositionsFetchedAt[acct] || (Date.now() - etoroPositionsFetchedAt[acct]) > ETORO_POSITIONS_TTL_MS;
}

// Cache čakajúcich objednávok pre oba účty — z toho istého fetchu ako pozície
// (get_portfolio vracia orders[] vedľa positions[]), žiadne extra API volanie.
const etoroOrdersAll = { '1': [], '2': [] };

// In-flight dedup: keď viacero panelov naraz zistí "stale" (napr. Load All),
// nech zdieľajú JEDEN fetch namiesto N súbežných redundantných requestov.
const _positionsFetchInFlight = { '1': null, '2': null };

async function loadPositionsForAccount(accountId, forceRefresh = false) {
  if (!forceRefresh && _positionsFetchInFlight[accountId]) return _positionsFetchInFlight[accountId];
  const p = (async () => {
    try {
      const r = await fetch(`${API}/api/etoro/portfolio?account=${accountId}${forceRefresh ? '&refresh=1' : ''}`);
      if (!r.ok) return [];
      const data = await r.json();
      if (typeof preparePortfolioSnapshot === 'function') preparePortfolioSnapshot(data);
      etoroPositionsAll[accountId] = (data.positions || []).map(p => ({
        ...p,
        openDate: p.openDateTime ? p.openDateTime.substring(0, 10) : null,
        openTimestamp: p.openDateTime || null,
      }));
      etoroOrdersAll[accountId] = data.orders || [];
      scheduleWsReconciliation();
      etoroPositionsStale[accountId] = Boolean(data.stale);
      if (!data.stale) etoroPositionsFetchedAt[accountId] = Date.now();
      return etoroPositionsAll[accountId];
    } catch(e) { return []; }
    finally { _positionsFetchInFlight[accountId] = null; }
  })();
  _positionsFetchInFlight[accountId] = p;
  return p;
}
