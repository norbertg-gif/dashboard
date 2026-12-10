// Ticker tags are a separate presentation layer, never part of position data.
let portfolioTickerTags = { tags: [], assignments: {} };
let portfolioTagDraft = [];
let portfolioTagsBusy = false;

function portTagEscape(value) {
  return String(value).replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
}

function portTagColor(color) {
  if (!/^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(color || '')) return null;
  return color.length === 4 ? '#' + [...color.slice(1)].map(ch => ch + ch).join('') : color;
}

function portTickerTagTitle(sym) {
  const tag = portfolioTickerTags.tags.find(item => item.id === portfolioTickerTags.assignments[normalizePortSymbol(sym)]);
  return portTagEscape(tag ? `${tag.label} — Zobraziť graf v bočnom paneli` : 'Zobraziť graf v bočnom paneli');
}

function portTickerTagAttrs(sym) {
  const id = portfolioTickerTags.assignments[normalizePortSymbol(sym)];
  const tag = portfolioTickerTags.tags.find(item => item.id === id);
  const color = tag && portTagColor(tag.color);
  return color ? `class="port-ticker-tag" style="--ticker-tag-color:${color}" title="${portTagEscape(tag.label)}"` : '';
}

function renderTaggedPortfolioPanels() {
  for (const pid of Object.keys(portState)) if (portState[pid]?.data) renderPortPanel(pid);
}

async function loadPortfolioTickerTags() {
  try {
    const r = await fetch(`${API}/api/portfolio/tags`);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    portfolioTickerTags = await r.json();
    renderTaggedPortfolioPanels();
    return true;
  } catch (e) {
    setStatus(`Štítky sa nepodarilo načítať: ${e.message}`, 'err');
    return false;
  }
}

async function writePortfolioTickerTags(body, { seq = null } = {}) {
  const r = await fetch(`${API}/api/portfolio/tags`, {
    method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify(body),
  });
  if (!r.ok) {
    let message = `HTTP ${r.status}`;
    try { message = (await r.json()).detail || message; } catch (e) {}
    throw new Error(message);
  }
  const fresh = await r.json();
  // Odpoveď na medzitým prekonaný klik sa zahodí — inak by pomalší starší
  // request prepísal to, čo používateľ vybral neskôr.
  if (seq !== null && seq !== portfolioTagAssignSeq) return;
  portfolioTickerTags = fresh;
  renderTaggedPortfolioPanels();
}

// Optimistický zápis: farba naskočí hneď, server sa dorovná až potom. Dôvod je
// meraný — POST na štítky vie čakať v rade za načítavaním grafov (v teste 9 s,
// v produkcii kľudne viac, eToro volania majú 15 s timeout). Predtým bol zápis
// pod globálnym `portfolioTagsBusy`, takže po dobu čakania sa každý ďalší klik
// TICHO zahodil a v bunke sa nedialo nič — vyzeralo to ako rozbitá funkcia.
// Štítok je čisto vizuálna vrstva, takže predbehnúť server je tu bezpečné; pri
// chybe sa zmena vráti späť. `portfolioTagAssignSeq` zaručí, že odpoveď na
// starší klik neprepíše novší výber.
let portfolioTagAssignSeq = 0;

async function assignPortfolioTickerTag(sym, id) {
  const key = normalizePortSymbol(sym);
  const previous = portfolioTickerTags.assignments[key];
  const seq = ++portfolioTagAssignSeq;
  if (id) portfolioTickerTags.assignments[key] = id;
  else delete portfolioTickerTags.assignments[key];
  renderTaggedPortfolioPanels();
  try {
    await writePortfolioTickerTags({assignments: {[key]: id}}, { seq });
  } catch (e) {
    if (seq === portfolioTagAssignSeq) {
      if (previous) portfolioTickerTags.assignments[key] = previous;
      else delete portfolioTickerTags.assignments[key];
      renderTaggedPortfolioPanels();
    }
    setStatus(`Štítok sa nepodarilo uložiť: ${e.message}`, 'err');
  }
}

async function openPortfolioTagsModal() {
  if (portfolioTagsBusy) return;
  if (!await loadPortfolioTickerTags()) return;
  portfolioTagDraft = portfolioTickerTags.tags.map(tag => ({...tag}));
  renderPortfolioTagDraft();
  document.getElementById('ticker-tags-modal-bg').classList.add('open');
  document.querySelector('#ticker-tags-modal input, #ticker-tags-add')?.focus();
}

function closePortfolioTagsModal() {
  if (!portfolioTagsBusy) document.getElementById('ticker-tags-modal-bg').classList.remove('open');
}

function renderPortfolioTagDraft() {
  document.getElementById('ticker-tags-rows').innerHTML = portfolioTagDraft.map((tag, i) => `
    <div class="ticker-tag-row">
      <input aria-label="Názov štítku" maxlength="24" value="${portTagEscape(tag.label)}" oninput="portfolioTagDraft[${i}].label=this.value">
      <input aria-label="Farba štítku" type="color" value="${portTagColor(tag.color) || '#8b5cf6'}" oninput="portfolioTagDraft[${i}].color=this.value">
      <button class="btn" aria-label="Posunúť nahor" ${i === 0 ? 'disabled' : ''} onclick="movePortfolioTagDraft(${i},-1)">↑</button>
      <button class="btn" aria-label="Posunúť nadol" ${i === portfolioTagDraft.length - 1 ? 'disabled' : ''} onclick="movePortfolioTagDraft(${i},1)">↓</button>
      <button class="btn" onclick="deletePortfolioTagDraft(${i})">Zmaž</button>
    </div>`).join('');
  document.getElementById('ticker-tags-add').disabled = portfolioTagDraft.length >= 12;
}

function addPortfolioTagDraft() {
  if (portfolioTagsBusy || portfolioTagDraft.length >= 12) return;
  portfolioTagDraft.push({label:'Nový štítok',color:'#8b5cf6'});
  renderPortfolioTagDraft();
}

function deletePortfolioTagDraft(i) {
  if (portfolioTagsBusy) return;
  portfolioTagDraft.splice(i,1);
  renderPortfolioTagDraft();
}

function movePortfolioTagDraft(i, delta) {
  if (portfolioTagsBusy || !portfolioTagDraft[i + delta]) return;
  [portfolioTagDraft[i],portfolioTagDraft[i + delta]] = [portfolioTagDraft[i + delta],portfolioTagDraft[i]];
  renderPortfolioTagDraft();
}

async function savePortfolioTagsModal() {
  if (portfolioTagsBusy) return;
  portfolioTagsBusy = true;
  const controls = [...document.querySelectorAll('#ticker-tags-modal input, #ticker-tags-modal button')];
  controls.forEach(el => el.disabled = true);
  try {
    await writePortfolioTickerTags({tags:portfolioTagDraft});
    document.getElementById('ticker-tags-modal-bg').classList.remove('open');
    setStatus('Štítky uložené', 'ok');
  } catch (e) { setStatus(`Štítky sa nepodarilo uložiť: ${e.message}`, 'err'); }
  finally {
    portfolioTagsBusy = false;
    controls.forEach(el => el.disabled = false);
    renderPortfolioTagDraft();
  }
}

// ── PORTFÓLIO ────────────────────────────────────────────────────────────────
// eToro portfólio: účty, panel so stĺpcami (poradie/šírky/drag), per ticker/trade,
// filter Pozornosť, DCA karta, gain cache, analyst target lazy-load, holdings
// agregácia pre chart bordery + Rates a História taby. Súčasť splitu dashboard.js.

function fmtMoney(v) {
  const n = Number(v || 0);
  return `${n >= 0 ? '+' : ''}$${n.toFixed(2)}`;
}

function csvCell(v) {
  if (v == null) return '';
  return `"${String(v).replace(/"/g, '""')}"`;
}

// SK lokalizovaná bunka — čísla s desatinnou čiarkou, separátor stĺpcov je ;
// Excel v SK locale otvorí priamo bez "Text to columns" preprocessingu.
function csvCellSk(v) {
  if (v == null || v === '') return '';
  if (typeof v === 'number' && Number.isFinite(v)) {
    return `"${String(v).replace('.', ',')}"`;
  }
  return `"${String(v).replace(/"/g, '""')}"`;
}

let ratesData = null;
let historyData = null;
let historyLoadSeq = 0;
let historySort = { key: 'closeTimestamp', dir: -1 };

// Cache pre 52w + sentiment dáta
let ratesExtCache = {};   // { symbol: { w52h, w52l, sentiment, _ts } }
const RATES_EXT_TTL = 6 * 3600 * 1000;   // 6 hodín
const RATES_EXT_MAX = 150;               // max symbolov v cache

async function fetchRatesExt(symbols) {
  // Paralelne načítaj 52w + sentiment pre všetky symboly
  const now = Date.now();
  await Promise.allSettled(symbols.map(async sym => {
    const cached = ratesExtCache[sym];
    if (cached && (now - cached._ts) < RATES_EXT_TTL) return;
    try {
      // 52w z Yahoo Finance summary
      const r = await fetch(`${API}/api/summary?symbol=${encodeURIComponent(sym)}`);
      if (r.ok) {
        const d = await r.json();
        ratesExtCache[sym] = {
          w52h: d.w52h,
          w52l: d.w52l,
          sentiment: d.sentiment,   // 'Bullish' | 'Bearish' | 'Neutral' | null
          sentimentScore: d.sentimentScore, // 1-5
          name: d.name,
          _ts: now,
        };
      }
    } catch(e) {}
  }));
  // Evict najstaršie záznamy ak prekročíme limit
  const keys = Object.keys(ratesExtCache);
  if (keys.length > RATES_EXT_MAX) {
    keys.sort((a, b) => (ratesExtCache[a]._ts || 0) - (ratesExtCache[b]._ts || 0));
    keys.slice(0, keys.length - RATES_EXT_MAX).forEach(k => delete ratesExtCache[k]);
  }
}

let _ratesAutoTimer = null;

function startRatesAutoRefresh() {
  stopRatesAutoRefresh();
  _ratesAutoTimer = setInterval(() => {
    if (activeMainTab === 'rates') refreshRatesFromRest();
  }, 15000);
}
function stopRatesAutoRefresh() {
  if (_ratesAutoTimer) { clearInterval(_ratesAutoTimer); _ratesAutoTimer = null; }
}

// REST refresh — len doplní chýbajúce ceny, neprepisuje WS dáta
async function refreshRatesFromRest() {
  const symbols = [...new Set(watchlist.map(w => w.symbol).filter(Boolean))];
  if (!symbols.length) return;
  try {
    const r = await fetch(`${API}/api/etoro/rates-batch?symbols=${encodeURIComponent(symbols.join(','))}&account=${activeAccount||'1'}`);
    if (!r.ok) return;
    const data = await r.json();
    ratesData = data;
    // Aktualizuj len bunky — nie full re-render
    updateRatesCells();
  } catch(e) {}
}

function updateRatesCells() {
  const rows = ratesData?.rates || [];
  for (const x of rows) {
    const sym = x.symbol;
    // Preferuj WS dáta
    const iid = instrumentIdCache[sym];
    const ws = iid ? wsLivePrices[iid] : null;
    const bid  = ws ? ws.bid  : Number(x.bid  || 0);
    const ask  = ws ? ws.ask  : Number(x.ask  || 0);
    const last = ws ? ws.last : bid;
    const spread = bid && ask ? ((ask - bid) / bid * 100).toFixed(3) + '%' : '—';
    const ts = ws ? new Date().toLocaleTimeString() : (x.date ? new Date(x.date).toLocaleTimeString() : '');
    const bidEl  = document.getElementById(`rate-bid-${sym}`);
    const askEl  = document.getElementById(`rate-ask-${sym}`);
    const sprEl  = document.getElementById(`rate-spr-${sym}`);
    const tsEl   = document.getElementById(`rate-ts-${sym}`);
    if (bidEl) { bidEl.textContent = bid  ? bid.toFixed(4)  : '—'; bidEl.style.color = ws ? 'var(--up)' : ''; }
    if (askEl) { askEl.textContent = ask  ? ask.toFixed(4)  : '—'; }
    if (sprEl) { sprEl.textContent = spread; }
    if (tsEl)  { tsEl.textContent  = ts; }
  }
  // Aktualizuj timestamp v headeri
  const hdrTs = document.getElementById('rates-hdr-ts');
  if (hdrTs) hdrTs.textContent = new Date().toLocaleTimeString();
}

async function renderRatesView(force = false) {
  const el = document.getElementById('main-rates');
  if (!el) return;
  const symbols = [...new Set(watchlist.map(w => w.symbol).filter(Boolean))];
  if (!symbols.length) {
    el.innerHTML = '<div class="tool-panel"><div class="tool-toolbar"><div class="tool-title">Live ceny</div></div><div style="padding:16px;color:var(--muted);">Watchlist je prazdny.</div></div>';
    stopRatesAutoRefresh(); return;
  }
  if (force) { ratesData = null; ratesExtCache = {}; }
  if (!ratesData) {
    el.innerHTML = '<div class="tool-panel"><div class="tool-toolbar"><div class="tool-title">Live ceny</div></div><div style="padding:16px;color:var(--muted);">Načítavam...</div></div>';
  }

  try {
    const [ratesResp] = await Promise.all([
      fetch(`${API}/api/etoro/rates-batch?symbols=${encodeURIComponent(symbols.join(','))}&account=${activeAccount||'1'}`),
      fetchRatesExt(symbols),
    ]);
    if (!ratesResp.ok) throw new Error(`HTTP ${ratesResp.status}`);
    ratesData = await ratesResp.json();
  } catch(e) {
    el.innerHTML = `<div class="tool-panel"><div class="tool-toolbar"><div class="tool-title">Live ceny</div><button class="btn" onclick="renderRatesView(true)">Retry</button></div><div style="padding:16px;color:var(--red);">${escHtml(e.message)}</div></div>`;
    stopRatesAutoRefresh(); return;
  }
  startRatesAutoRefresh();

  // Prioritne použi WS dáta kde sú k dispozícii
  const rows = ratesData.rates || [];
  rows.forEach(x => {
    const iid = instrumentIdCache[x.symbol];
    const ws = iid ? wsLivePrices[iid] : null;
    if (ws) { x._wsBid = ws.bid; x._wsAsk = ws.ask; x._wsLast = ws.last; }
  });
  const stamp = new Date().toLocaleTimeString();

  const sentCol = (s, score) => {
    if (!s) return '<span style="color:var(--muted);">—</span>';
    const col = s === 'Bullish' ? 'var(--green)' : s === 'Bearish' ? 'var(--red)' : 'var(--muted)';
    const dots = score ? '●'.repeat(Math.round(score)) + '○'.repeat(5 - Math.round(score)) : '';
    return `<span style="color:${col};font-weight:700;">${s}</span>${dots ? `<span style="font-size:9px;color:${col};margin-left:4px;">${dots}</span>` : ''}`;
  };

  const w52bar = (bid, w52l, w52h) => {
    if (!w52l || !w52h || !bid) return '<span style="color:var(--muted);">—</span>';
    const pct = Math.max(0, Math.min(100, (bid - w52l) / (w52h - w52l) * 100));
    return `<div style="display:flex;align-items:center;gap:5px;font-size:10px;">
      <span style="color:var(--muted);width:42px;text-align:right;">${w52l.toFixed(2)}</span>
      <div style="flex:1;min-width:60px;height:5px;background:var(--border2);border-radius:3px;position:relative;">
        <div style="position:absolute;left:0;top:0;height:100%;width:${pct.toFixed(1)}%;background:var(--blue);border-radius:3px;"></div>
        <div style="position:absolute;left:calc(${pct.toFixed(1)}% - 3px);top:-2px;width:9px;height:9px;border-radius:50%;background:var(--blue);border:1.5px solid var(--bg2);"></div>
      </div>
      <span style="color:var(--muted);width:42px;">${w52h.toFixed(2)}</span>
    </div>`;
  };

  el.innerHTML = `<div class="tool-panel fill">
    <div class="tool-toolbar">
      <div class="tool-title">Live ceny (${rows.length})</div>
      <span id="rates-hdr-ts" style="font-size:11px;color:var(--muted);">${escHtml(stamp)}</span>
      <span style="font-size:10px;color:var(--muted2);">WS live · REST každých 15s</span>
      <button class="btn primary" onclick="renderRatesView(true)">⟳ Refresh</button>
    </div>
    <table class="tool-table"><thead><tr>
      <th>Ticker</th><th>Bid</th><th>Ask</th><th>Spread</th><th>Čas</th><th>52w Range</th><th>Sentiment</th>
    </tr></thead><tbody>
      ${rows.map(x => {
        // Preferuj WebSocket dáta — sú real-time
        const iid = instrumentIdCache[x.symbol];
        const ws  = iid ? wsLivePrices[iid] : null;
        const bid  = ws ? ws.bid  : Number(x._wsBid  || x.bid  || 0);
        const ask  = ws ? ws.ask  : Number(x._wsAsk  || x.ask  || 0);
        const spread = bid && ask ? ((ask - bid) / bid * 100).toFixed(3) + '%' : '—';
        const ts   = ws ? new Date().toLocaleTimeString() : (x.date ? new Date(x.date).toLocaleTimeString() : '—');
        const ext  = ratesExtCache[x.symbol] || {};
        const name = ext.name || watchlist.find(w=>w.symbol===x.symbol)?.name || '';
        const isLive = !!ws;
        return `<tr onclick="onSbTickerClick('${escHtml(x.symbol)}')" style="cursor:pointer;">
          <td>
            <div style="display:flex;flex-direction:column;gap:1px;">
              <div style="display:flex;align-items:center;gap:6px;">
                ${getLogoImg(x.symbol, 18)}
                <a class="port-sym ticker-link" ${tickerLinkAttrs(x.symbol, 'charts', 'watchlist')}>${escHtml(x.symbol)}</a>
                ${isLive ? '<span style="font-size:8px;font-weight:700;color:var(--up);padding:1px 4px;background:var(--up-soft);border-radius:3px;">LIVE</span>' : ''}
                ${etoroTradeBtnHtml(x.symbol, 'font-size:9px;padding:1px 5px;')}
              </div>
              ${name ? `<span style="font-size:10px;color:var(--muted);">${escHtml(name)}</span>` : ''}
            </div>
          </td>
          <td id="rate-bid-${escHtml(x.symbol)}" style="font-family:var(--font-mono);${isLive?'color:var(--up);':''}">${bid ? bid.toFixed(4) : '—'}</td>
          <td id="rate-ask-${escHtml(x.symbol)}" style="font-family:var(--font-mono);">${ask ? ask.toFixed(4) : '—'}</td>
          <td id="rate-spr-${escHtml(x.symbol)}" style="font-family:var(--font-mono);color:var(--muted);">${spread}</td>
          <td id="rate-ts-${escHtml(x.symbol)}"  style="font-family:var(--font-mono);font-size:10px;color:var(--muted2);">${ts}</td>
          <td>${w52bar(bid, ext.w52l, ext.w52h)}</td>
          <td>${sentCol(ext.sentiment, ext.sentimentScore)}</td>
        </tr>`;
      }).join('')}
    </tbody></table>
  </div>`;
}

const HIST_TYPE_KEY = 'td_hist_type';
// 'stock' zahŕňa aj ETF zámerne — pri dlhodobom investovaní je to tá istá
// kategória rozhodovania; kto chce rozlíšiť, má samostatné 'etf'.
const HIST_TYPES = [
  ['all', 'Všetko'], ['stock', 'Akcie + ETF'], ['etf', 'Len ETF'],
  ['crypto', 'Krypto'], ['other', 'Ostatné'],
];

function historyTypeMatches(t, filter) {
  const type = t?.type || 'Other';
  switch (filter) {
    case 'stock':  return type === 'Stock' || type === 'ETF';
    case 'etf':    return type === 'ETF';
    case 'crypto': return type === 'Crypto';
    case 'other':  return !['Stock', 'ETF', 'Crypto'].includes(type);
    default:       return true;
  }
}

const HIST_GROUP_KEY = 'td_hist_group';

// Zoskupenie po tituloch. Pri čiastočných zatvoreniach a viacerých tranžiach je
// riadok na obchod ťažko čitateľný — eToro to vo svojom pohľade robí rovnako.
// Kľúče sa zámerne volajú ako pri jednotlivých obchodoch (`investment`,
// `netProfit`, `openTimestamp`…), aby existujúce triedenie fungovalo bez zmien.
function historyGroupBySymbol(rows) {
  const by = new Map();
  for (const t of rows) {
    const sym = t.symbol || '?';
    let g = by.get(sym);
    if (!g) {
      g = { symbol: sym, name: t.name || sym, trades: 0, investment: 0,
            netProfit: 0, fees: 0, openTimestamp: t.openTimestamp || '',
            closeTimestamp: t.closeTimestamp || '', _days: [], type: t.type };
      by.set(sym, g);
    }
    g.trades += 1;
    g.investment += Number(t.investment || 0);
    g.netProfit += Number(t.netProfit || 0);
    g.fees += Number(t.fees || 0);
    // Prvý vstup a posledný výstup — okno, v ktorom si s titulom pracoval.
    if (t.openTimestamp && (!g.openTimestamp || t.openTimestamp < g.openTimestamp)) g.openTimestamp = t.openTimestamp;
    if (t.closeTimestamp && (!g.closeTimestamp || t.closeTimestamp > g.closeTimestamp)) g.closeTimestamp = t.closeTimestamp;
    if (t.daysHeld != null) g._days.push(Number(t.daysHeld));
  }
  return [...by.values()].map(g => ({
    ...g,
    // Percento z celkovej investovanej sumy, nie priemer percent — inak by malá
    // tranža s +200 % prebila veľkú s +2 % a číslo by nesedelo s dolármi.
    profitPct: g.investment ? g.netProfit / g.investment * 100 : null,
    daysHeld: g._days.length ? Math.round(g._days.reduce((a, b) => a + b, 0) / g._days.length) : null,
  }));
}

function historyViewRows(rows, grouped = false) {
  return (grouped ? historyGroupBySymbol(rows) : [...rows]).sort(compareHistoryRows);
}

function historyExportRows(rows, grouped = false) {
  const ordered = historyViewRows(rows);
  if (!grouped) return ordered;
  // Keep every trade, but follow the visible aggregate order between symbols.
  const bySymbol = new Map();
  for (const row of ordered) {
    const symbol = row.symbol || '?';
    if (!bySymbol.has(symbol)) bySymbol.set(symbol, []);
    bySymbol.get(symbol).push(row);
  }
  return historyViewRows(rows, true).flatMap(row => bySymbol.get(row.symbol) || []);
}

function historyStatusHtml(data) {
  const loadedAt = data.loadedAt ? new Date(data.loadedAt) : null;
  const loadedLabel = loadedAt && Number.isFinite(loadedAt.getTime())
    ? loadedAt.toLocaleString('sk-SK') : '—';
  return `<div class="history-meta">
      <span>Účet ${escHtml(data.account || '')}</span>
      <span>Načítané: <time datetime="${escHtml(data.loadedAt || '')}">${escHtml(loadedLabel)}</time></span>
    </div>
    ${data.truncated ? '<div class="history-incomplete" role="status"><strong>Neúplná história</strong><span>Súhrny aj CSV obsahujú iba načítanú časť obchodov.</span></div>' : ''}`;
}

function setHistoryGroup(v) {
  localStorage.setItem(HIST_GROUP_KEY, v);
  renderHistoryView(false);
}

function setHistoryType(v) {
  localStorage.setItem(HIST_TYPE_KEY, v);
  renderHistoryView(false);      // len prekreslenie, žiadny nový fetch
}

// KPI z filtrovanej množiny. `fallback` je serverový súhrn — použije sa len keď
// filter nie je aktívny a nič sa nefiltrovalo, aby čísla sedeli s eToro.
function historySummaryFor(rows, fallback) {
  if (!rows.length) return { count: 0, winRate: 0, netProfit: 0, fees: 0 };
  const wins = rows.filter(t => (t.netProfit || 0) > 0).length;
  const net = rows.reduce((a, t) => a + (t.netProfit || 0), 0);
  const inv = rows.reduce((a, t) => a + (t.investment || 0), 0);
  return {
    count: rows.length,
    winRate: rows.length ? wins / rows.length * 100 : 0,
    netProfit: net,
    profitPct: inv ? net / inv * 100 : null,
    fees: rows.reduce((a, t) => a + (t.fees || 0), 0),
  };
}

async function renderHistoryView(force = false) {
  const el = document.getElementById('main-history');
  if (!el) return;
  if (!historyData || force) {
    const account = String(activeAccount || '1');
    const seq = ++historyLoadSeq;
    el.innerHTML = '<div class="tool-panel"><div class="tool-toolbar"><div class="tool-title">Historia obchodov</div></div><div style="padding:16px;color:var(--muted);">Nacitavam historiu...</div></div>';
    try {
      const minDate = localStorage.getItem('td_hist_min_date') || new Date(Date.now() - 365*86400000).toISOString().slice(0,10);
      const maxDate = localStorage.getItem('td_hist_max_date') || new Date().toISOString().slice(0,10);
      const r = await fetch(`${API}/api/etoro/trade-history?account=${account}&minDate=${encodeURIComponent(minDate)}&maxDate=${encodeURIComponent(maxDate)}&pageSize=150`);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const data = await r.json();
      if (seq !== historyLoadSeq || account !== String(activeAccount || '1')) {
        if (account !== String(activeAccount || '1')) renderHistoryView();
        return;
      }
      historyData = { ...data, account, loadedAt: new Date().toISOString() };
    } catch(e) {
      if (seq !== historyLoadSeq || account !== String(activeAccount || '1')) {
        if (account !== String(activeAccount || '1')) renderHistoryView();
        return;
      }
      el.innerHTML = `<div class="tool-panel"><div class="tool-toolbar"><div class="tool-title">Historia obchodov</div><button class="btn" onclick="renderHistoryView(true)">Retry</button></div><div style="padding:16px;color:var(--red);">${escHtml(e.message)}</div></div>`;
      return;
    }
  }
  // Filter podľa typu inštrumentu. Pri zmiešanom účte (akcie + krypto) je súhrn
  // cez všetko málokedy to, čo človek chce vidieť — a KPI sa preto počítajú
  // z FILTROVANEJ množiny, inak by hlavička protirečila tabuľke pod ňou.
  const typeFilter = localStorage.getItem(HIST_TYPE_KEY) || 'all';
  const grouped = localStorage.getItem(HIST_GROUP_KEY) === 'symbol';
  const allTrades = historyData.trades || [];
  const filtered = allTrades.filter(t => historyTypeMatches(t, typeFilter));
  // KPI vždy z jednotlivých obchodov — zoskupenie mení pohľad na tabuľku, nie
  // to, koľko obchodov si spravil a aký mali win rate.
  const s = historySummaryFor(filtered, historyData.summary);
  const trades = historyViewRows(filtered, grouped);
  const histHeaders = grouped ? [
    ['symbol', 'Symbol'],
    ['trades', 'Obchodov'],
    ['openTimestamp', 'Prvý vstup'],
    ['closeTimestamp', 'Posledný výstup'],
    ['investment', 'Investment'],
    ['netProfit', 'P/L'],
    ['profitPct', '%'],
    ['daysHeld', 'Ø dní'],
  ] : [
    ['symbol', 'Symbol'],
    ['openTimestamp', 'Open'],
    ['openRate', 'Vstup'],
    ['closeTimestamp', 'Close'],
    ['closeRate', 'Výstup'],
    ['investment', 'Investment'],
    ['netProfit', 'P/L'],
    ['profitPct', '%'],
    ['daysHeld', 'Days'],
  ];
  el.innerHTML = `<div class="tool-panel fill">
    <div class="tool-toolbar">
      <div class="tool-title">Historia obchodov</div>
      <div class="tb-group">
        <span class="tb-label">Obdobie</span>
        <div class="tb-items">
          <label style="color:var(--muted);font-size:11px;">od
            <input id="hist-min-date" type="date" value="${escHtml(historyData.minDate || '')}" style="background:var(--bg);border:1px solid var(--border2);color:var(--text);padding:4px;border-radius:4px;margin-left:3px;">
          </label>
          <label style="color:var(--muted);font-size:11px;">do
            <input id="hist-max-date" type="date" value="${escHtml(historyData.maxDate || '')}" style="background:var(--bg);border:1px solid var(--border2);color:var(--text);padding:4px;border-radius:4px;margin-left:3px;">
          </label>
          <button class="btn primary" onclick="applyHistoryRange()">Nacitat</button>
        </div>
      </div>
      <div class="tb-sep"></div>
      <div class="tb-group">
        <span class="tb-label">Pohľad</span>
        <div class="tb-items">
          <button class="btn${grouped ? '' : ' primary'}" onclick="setHistoryGroup('trade')">Per obchod</button>
          <button class="btn${grouped ? ' primary' : ''}" onclick="setHistoryGroup('symbol')">Per titul</button>
        </div>
      </div>
      <div class="tb-sep"></div>
      <div class="tb-group">
        <span class="tb-label">Typ</span>
        <div class="tb-items">
          <select class="sel" onchange="setHistoryType(this.value)">
            ${HIST_TYPES.map(([v, lbl]) =>
              `<option value="${v}"${typeFilter === v ? ' selected' : ''}>${lbl}</option>`).join('')}
          </select>
          ${typeFilter !== 'all'
            ? `<span style="color:var(--muted2);font-size:10.5px;">${trades.length} z ${allTrades.length}</span>` : ''}
        </div>
      </div>
      <div class="tb-sep"></div>
      <div class="tb-group">
        <span class="tb-label">Export</span>
        <div class="tb-items"><button class="btn" onclick="exportHistoryCSV()" ${filtered.length ? '' : 'disabled'}>${historyData.truncated ? 'Export CSV (neúplné)' : 'Export CSV'}</button></div>
      </div>
    </div>
    ${historyStatusHtml(historyData)}
    ${historyData.truncated ? '<div class="history-summary-scope">Súhrny z načítanej časti histórie</div>' : ''}
    <div class="tool-kpis">
      <div class="tool-kpi"><div class="tool-kpi-label">Trades</div><div class="tool-kpi-val">${s.count || 0}</div></div>
      <div class="tool-kpi"><div class="tool-kpi-label">Win rate</div><div class="tool-kpi-val">${(s.winRate || 0).toFixed(1)}%</div></div>
      <div class="tool-kpi"><div class="tool-kpi-label">Net P/L</div><div class="tool-kpi-val ${(s.netProfit||0)>=0?'port-pos':'port-neg'}">${fmtMoney(s.netProfit)}</div></div>
      <div class="tool-kpi"><div class="tool-kpi-label">Fees</div><div class="tool-kpi-val">$${(s.fees || 0).toFixed(2)}</div></div>
    </div>
    <div class="tool-table-scroll">
    <table class="tool-table"><thead><tr>
      ${histHeaders.map(([key, label]) => `<th onclick="sortHistory('${key}')" style="cursor:pointer;">${label}${historySort.key === key ? (historySort.dir === 1 ? ' ▲' : ' ▼') : ''}</th>`).join('')}
    </tr></thead><tbody>
      ${trades.map(t => {
        const pnl = Number(t.netProfit || 0);
        const symCell = `<td><a class="port-sym ticker-link" ${tickerLinkAttrs(t.symbol, 'charts', 'watchlist')}>${escHtml(t.symbol)}</a><div style="color:var(--muted);font-size:9px;">${escHtml(t.name)}</div></td>`;
        const tail = `<td>$${Number(t.investment || 0).toFixed(2)}</td>
          <td><span class="${pnl>=0?'port-pos':'port-neg'}">${fmtMoney(pnl)}</span></td>
          <td>${t.profitPct != null ? t.profitPct.toFixed(2)+'%' : '-'}</td>
          <td>${t.daysHeld ?? '-'}</td>`;
        return grouped ? `<tr>
          ${symCell}
          <td>${t.trades}</td>
          <td>${escHtml((t.openTimestamp || '').slice(0,10))}</td>
          <td>${escHtml((t.closeTimestamp || '').slice(0,10))}</td>
          ${tail}
        </tr>` : `<tr>
          ${symCell}
          <td>${escHtml((t.openTimestamp || '').slice(0,10))}</td>
          <td class="r">${t.openRate != null ? fmtPrice(Number(t.openRate)) : '-'}</td>
          <td>${escHtml((t.closeTimestamp || '').slice(0,10))}</td>
          <td class="r">${t.closeRate != null ? fmtPrice(Number(t.closeRate)) : '-'}</td>
          ${tail}
        </tr>`;
      }).join('')}
    </tbody></table>
    </div>
  </div>`;
}

function applyHistoryRange() {
  const minEl = document.getElementById('hist-min-date');
  const maxEl = document.getElementById('hist-max-date');
  let min = minEl?.value || '';
  let max = maxEl?.value || '';
  // Ak je od > do, prehoď ich (nech sa interval nezmýli)
  if (min && max && min > max) { [min, max] = [max, min]; }
  if (min) localStorage.setItem('td_hist_min_date', min);
  if (max) localStorage.setItem('td_hist_max_date', max);
  renderHistoryView(true);
}

function compareHistoryRows(a, b) {
  const key = historySort.key;
  const dir = historySort.dir;
  const va = a[key] ?? '';
  const vb = b[key] ?? '';
  const na = Number(va);
  const nb = Number(vb);
  if (va !== '' && vb !== '' && !Number.isNaN(na) && !Number.isNaN(nb)) return (na - nb) * dir;
  return String(va).localeCompare(String(vb)) * dir;
}

function sortHistory(key) {
  if (historySort.key === key) historySort.dir *= -1;
  else historySort = { key, dir: key.includes('Timestamp') ? -1 : 1 };
  renderHistoryView(false);
}

function exportHistoryCSV() {
  // Export ide z rovnakej filtrovanej množiny ako tabuľka — inak by človek
  // vyfiltroval akcie, klikol Export a dostal aj krypto.
  const typeFilter = localStorage.getItem(HIST_TYPE_KEY) || 'all';
  const grouped = localStorage.getItem(HIST_GROUP_KEY) === 'symbol';
  const trades = historyExportRows(
    (historyData?.trades || []).filter(t => historyTypeMatches(t, typeFilter)), grouped);
  if (!trades.length) return;
  const cols = [
    ['symbol', 'Symbol'],
    ['name', 'Name'],
    ['positionId', 'Position ID'],
    ['orderId', 'Order ID'],
    ['instrumentId', 'Instrument ID'],
    ['isBuy', 'Side'],
    ['openTimestamp', 'Open Time'],
    ['closeTimestamp', 'Close Time'],
    ['daysHeld', 'Days Held'],
    ['investment', 'Investment'],
    ['initialInvestment', 'Initial Investment'],
    ['openRate', 'Open Rate'],
    ['closeRate', 'Close Rate'],
    ['units', 'Units'],
    ['leverage', 'Leverage'],
    ['netProfit', 'Net Profit'],
    ['profitPct', 'Profit %'],
    ['fees', 'Fees'],
    ['stopLossRate', 'Stop Loss'],
    ['takeProfitRate', 'Take Profit'],
    ['trailingStopLoss', 'Trailing SL'],
    ['_historyIncomplete', 'Incomplete history'],
    ['_historyLoadedAt', 'History loaded at'],
    ['_historyAccount', 'Account'],
  ];
  // SK-friendly CSV: separátor ;, čísla s desatinnou čiarkou, BOM pre UTF-8
  const SEP = ';';
  const lines = [cols.map(c => csvCellSk(c[1])).join(SEP)];
  for (const t of trades) {
    lines.push(cols.map(([key]) => {
      let val = key === 'isBuy' ? (t[key] ? 'BUY' : 'SELL') : t[key];
      if (key === '_historyIncomplete') val = historyData.truncated ? 'YES' : 'NO';
      if (key === '_historyLoadedAt') val = historyData.loadedAt || '';
      if (key === '_historyAccount') val = historyData.account || '';
      return csvCellSk(val);
    }).join(SEP));
  }
  const blob = new Blob(['﻿' + lines.join('\n')], {type:'text/csv;charset=utf-8;'});
  const a = document.createElement('a');
  const acct = historyData.account || activeAccount || '1';
  const minDate = historyData?.minDate || 'history';
  const maxDate = historyData?.maxDate || '';
  a.href = URL.createObjectURL(blob);
  a.download = `trade_history_account_${acct}_${minDate}_${maxDate}${historyData.truncated ? '_INCOMPLETE' : ''}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}

let _dcaCache = { account: null, data: null };
const PORT_DCA_COLLAPSED_KEY = 'td_portfolio_dca_collapsed';
let _portfolioDcaTouched = false;

function isPortfolioDcaCollapsed() {
  if (!_portfolioDcaTouched) return true;
  return localStorage.getItem(PORT_DCA_COLLAPSED_KEY) === '1';
}

function togglePortfolioDca() {
  const collapsed = isPortfolioDcaCollapsed();
  _portfolioDcaTouched = true;
  localStorage.setItem(PORT_DCA_COLLAPSED_KEY, collapsed ? '0' : '1');
  if (_dcaCache.data) renderDcaCard(_dcaCache.data);
  if (typeof syncChartDockPosition === 'function') setTimeout(syncChartDockPosition, 0);
}

function dcaCardHead(data = null) {
  const th = data?.thresholds || {};
  const collapsed = isPortfolioDcaCollapsed();
  const ageTxt = data?.dip_updated_at ? ` · DIP dáta ${fmtImportTime(data.dip_updated_at)}` : '';
  const metaTxt = data
    ? `posledná tranža ≤ −${th.last_tranche_pct}% · DIP ≥ ${th.dip_min} · váha &lt; ${th.max_weight}% Stock/ETF knihy${ageTxt}`
    : 'DCA kandidáti pre aktuálny účet';
  return `<div class="risk-corr-head dca-head">
    <button class="btn dca-toggle" onclick="togglePortfolioDca()" title="${collapsed ? 'Rozbaliť DCA kandidátov' : 'Zbaliť DCA kandidátov'}">${collapsed ? '+' : '−'}</button>
    <div class="tool-title" style="margin:0;">DCA kandidáti
      <span style="color:var(--muted2);font-weight:400;font-size:10px;margin-left:6px;">${metaTxt}</span>
    </div>
    <button class="btn" onclick="loadDcaCandidates(true)" style="font-size:10px;">Refresh</button>
  </div>`;
}

async function loadDcaCandidates(force = false) {
  const account = String(portState?.main?.account || activeAccount || '1');
  const wrap = document.getElementById('portfolio-dca');
  if (!wrap) return;
  if (!force && _dcaCache.account === account && _dcaCache.data) {
    renderDcaCard(_dcaCache.data);
    return;
  }
  try {
    const r = await fetch(`${API}/api/portfolio/dca?account=${account}`);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const data = await r.json();
    _dcaCache = { account, data };
    renderDcaCard(data);
  } catch(e) {
    wrap.innerHTML = `${dcaCardHead()}
      <div style="color:var(--red);font-size:11px;">Chyba: ${escHtml(e.message)}</div>`;
  }
}

// Zdieľaný komparátor pre klikacie stĺpce (DCA aj Build karta). Typ hodnoty
// namiesto zoznamu kľúčov — funguje pre akýkoľvek stĺpec bez rizika, že sa
// kľúč v triediacej funkcii a v dátach jedného dňa rozíde (napr. `ticker` vs
// skutočné pole `symbol`).
function compareSortableRows(sortState, a, b) {
  const key = sortState.key;
  const dir = sortState.dir;
  const va = a[key] ?? '';
  const vb = b[key] ?? '';
  if (typeof va === 'number' && typeof vb === 'number') return (va - vb) * dir;
  // Chýbajúce hodnoty vždy na konci, nezávisle od smeru triedenia.
  if (va === '' && vb !== '') return 1;
  if (va !== '' && vb === '') return -1;
  if (va === '' && vb === '') return 0;
  return String(va).localeCompare(String(vb)) * dir;
}

// key:null = žiadne kliknutie ešte nebolo — ostáva poradie z backendu
// (flag priorita, potom najväčšia strata), nie abecedné.
let dcaSort = { key: null, dir: 1 };

function sortDca(key) {
  if (dcaSort.key === key) dcaSort.dir *= -1;
  else dcaSort = { key, dir: (key === 'flag' || key === 'symbol') ? 1 : -1 };
  renderDcaCard(_dcaCache.data);
}

const DCA_FLAG_META = {
  dca:          { cls: 'good',    label: 'DCA',          tip: 'Kvalitný dip — strata ≥ prah, DIP ≥ prah, váha pod limitom' },
  concentrated: { cls: 'warn',    label: 'Veľká váha',   tip: 'DCA podmienky OK, ale pozícia je už veľká časť equity — koncentračné riziko' },
  value_trap:   { cls: 'bad',     label: 'Pozor',        tip: 'Trigger splnený, ale slabé DIP skóre — možný value trap' },
  no_data:      { cls: 'neutral', label: 'Mimo dát',     tip: 'V strate, ale ticker nie je v DIP datasete — posúď manuálne' },
  unknown:      { cls: 'neutral', label: 'Neznáme',      tip: 'Posledná tranža nemá použiteľný dátum alebo P/L; DCA verdikt sa nedá určiť.' },
};

function renderDcaCard(data) {
  const wrap = document.getElementById('portfolio-dca');
  if (!wrap) return;
  const th = data.thresholds || {};
  const head = dcaCardHead(data);
  const list = data.candidates || [];
  if (isPortfolioDcaCollapsed()) {
    const c = data.counts || {};
    const parts = [
      c.dca ? `${c.dca} DCA` : '',
      c.concentrated ? `${c.concentrated} veľká váha` : '',
      c.value_trap ? `${c.value_trap} pozor` : '',
    c.no_data ? `${c.no_data} mimo dát` : '',
    c.unknown ? `${c.unknown} neznáme` : '',
    ].filter(Boolean).join(' · ') || 'žiadni kandidáti';
    wrap.innerHTML = `${head}<div class="dca-collapsed-summary">${parts}</div>`;
    return;
  }
  if (!list.length) {
    wrap.innerHTML = `${head}<div style="color:var(--muted);font-size:11px;padding:6px 0;">Žiadna pozícia nemá poslednú tranžu pri alebo pod −${th.last_tranche_pct}%. Nič na zvažovanie DCA.</div>`;
    return;
  }
  const c = data.counts || {};
  const summary = [
    c.dca ? `<span class="dca-pill good">${c.dca}× DCA</span>` : '',
    c.concentrated ? `<span class="dca-pill warn">${c.concentrated}× veľká váha</span>` : '',
    c.value_trap ? `<span class="dca-pill bad">${c.value_trap}× pozor</span>` : '',
    c.no_data ? `<span class="dca-pill neutral">${c.no_data}× mimo dát</span>` : '',
    c.unknown ? `<span class="dca-pill neutral">${c.unknown}× neznáme</span>` : '',
  ].filter(Boolean).join('');
  // Bez kliknutia ostáva backendové poradie (flag priorita, potom strata);
  // triedenie sa aktivuje až explicitným klikom na hlavičku.
  const sortedList = dcaSort.key ? [...list].sort((a, b) => compareSortableRows(dcaSort, a, b)) : list;
  const rows = sortedList.map(x => {
    const meta = DCA_FLAG_META[x.flag] || DCA_FLAG_META.no_data;
    const dipTxt = x.dip_total != null ? `${x.dip_total} ${x.dip_label}` : '—';
    return `<tr onclick="onSbTickerClick('${escHtml(x.symbol)}')" style="cursor:pointer;" title="${escHtml(meta.tip)}">
      <td><span class="dca-pill ${meta.cls}">${meta.label}</span></td>
      <td><a class="port-sym ticker-link" ${tickerLinkAttrs(x.symbol, 'charts', 'watchlist')}>${escHtml(x.symbol)}</a></td>
      <td class="r"><span class="port-neg">${x.pnl_pct.toFixed(1)}%</span></td>
       <td class="r">${x.weight_pct != null ? `${x.weight_pct.toFixed(1)}%` : '—'}</td>
      <td class="r">${escHtml(dipTxt)}</td>
      <td class="r" style="color:var(--muted);">${x.trades}×</td>
    </tr>`;
  }).join('');
  const dcaTh = (key, label, cls = '') => {
    const active = dcaSort.key === key;
    const arrow = active ? (dcaSort.dir === 1 ? ' ▲' : ' ▼') : '';
    return `<th class="${cls}" onclick="sortDca('${key}')" style="cursor:pointer;">${label}${arrow}</th>`;
  };
  wrap.innerHTML = `${head}
    <div class="dca-summary">${summary}</div>
    <table class="tool-table"><thead><tr>
      ${dcaTh('flag', 'Flag')}${dcaTh('symbol', 'Ticker')}${dcaTh('pnl_pct', 'Strata', 'r')}${dcaTh('weight_pct', 'Váha', 'r')}${dcaTh('dip_total', 'DIP', 'r')}${dcaTh('trades', 'Tranže', 'r')}
    </tr></thead><tbody>${rows}</tbody></table>
    <div class="signal-outcome-note" style="margin-top:6px;">Interpretačná pomôcka — DIP skóre je z posledného Finviz importu, over jeho vek. Nevstupuje do žiadneho scoringu.</div>`;
}

// ── PORTFOLIO BUILD — ktorá pozícia je najviac pod cieľovou váhou ────────────
// Hierarchia kapitálu: DCA (stratová, spĺňa DIP) → BUILD (kvalitná pod cieľom,
// aj zisková) → NEW. Klasické DCA dokupuje len pri poklese, takže nový kapitál
// tečie prednostne do horších pozícií; BUILD je odpoveď na to.
// Fáza 1 zámerne NEMÁ žiadne skóre — gap = cieľ − aktuálna váha, nič viac.
// Trieda a cieľová váha sú RUČNÝ vstup (definícia stratégie, nie odvodený údaj).
let _buildCache = { account: null, data: null };
const PORT_BUILD_COLLAPSED_KEY = 'td_portfolio_build_collapsed';
// key:null = žiadne kliknutie ešte nebolo — ostáva poradie z backendu
// (ready/wait/blocked/no_data priorita, potom najväčší odstup).
let buildSort = { key: null, dir: 1 };
// 'all' = bez filtra. Filtruje LEN zobrazené riadky, nie počty v hlavičke
// karty ani v zbalenom zhrnutí — tie musia ukazovať celé portfólio.
let buildClassFilter = 'all';

function sortBuild(key) {
  if (buildSort.key === key) buildSort.dir *= -1;
  else buildSort = { key, dir: (key === 'readiness_rank' || key === 'state' || key === 'symbol' || key === 'position_class') ? 1 : -1 };
  renderBuildCard(_buildCache.data);
}

function setBuildClassFilter(value) {
  buildClassFilter = value;
  renderBuildCard(_buildCache.data);
}

const BUILD_STATE_META = {
  build:        { cls: 'good',    label: 'Dokúpiť',    tip: 'Pozícia je pod cieľovou váhou — kandidát na BUILD, aj keď je v zisku' },
  at_target:    { cls: 'neutral', label: 'Na cieli',   tip: 'Váha zodpovedá cieľu alebo ho presahuje' },
  over_max:     { cls: 'bad',     label: 'Nad stropom',tip: 'Váha dosiahla max_weight — nedokupovať' },
  no_target:    { cls: 'warn',    label: 'Bez cieľa',  tip: 'Trieda priradená, ale cieľová váha chýba' },
  unclassified: { cls: 'neutral', label: 'Nezaradené', tip: 'Bez triedy a cieľa — BUILD o tejto pozícii nevie rozhodnúť' },
};

const BUILD_READINESS_META = {
  ready: { cls: 'good', label: 'PRIPRAVENÉ' },
  wait: { cls: 'warn', label: 'ČAKAJ' },
  blocked: { cls: 'bad', label: 'BLOKOVANÉ' },
  no_data: { cls: 'neutral', label: 'BEZ DÁT' },
};

function buildNextStepText(data) {
  if (!data) return '';
  const next = data.next_step;
  if (next) return `ĎALŠÍ KROK: ${next.symbol} · $${Number(next.amount).toLocaleString('sk-SK', { maximumFractionDigits: 0 })} · PRIPRAVENÉ (medzera $${Number(next.gap_amount).toLocaleString('sk-SK', { maximumFractionDigits: 0 })})`;
  const c = data.counts || {};
  return `ĎALŠÍ KROK: Žiadna pozícia nie je pripravená vo vstupnej zóne — čakajú: ${c.wait || 0}, blokované: ${c.blocked || 0}, bez dát: ${c.no_data || 0}.`;
}

function isPortfolioBuildCollapsed() {
  const v = localStorage.getItem(PORT_BUILD_COLLAPSED_KEY);
  return v == null ? true : v === '1';
}

function togglePortfolioBuild() {
  localStorage.setItem(PORT_BUILD_COLLAPSED_KEY, isPortfolioBuildCollapsed() ? '0' : '1');
  if (_buildCache.data) renderBuildCard(_buildCache.data);
  else if (!isPortfolioBuildCollapsed()) loadBuildCard();
}

function buildCardHead(data = null) {
  const next = buildNextStepText(data);
  const collapsed = isPortfolioBuildCollapsed();
  const c = data?.counts || {};
  const sub = data
    ? `${c.classified || 0}/${c.total || 0} zaradených · základ váh: akciová/ETF kniha $${Number(data.book_value || 0).toLocaleString('sk-SK', { maximumFractionDigits: 0 })}`
    : 'kde chýba kapitál oproti cieľu';
  const actions = collapsed ? '' : `<span style="display:flex;gap:4px;">
    ${c.unclassified ? `<button class="btn" onclick="seedBuildClasses()" style="font-size:10px;" title="Označí nezaradené pozície ako CORE s rovnomernou cieľovou váhou. Už vyplnené tickery neprepíše.">Predvyplniť</button>` : ''}
    <button class="btn" onclick="loadBuildCard(true)" style="font-size:10px;">Refresh</button>
  </span>`;
  const refresh = actions;
  return `<div class="risk-corr-head dca-head">
    <button class="btn dca-toggle" onclick="togglePortfolioBuild()" title="${collapsed ? 'Rozbaliť' : 'Zbaliť'}">${collapsed ? '+' : '−'}</button>
    <div class="tool-title" style="margin:0;">Dobudovanie pozícií
      <span style="color:var(--muted2);font-weight:400;font-size:10px;margin-left:6px;">${sub}</span>
    </div>${refresh}
  </div>${next ? `<div class="dca-collapsed-summary">${escHtml(next)}</div>` : ''}`;
}

async function loadBuildCard(force = false) {
  const account = String(portState?.main?.account || activeAccount || '1');
  const wrap = document.getElementById('portfolio-build');
  if (!wrap) return;
  if (!force && _buildCache.account === account && _buildCache.data) {
    renderBuildCard(_buildCache.data);
    return;
  }
  try {
    const r = await fetch(`${API}/api/portfolio/build?account=${account}`);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const data = await r.json();
    _buildCache = { account, data };
    renderBuildCard(data);
  } catch (e) {
    wrap.innerHTML = `${buildCardHead()}<div style="color:var(--red);font-size:11px;">Chyba: ${escHtml(e.message)}</div>`;
  }
}

async function seedBuildClasses() {
  const account = String(portState?.main?.account || activeAccount || '1');
  try {
    const r = await fetch(`${API}/api/portfolio/classes/seed?account=${account}`, { method: 'POST' });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const out = await r.json();
    await loadBuildCard(true);
    setStatus?.(`Predvyplnené: ${out.seeded} pozícií ako CORE`
      + (out.kept ? `, ${out.kept} ponechaných` : ''), 'ok');
  } catch (e) {
    setStatus?.(`Predvyplnenie zlyhalo: ${e.message}`, 'error');
  }
}

async function saveBuildClass(symbol, field, rawValue) {
  const sym = String(symbol || '').toUpperCase();
  const row = (_buildCache.data?.positions || []).find(p => p.symbol === sym);
  if (!row) return;
  const entry = {
    position_class: row.position_class,
    target_weight: row.target_weight,
    max_weight: row.max_weight,
  };
  if (field === 'position_class') {
    entry.position_class = rawValue || null;
  } else {
    const n = rawValue === '' ? null : Number(rawValue);
    entry[field] = Number.isFinite(n) ? n : null;
  }
  // Bez triedy nemá cieľová váha kam patriť — server by to aj tak odmietol.
  if (!entry.position_class) {
    setStatus?.(`${sym}: najprv vyber triedu`, 'error');
    renderBuildCard(_buildCache.data);
    return;
  }
  try {
    const r = await fetch(`${API}/api/portfolio/classes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ classes: { [sym]: entry } }),
    });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    Object.assign(row, entry);
    await loadBuildCard(true);
    setStatus?.(`${sym} uložené`, 'ok');
  } catch (e) {
    setStatus?.(`Uloženie ${sym} zlyhalo: ${e.message}`, 'error');
  }
}

function renderBuildCard(data) {
  const wrap = document.getElementById('portfolio-build');
  if (!wrap || !data) return;
  const head = buildCardHead(data);
  const c = data.counts || {};
  if (isPortfolioBuildCollapsed()) {
    wrap.innerHTML = head;
    return;
  }
  const allPositions = data.positions || [];
  const filtered = buildClassFilter === 'all' ? allPositions
    : buildClassFilter === 'unclassified' ? allPositions.filter(x => !x.position_class)
    : allPositions.filter(x => x.position_class === buildClassFilter);
  // Bez kliknutia ostáva backendové poradie (stav priorita, potom odstup);
  // triedenie sa aktivuje až explicitným klikom na hlavičku.
  const sortedPositions = buildSort.key
    ? [...filtered].sort((a, b) => compareSortableRows(buildSort, a, b)) : filtered;
  const rows = sortedPositions.map(x => {
    const meta = BUILD_STATE_META[x.state] || BUILD_STATE_META.unclassified;
    const readiness = BUILD_READINESS_META[x.readiness] || BUILD_READINESS_META.no_data;
    const opts = ['', 'CORE', 'STANDARD', 'SPECULATIVE'].map(v =>
      `<option value="${v}"${v === (x.position_class || '') ? ' selected' : ''}>${v || '—'}</option>`).join('');
    const gapTxt = x.gap_pct == null ? '—'
      : `<span style="color:${x.gap_pct > 0 ? 'var(--up)' : 'var(--muted)'}">${x.gap_pct > 0 ? '+' : ''}${x.gap_pct.toFixed(1)}%</span>`;
    const rs = x.relative_strength?.rs_3m_pp;
    const rsColor = rs == null ? 'var(--muted)' : rs > 0 ? 'var(--up)'
      : rs < dashSettings.build_rs_min_pp ? 'var(--down)' : 'var(--muted)';
    const rsTxt = rs == null ? '—' : `${rs >= 0 ? '+' : ''}${rs.toFixed(2)} pp`;
    const addTxt = x.gap_amount ? `$${x.gap_amount.toLocaleString('sk-SK', { maximumFractionDigits: 0 })}` : '—';
    // Starý stav (váha vs cieľ) ostáva v tooltipe, nie ako viditeľný druhý
    // label — "BLOKOVANÉ / Dokúpiť" v jednej bunke sú dva protirečiace príkazy.
    return `<tr title="${escHtml(meta.label + ' — ' + meta.tip)}">
      <td><span class="dca-pill ${readiness.cls}" title="${escHtml((x.readiness_reason || '') + ' · váha vs cieľ: ' + meta.label)}">${readiness.label}</span></td>
      <td><a class="port-sym ticker-link" ${tickerLinkAttrs(x.symbol, 'charts', 'watchlist')}>${escHtml(x.symbol)}</a></td>
      <td class="r">${x.weight_pct == null ? '—' : x.weight_pct.toFixed(1) + '%'}</td>
      <td><select class="build-input" onchange="saveBuildClass('${escHtml(x.symbol)}','position_class',this.value)">${opts}</select></td>
      <td class="r"><input class="build-input${x.target_source === 'class' ? ' derived' : ''}" type="number" step="0.1" min="0" max="100"
        value="${x.target_source === 'manual' ? x.target_weight : ''}"
        placeholder="${x.target_source === 'class' ? x.target_weight.toFixed(1) : '—'}"
        title="${x.target_source === 'class' ? 'Odvodené z pomeru tried v ⚙ — napíš vlastné číslo, ak chceš prebiť.' : x.target_source === 'manual' ? 'Nastavené ručne — zmaž pole a odvodí sa znova z triedy.' : 'Bez triedy sa cieľ nedá odvodiť.'}"
        onchange="saveBuildClass('${escHtml(x.symbol)}','target_weight',this.value)"></td>
      <td class="r" style="color:var(--muted);">${x.entry_zone?.ema20_dist_pct == null ? '—' : x.entry_zone.ema20_dist_pct.toFixed(2) + ' %'}</td>
      <td class="r" style="color:${rsColor};white-space:nowrap;">${rsTxt}</td>
      <td class="r">${gapTxt}</td>
      <td class="r" style="color:var(--muted);">${addTxt}</td>
    </tr>`;
  }).join('');
  const buildTh = (key, label, cls = '') => {
    const active = buildSort.key === key;
    const arrow = active ? (buildSort.dir === 1 ? ' ▲' : ' ▼') : '';
    return `<th class="${cls}" onclick="sortBuild('${key}')" style="cursor:pointer;">${label}${arrow}</th>`;
  };
  const filterBtn = (value, label) =>
    `<button class="btn${buildClassFilter === value ? ' primary' : ''}" onclick="setBuildClassFilter('${value}')" style="font-size:10px;">${label}</button>`;
  const filterBar = `<div style="display:flex;gap:4px;margin:6px 0;flex-wrap:wrap;">
    ${filterBtn('all', 'Všetky')}${filterBtn('CORE', 'CORE')}${filterBtn('STANDARD', 'STANDARD')}${filterBtn('SPECULATIVE', 'SPECULATIVE')}${filterBtn('unclassified', 'Nezaradené')}
  </div>`;
  // Súčet cieľov je kontrola konzistencie, nie pravidlo — 100 % nie je povinnosť,
  // ale výrazný odklon znamená, že cieľové váhy nedávajú spolu zmysel.
  // Počíta sa VŽDY z celého portfólia, nie z filtrovaného pohľadu — inak by
  // filter menil číslo, ktoré má byť nezávislou kontrolou konzistencie.
  const sum = Number(data.target_weight_sum || 0);
  const sumColor = sum > 105 ? 'var(--down)' : sum && sum < 60 ? 'var(--yellow)' : 'var(--muted)';
  wrap.innerHTML = `${head}
    ${filterBar}
    <table class="tool-table"><thead><tr>
      ${buildTh('readiness_rank', 'Stav')}${buildTh('symbol', 'Ticker')}${buildTh('weight_pct', 'Váha', 'r')}${buildTh('position_class', 'Trieda')}
      ${buildTh('target_weight', 'Cieľ %', 'r')}<th class="r">Vzdial. EMA20</th><th class="r" title="Relatívny výkon voči QQQ za 3 mesiace v percentuálnych bodoch; široká brána, nie nákupný signál">RS 3M</th>${buildTh('gap_pct', 'Odstup', 'r')}<th class="r">Dokúpiť</th>
    </tr></thead><tbody>${rows}</tbody></table>
    ${!sortedPositions.length ? `<div style="color:var(--muted);font-size:11px;padding:6px 0;">Filtru nezodpovedá žiadna pozícia.</div>` : ''}
    <div class="signal-outcome-note" style="margin-top:6px;">
      Súčet cieľových váh: <span style="color:${sumColor}">${sum.toFixed(1)} %</span>.
      Bledé cieľové váhy sú odvodené z pomeru tried v ⚙ (${data.class_ratios ? `CORE ${data.class_ratios.CORE}:STANDARD ${data.class_ratios.STANDARD}:SPECULATIVE ${data.class_ratios.SPECULATIVE}` : '4:2:1'}), nie manuálny vstup — napíš vlastné číslo do poľa, ak chceš konkrétny titul prebiť.
      Váha sa počíta z akciovej/ETF knihy účtu, nie z celej equity — krypto je zo stratégie vylúčené.
      Odstup je odčítanie, nie skóre; poradie nehovorí, že dokúpiť treba.
    </div>`;
}

// ── KORELAČNÁ MAPA PORTFÓLIA ─────────────────────────────────────────────────
// Heatmapa korelácií denných výnosov držaných titulov (oba účty) z OHLCV cache.
// Odhalí skrytú koncentráciu — tituly, ktoré sa hýbu spolu aj naprieč sektormi.
// Interpretačná vrstva; nevstupuje do C1–C4, DCA ani účtovania.
// ── Sektorová expozícia ───────────────────────────────────────────────────────
// Kapitál a zisk vedľa seba: keď sektor berie 40 % kapitálu a robí 70 % zisku,
// výsledok stojí na sektorovej stávke, aj keď ju používateľ vedome neurobil.
// Úspešnosť sa počíta POČTOM titulov, nie váženým kapitálom — takto meria
// stratégiu (rozhodnutie 2026-08-04). Interpretačná vrstva, nevstupuje nikam.
let _sectorsCache = { data: null, ts: 0 };
const SECTORS_CARD_TTL_MS = 15 * 60 * 1000;
const PORT_SECTORS_COLLAPSED_KEY = 'td_portfolio_sectors_collapsed';

function isPortfolioSectorsCollapsed() {
  const v = localStorage.getItem(PORT_SECTORS_COLLAPSED_KEY);
  return v == null ? true : v === '1';   // default zbalená — jeden riadok stačí
}

function togglePortfolioSectors() {
  localStorage.setItem(PORT_SECTORS_COLLAPSED_KEY, isPortfolioSectorsCollapsed() ? '0' : '1');
  renderSectorCard(_sectorsCache.data);
  if (!isPortfolioSectorsCollapsed() && !_sectorsCache.data) loadSectorCard();
}

function sectorCardHead(data = null) {
  const collapsed = isPortfolioSectorsCollapsed();
  let sub = 'kam smerujú peniaze a odkiaľ pochádza zisk';
  const top = (data?.sectors || [])[0];
  if (top && top.amount_pct != null) {
    // Zbalený stav nesie tú jednu vetu, kvôli ktorej karta existuje.
    sub = `${escHtml(top.sector)} ${top.amount_pct} % kapitálu`
        + (top.pnl_pct != null ? ` / ${top.pnl_pct} % zisku` : '');
  }
  const refresh = collapsed ? '' :
    `<button class="btn" style="margin-left:auto;font-size:10px;padding:3px 9px;" onclick="loadSectorCard(true)">Refresh</button>`;
  return `<div class="dca-head" style="display:flex;align-items:center;gap:8px;">
    <button class="btn dca-toggle" onclick="togglePortfolioSectors()" title="${collapsed ? 'Rozbaliť' : 'Zbaliť'}">${collapsed ? '+' : '−'}</button>
    <b style="font-size:12px;">Sektory</b>
    <span style="color:var(--muted);font-size:10.5px;">${sub}</span>
    ${refresh}
  </div>`;
}

async function loadSectorCard(force = false) {
  const wrap = document.getElementById('portfolio-sectors');
  if (!wrap || isPortfolioSectorsCollapsed()) return;
  if (!force && _sectorsCache.data && Date.now() - _sectorsCache.ts < SECTORS_CARD_TTL_MS) {
    renderSectorCard(_sectorsCache.data);
    return;
  }
  try {
    const r = await fetch(`${API}/api/portfolio/sectors`);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    _sectorsCache = { data: await r.json(), ts: Date.now() };
    renderSectorCard(_sectorsCache.data);
  } catch (e) {
    wrap.innerHTML = `${sectorCardHead()}<div class="signal-outcome-note">Sektory sa nepodarilo načítať: ${escHtml(e.message)}</div>`;
  }
}

// key:null = žiadne kliknutie ešte nebolo — ostáva poradie z backendu
// (zoradené podľa kapitálu, najväčší sektor hore).
let sectorSort = { key: null, dir: 1 };

function sortSectors(key) {
  if (sectorSort.key === key) sectorSort.dir *= -1;
  else sectorSort = { key, dir: key === 'sector' ? 1 : -1 };
  renderSectorCard(_sectorsCache.data);
}

function renderSectorCard(data) {
  const wrap = document.getElementById('portfolio-sectors');
  if (!wrap) return;
  const head = sectorCardHead(data);
  if (isPortfolioSectorsCollapsed()) { wrap.innerHTML = head; return; }
  if (!data) { wrap.innerHTML = `${head}<div style="color:var(--muted);font-size:11px;padding:8px 0;">Načítavam…</div>`; return; }
  const rawSectors = data.sectors || [];
  if (!rawSectors.length) {
    wrap.innerHTML = `${head}<div class="signal-outcome-note">Žiadne držané tituly.</div>`;
    return;
  }
  const sectors = sectorSort.key
    ? [...rawSectors].sort((a, b) => compareSortableRows(sectorSort, a, b)) : rawSectors;
  const sTh = (key, label, cls = '') => {
    const active = sectorSort.key === key;
    const arrow = active ? (sectorSort.dir === 1 ? ' ▲' : ' ▼') : '';
    return `<th class="${cls}" onclick="sortSectors('${key}')" style="cursor:pointer;${cls === '' ? 'text-align:left;' : ''}">${label}${arrow}</th>`;
  };
  let html = `${head}<table class="port-table" style="width:100%;font-size:11px;"><thead><tr>
    ${sTh('sector', 'Sektor')}${sTh('count', 'Titulov', 'r')}
    ${sTh('amount_pct', 'Kapitál', 'r')}${sTh('pnl_pct', 'Zisk', 'r')}${sTh('green', 'V zisku', 'r')}</tr></thead><tbody>`;
  for (const s of sectors) {
    const unknown = s.sector === 'Nezaradené';
    const pnlCls = s.pnl >= 0 ? 'port-pos' : 'port-neg';
    // Podiel na zisku môže byť záporný (stratový sektor) — znamienko sa ukazuje,
    // aby sa stratový sektor nedal zameniť s malým ziskovým.
    const pnlPct = s.pnl_pct == null ? '—' : `${s.pnl_pct >= 0 ? '' : ''}${s.pnl_pct} %`;
    html += `<tr title="${escHtml((s.symbols || []).join(', '))}"${unknown ? ' style="opacity:0.65;"' : ''}>
      <td style="text-align:left;">${escHtml(s.sector)}</td>
      <td class="r">${s.count}</td>
      <td class="r">${s.amount_pct == null ? '—' : s.amount_pct + ' %'}</td>
      <td class="r ${pnlCls}">${pnlPct}</td>
      <td class="r">${s.green}/${s.count}</td>
    </tr>`;
  }
  html += `</tbody></table>`;
  const t = data.totals || {};
  if (t.unmapped) {
    html += `<div class="signal-outcome-note">${t.unmapped} ${t.unmapped === 1 ? 'titul sa nepodarilo zaradiť' : 'titulov sa nepodarilo zaradiť'} — mapovanie je odvodené z Finnhub odvetvia a spoľahlivo pokrýva US tituly. Percentá preto nepokrývajú celé portfólio.</div>`;
  }
  html += `<div class="signal-outcome-note">Kapitál = podiel na investovanom. Zisk = podiel na celkovom P/L. „V zisku" počíta tituly, nie sumy. Interpretácia — neovplyvňuje skóre ani DCA.</div>`;
  wrap.innerHTML = html;
}

let _corrCache = { data: null, ts: 0 };
const CORR_CARD_TTL_MS = 15 * 60 * 1000;
const PORT_CORR_COLLAPSED_KEY = 'td_portfolio_corr_collapsed';

function isPortfolioCorrCollapsed() {
  const v = localStorage.getItem(PORT_CORR_COLLAPSED_KEY);
  return v == null ? true : v === '1';   // default zbalená — nech nepridáva hluk
}

function togglePortfolioCorr() {
  localStorage.setItem(PORT_CORR_COLLAPSED_KEY, isPortfolioCorrCollapsed() ? '0' : '1');
  renderCorrCard(_corrCache.data);
  if (!isPortfolioCorrCollapsed() && !_corrCache.data) loadCorrelationCard();
}

function corrCardHead(data = null) {
  const collapsed = isPortfolioCorrCollapsed();
  const sub = data?.symbols?.length
    ? `${data.symbols.length} titulov · denné výnosy ${data.days}d · ${(data.pairs_high || []).length} silných prekryvov`
    : 'ktoré tituly sa hýbu spolu (skrytá koncentrácia)';
  const refresh = collapsed ? '' :
    `<button class="btn" style="margin-left:auto;font-size:10px;padding:3px 9px;" onclick="loadCorrelationCard(true)">Refresh</button>`;
  return `<div class="dca-head" style="display:flex;align-items:center;gap:8px;">
    <button class="btn dca-toggle" onclick="togglePortfolioCorr()" title="${collapsed ? 'Rozbaliť' : 'Zbaliť'}">${collapsed ? '+' : '−'}</button>
    <b style="font-size:12px;">Korelačná mapa</b>
    <span style="color:var(--muted);font-size:10.5px;">${sub}</span>
    ${refresh}
  </div>`;
}

async function loadCorrelationCard(force = false) {
  if (typeof isAdvancedUiMode === 'function' && !isAdvancedUiMode()) return;
  const wrap = document.getElementById('portfolio-corr');
  if (!wrap || isPortfolioCorrCollapsed()) return;
  if (!force && _corrCache.data && Date.now() - _corrCache.ts < CORR_CARD_TTL_MS) {
    renderCorrCard(_corrCache.data);
    return;
  }
  try {
    const r = await fetch(`${API}/api/portfolio/correlation`);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    _corrCache = { data: await r.json(), ts: Date.now() };
    renderCorrCard(_corrCache.data);
  } catch (e) {
    wrap.innerHTML = `${corrCardHead()}<div class="signal-outcome-note">Korelácie sa nepodarilo načítať: ${escHtml(e.message)}</div>`;
  }
}

// Farba bunky: vysoká kladná korelácia = riziko koncentrácie (červená),
// záporná = diverzifikácia (zelená). Zámerne P/L konvencia — červená tu
// znamená "pozor", nie stratu.
function corrCellStyle(v) {
  if (v == null) return 'background:transparent;color:var(--muted3);';
  const pct = Math.round(Math.min(1, Math.abs(v)) * 72);
  const col = v >= 0 ? 'var(--down)' : 'var(--up)';
  return `background:color-mix(in oklch, ${col} ${pct}%, transparent);`;
}

function renderCorrCard(data) {
  const wrap = document.getElementById('portfolio-corr');
  if (!wrap) return;
  const head = corrCardHead(data);
  if (isPortfolioCorrCollapsed()) { wrap.innerHTML = head; return; }
  if (!data) { wrap.innerHTML = `${head}<div style="color:var(--muted);font-size:11px;padding:8px 0;">Načítavam…</div>`; return; }
  const syms = data.symbols || [];
  if (syms.length < 2) {
    wrap.innerHTML = `${head}<div class="signal-outcome-note">${escHtml(data.note || 'Málo titulov s dátami v cache.')}</div>`;
    return;
  }
  let table = `<div class="corr-wrap"><table class="corr-table"><thead><tr><th></th>`;
  for (const s of syms) table += `<th class="corr-col-label"><span>${escHtml(s)}</span></th>`;
  table += `</tr></thead><tbody>`;
  data.matrix.forEach((row, i) => {
    table += `<tr><th class="corr-row-label">${escHtml(syms[i])}</th>`;
    row.forEach((v, j) => {
      if (i === j) { table += `<td class="corr-cell corr-diag"></td>`; return; }
      const txt = v == null ? '·' : v.toFixed(2).replace('0.', '.');
      table += `<td class="corr-cell" style="${corrCellStyle(v)}" title="${escHtml(syms[i])} × ${escHtml(syms[j])}: ${v == null ? 'málo spoločných dní' : v.toFixed(2)}">${txt}</td>`;
    });
    table += `</tr>`;
  });
  table += `</tbody></table></div>`;

  const pairs = (data.pairs_high || []).map(p =>
    `<a class="corr-pair ticker-link" ${tickerLinkAttrs(p.a, 'charts', 'watchlist')} title="Korelácia ${p.corr.toFixed(2)} — hýbu sa takmer identicky">${escHtml(p.a)}×${escHtml(p.b)} ${p.corr.toFixed(2)}</a>`
  ).join('');
  const pairsBlock = pairs
    ? `<div class="corr-pairs"><b>Silné prekryvy (≥ 0.80):</b> ${pairs}</div>`
    : `<div class="corr-pairs" style="color:var(--muted);">Žiadny pár nad 0.80 — portfólio sa nehýbe ako jeden blok.</div>`;
  const skipped = (data.skipped || []).length
    ? `<div class="signal-outcome-note">Bez dát v cache (preskočené): ${data.skipped.map(escHtml).join(', ')}</div>`
    : '';
  wrap.innerHTML = `${head}${table}${pairsBlock}${skipped}
    <div class="signal-outcome-note" style="margin-top:4px;">Pearsonova korelácia denných výnosov za ${data.days} dní. Vysoká hodnota = tituly padajú/rastú spolu → diverzifikácia je menšia, než vyzerá. Nevstupuje do žiadneho scoringu.</div>`;
}

// ── ETORO GAIN CACHE ─────────────────────────────────────────────────────────
const _gainCache = {};      // { '1': { monthly, yearly, daily, loaded, ts } }
const _GAIN_TTL = 3600000;  // 1 hodina

async function loadGainData(account) {
  const cached = _gainCache[account];
  if (cached && (Date.now() - cached.ts) < _GAIN_TTL) return cached;
  try {
    const [gainResp, dailyResp] = await Promise.all([
      fetch(`${API}/api/etoro/gain?account=${account}`),
      fetch(`${API}/api/etoro/daily-gain?account=${account}&type=Daily`),
    ]);
    const gain  = gainResp.ok  ? await gainResp.json()  : null;
    const daily = dailyResp.ok ? await dailyResp.json() : null;
    _gainCache[account] = {
      monthly: gain?.monthly || [],
      yearly:  gain?.yearly  || [],
      daily:   Array.isArray(daily) ? daily : [],
      ts: Date.now(),
    };
    return _gainCache[account];
  } catch(e) {
    console.warn('loadGainData error:', e);
    return null;
  }
}

function renderGainPanel(containerId, account) {
  const el = document.getElementById(containerId);
  if (!el) return;
  el.innerHTML = '<span style="color:var(--muted2);font-size:11px;">Načítavam výkonnosť…</span>';
  loadGainData(account).then(data => {
    if (!data || (!data.monthly.length && !data.daily.length)) {
      el.innerHTML = '<span style="color:var(--muted2);font-size:11px;">Výkonnosť nedostupná</span>';
      return;
    }
    // Dnešný + posledných 7 dní gain
    const daily = data.daily;
    const today = daily.length ? daily[daily.length-1] : null;
    const week  = daily.length >= 7 ? daily[daily.length-7] : null;
    const ytd   = data.yearly.length ? data.yearly[data.yearly.length-1] : null;

    const fmtG = g => {
      const n = Number(g || 0);
      const col = n >= 0 ? 'var(--up)' : 'var(--down)';
      return `<span style="color:${col};font-weight:700;">${n>=0?'+':''}${n.toFixed(2)}%</span>`;
    };

    // Mini mesačný bar chart (posledných 12 mesiacov)
    const months = data.monthly.slice(-12);
    const maxAbs = Math.max(...months.map(m => Math.abs(m.gain || 0)), 0.01);
    const bars = months.map(m => {
      const g = Number(m.gain || 0);
      const h = Math.round(Math.abs(g) / maxAbs * 28);
      const col = g >= 0 ? 'var(--up)' : 'var(--down)';
      const mo = new Date(m.timestamp).toLocaleDateString('sk', {month:'short'});
      return `<div title="${mo}: ${g>=0?'+':''}${g.toFixed(2)}%" style="display:flex;flex-direction:column;align-items:center;gap:1px;cursor:default;">
        <div style="width:10px;height:${h}px;background:${col};border-radius:2px;min-height:2px;"></div>
        <span style="font-size:8px;color:var(--muted2);writing-mode:vertical-rl;transform:rotate(180deg);line-height:1;">${mo}</span>
      </div>`;
    }).join('');

    el.innerHTML = `
      <div style="display:flex;align-items:flex-start;gap:20px;flex-wrap:wrap;">
        <div style="display:flex;gap:14px;align-items:center;">
          ${today ? `<div class="port-sum-item"><div class="port-sum-label">Dnes</div><div class="port-sum-val">${fmtG(today.gain)}</div></div>` : ''}
          ${week  ? `<div class="port-sum-item"><div class="port-sum-label">7 dní</div><div class="port-sum-val">${fmtG(week.gain)}</div></div>` : ''}
          ${ytd   ? `<div class="port-sum-item"><div class="port-sum-label">YTD</div><div class="port-sum-val">${fmtG(ytd.gain)}</div></div>` : ''}
        </div>
        ${months.length ? `
        <div>
          <div class="port-sum-label" style="margin-bottom:4px;">Mesačný výnos (12M)</div>
          <div style="display:flex;align-items:flex-end;gap:2px;height:42px;">${bars}</div>
        </div>` : ''}
      </div>`;
  });
}

async function renderPortMainView() {
  const cont = document.getElementById('portfolio-view');
  if (!cont) return;
  const pid = 'main';

  // Načítaj cols z presets.json VŽDY pri otvorení tabu
  const colCfg = await loadPortColConfig();

  if (!portState[pid]) {
    let saved = {};
    try { const d = localStorage.getItem(`td_port_${pid}`); if (d) saved = JSON.parse(d); } catch(e) {}
    const cols = normalizePortColumns(saved);
    portState[pid] = {
      account:    saved.account    || activeAccount || '1',
      filter:     saved.filter     || 'all',
      view:       saved.view       || 'ticker',
      sortCol:    saved.sortCol    || 'pnl',
      sortDir:    saved.sortDir    ?? -1,
      data:       null, loading:   false,
      colOrder:   cols.colOrder,
      colVisible: cols.colVisible,
      colWidths:  cols.colWidths,
      showColDrop: false, mirrorOpen: saved.mirrorOpen ?? false,
      _symFilter:  saved._symFilter || null,
    };
  }

  // Aplikuj cols z presets (override všetko ostatné)
  if (colCfg?.colOrder || colCfg?.colVisible || colCfg?.colWidths) {
    const cols = normalizePortColumns(colCfg);
    portState[pid].colOrder = cols.colOrder;
    portState[pid].colVisible = cols.colVisible;
    portState[pid].colWidths = cols.colWidths;
  }

  // Aplikuj tint podľa aktuálneho účtu v portfóliu
  const portEl = document.getElementById('main-portfolio');
  if (portEl) {
    portEl.classList.remove('port-acct1', 'port-acct2');
    portEl.classList.add(portState['main']?.account === '2' ? 'port-acct2' : 'port-acct1');
  }
  cont.innerHTML = '<div id="port-inner-main" style="flex:1;display:flex;flex-direction:column;overflow:hidden;"></div>';
  if (!portState[pid].data && !portState[pid].loading) {
    loadPortData(pid);
  } else {
    renderPortPanel(pid);
  }
}

const PORT_COLS = [
  { key:'symbol',      label:'Ticker',       def:true,  fmt:'sym'    },
  { key:'trade',       label:'Trade',        def:true,  fmt:'trade'  },
  { key:'type',        label:'Typ',          def:true,  fmt:'type'   },
  { key:'isBuy',       label:'Smer',         def:true,  fmt:'dir'    },
  { key:'openDateTime',label:'Otvorené',     def:true,  fmt:'date'   },
  { key:'amount',      label:'Investované',  def:true,  fmt:'usd'    },
  { key:'units',       label:'Jednotky',     def:false, fmt:'num4'   },
  { key:'openRate',    label:'Vstup',        def:true,  fmt:'price'  },
  { key:'currentRate', label:'Aktuálna',     def:false, fmt:'price'  },
  { key:'analystTarget',label:'Cieľ',         def:false, fmt:'analystTarget' },
  { key:'dailyPnl',    label:'Denný P/L',    def:true,  fmt:'pnl'    },
  { key:'weeklyPct',   label:'Týždeň %',     def:false, fmt:'pct'    },
  { key:'spark30',     label:'Cena · 30 dní',def:false, fmt:'spark'  },
  { key:'pnl',         label:'P/L ($)',      def:true,  fmt:'pnl'    },
  { key:'pnlPct',      label:'P/L (%)',      def:true,  fmt:'pct'    },
  { key:'fees',        label:'Poplatky',     def:false, fmt:'usd'    },
  { key:'leverage',    label:'Leverage',     def:false, fmt:'lev'    },
  { key:'stopLoss',    label:'Stop Loss',    def:false, fmt:'price'  },
  { key:'takeProfit',  label:'Take Profit',  def:false, fmt:'price'  },
  { key:'positionId',  label:'Position ID',  def:false, fmt:'id'     },
];

const PORT_DEFAULT_WIDTHS = {
  symbol: 230, trade: 90, type: 90, isBuy: 90, openDateTime: 120,
  amount: 120, units: 110, openRate: 110, currentRate: 110,
  analystTarget: 110, dailyPnl: 110, weeklyPct: 95, spark30: 116, pnl: 105, pnlPct: 105,
  fees: 100, leverage: 90, stopLoss: 110, takeProfit: 110, positionId: 150,
};

function normalizePortColumns(saved = {}) {
  const known = new Set(PORT_COLS.map(c => c.key));
  const savedOrder = Array.isArray(saved.colOrder) ? saved.colOrder.filter(k => known.has(k)) : [];
  const missing = PORT_COLS.map(c => c.key).filter(k => !savedOrder.includes(k));
  const colOrder = [...savedOrder, ...missing];
  const savedVisible = saved.colVisible || {};
  const colVisible = Object.fromEntries(PORT_COLS.map(c => [
    c.key,
    c.key in savedVisible ? savedVisible[c.key] : c.def
  ]));
  const savedWidths = saved.colWidths || {};
  const colWidths = Object.fromEntries(PORT_COLS.map(c => {
    const w = Number(savedWidths[c.key]);
    return [c.key, Number.isFinite(w) && w >= 50 ? Math.min(520, w) : null];
  }));
  return { colOrder, colVisible, colWidths };
}

// Per-panel portfolio state
const portState = {};
const portfolioAccountData = {};
let portfolioAttentionItems = {};
let portfolioAttentionLoadedAt = 0;
let portfolioAttentionLoading = null;
const PORT_ATTENTION_TTL_MS = 120000;

function normalizePortSymbol(symbol) {
  return String(symbol || '').trim().toUpperCase();
}

function portfolioAttentionReasonLabel(reason) {
  const kind = reason?.kind || '';
  if (kind === 'broken') return 'Graf';
  if (kind === 'thesis') return 'Správy';
  if (kind === 'dca') return 'DCA';
  if (kind === 'profit') return 'Profit';
  if (kind === 'earnings') return 'Earnings';
  if (kind === 'move') return 'Pohyb';
  return reason?.label || kind || 'Info';
}

function portfolioAttentionReasonClass(reason) {
  const kind = reason?.kind || '';
  const sev = reason?.severity || '';
  if (kind === 'dca' || kind === 'profit' || sev === 'buy') return 'buy';
  if (kind === 'earnings' || sev === 'watch') return 'watch';
  if (kind === 'broken' || kind === 'thesis' || sev === 'counter') return 'counter';
  if (kind === 'move') return Number(reason.value || 0) >= 0 ? 'buy' : 'counter';
  return 'neutral';
}

function portfolioAttentionDailyReason(row, aggIndex = null) {
  const daily = Number(row?._liveDailyPnl ?? row?.dailyPnl ?? 0);
  const live = typeof getPortfolioLiveAggregateForSymbol === 'function'
    ? getPortfolioLiveAggregateForSymbol(row?.symbol, aggIndex)
    : null;
  const currentRate = Number(live?.currentRate ?? row?.currentRate);
  const previousClose = Number(live?.previousClose ?? row?._previousClose ?? row?.previousClose);
  const pct = Number.isFinite(currentRate) && currentRate > 0 && Number.isFinite(previousClose) && previousClose > 0
    ? (currentRate - previousClose) / previousClose * 100
    : Number(live?.dailyChangePct);
  if (!Number.isFinite(pct) || Math.abs(pct) < dashSettings.attention_daily_pct) return null;
  const pctText = ` (${pct >= 0 ? '+' : ''}${pct.toFixed(1)}%)`;
  return {
    kind: 'move',
    label: 'Pohyb',
    title: daily >= 0 ? 'Výrazný denný rast' : 'Výrazný denný pokles',
    detail: `${daily >= 0 ? '+' : ''}$${daily.toFixed(2)}${pctText}`,
    severity: pct >= 0 ? 'buy' : 'counter',
    value: pct,
  };
}

// 'opportunity' je len pre tituly mimo portfólia (irelevantné tu); 'profit'
// (+150% otvorený zisk) si používateľ prioritne rieši manuálne cez časový test.
const PORT_ATTENTION_IGNORED_KINDS = new Set(['opportunity', 'profit']);

function cleanPortfolioAttentionReasons(item) {
  const reasons = Array.isArray(item?.reasons) ? item.reasons : [];
  return reasons
    .filter(reason => !PORT_ATTENTION_IGNORED_KINDS.has(reason?.kind))
    .map(reason => ({
      ...reason,
      label: portfolioAttentionReasonLabel(reason),
    }));
}

function portfolioAttentionReasonsForRow(row, aggIndex = null) {
  const sym = normalizePortSymbol(row?.symbol);
  const reasons = [];
  if (sym && portfolioAttentionItems[sym]) {
    reasons.push(...cleanPortfolioAttentionReasons(portfolioAttentionItems[sym]));
  }
  const move = portfolioAttentionDailyReason(row, aggIndex);
  if (move) reasons.push(move);
  const seen = new Set();
  return reasons.filter(reason => {
    const key = `${reason.kind || ''}:${reason.label || ''}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function renderPortfolioAttentionBadges(reasons = []) {
  if (!reasons.length) return '';
  return `<div class="port-attention-badges">${reasons.slice(0, 4).map(reason => {
    const label = portfolioAttentionReasonLabel(reason);
    const detail = reason.detail || reason.summary || reason.title || '';
    return `<span class="port-attention-badge ${portfolioAttentionReasonClass(reason)}" title="${escHtml(detail || label)}">${escHtml(label)}</span>`;
  }).join('')}</div>`;
}

async function loadPortfolioAttention(force = false) {
  if (!force && portfolioAttentionLoadedAt && Date.now() - portfolioAttentionLoadedAt < PORT_ATTENTION_TTL_MS) {
    return portfolioAttentionItems;
  }
  if (portfolioAttentionLoading) return portfolioAttentionLoading;
  portfolioAttentionLoading = fetch(`${API}/api/investor/inbox`, {signal: AbortSignal.timeout(25000)})
    .then(async response => {
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const payload = await response.json();
      const items = Array.isArray(payload?.items) ? payload.items : [];
      portfolioAttentionItems = items.reduce((map, item) => {
        const sym = normalizePortSymbol(item?.ticker);
        const relevant = cleanPortfolioAttentionReasons(item);
        if (sym && relevant.length) map[sym] = item;
        return map;
      }, {});
      portfolioAttentionLoadedAt = Date.now();
      return portfolioAttentionItems;
    })
    .catch(error => {
      console.warn('[portfolio attention] inbox load failed', error);
      return portfolioAttentionItems;
    })
    .finally(() => { portfolioAttentionLoading = null; });
  return portfolioAttentionLoading;
}

function maybeRefreshPortfolioAttention(pid) {
  const s = getPortState(pid);
  if (!s.attentionOnly) return;
  if (portfolioAttentionLoading) return;
  if (portfolioAttentionLoadedAt && Date.now() - portfolioAttentionLoadedAt < PORT_ATTENTION_TTL_MS) return;
  loadPortfolioAttention(false).then(() => {
    const latest = getPortState(pid);
    if (latest?.attentionOnly) renderPortPanel(pid);
  });
}

function getPortState(pid) {
  if (!portState[pid]) {
    let saved = {};
    try { const d = localStorage.getItem(`td_port_${pid}`); if (d) saved = JSON.parse(d); } catch(e) {}
    const cols = normalizePortColumns(saved);
    portState[pid] = {
      account:    saved.account    || '1',
      filter:     saved.filter     || 'all',
      attentionOnly: saved.attentionOnly === true,
      view:       saved.view       || 'ticker',
      sortCol:    saved.sortCol    || 'pnl',
      sortDir:    saved.sortDir    ?? -1,
      data:       null, loading:   false,
      colOrder:   cols.colOrder,
      colVisible: cols.colVisible,
        // Merge: zachovaj uložené + doplň chýbajúce kľúče defaultmi
      colWidths:  cols.colWidths,
      showColDrop: false, mirrorOpen: saved.mirrorOpen ?? false,
      _symFilter:  saved._symFilter || null,
    };
  }
  return portState[pid];
}

function savePortState(pid) {
  const s = portState[pid]; if (!s) return;
  localStorage.setItem(`td_port_${pid}`, JSON.stringify({
    account: s.account, filter: s.filter, view: s.view,
    attentionOnly: s.attentionOnly === true,
    sortCol: s.sortCol, sortDir: s.sortDir,
    colOrder: s.colOrder, colVisible: s.colVisible, colWidths: s.colWidths,
    _symFilter: s._symFilter || null,
  }));
  // Automaticky ulož nastavenie stĺpcov
  savePortColConfig(s);
}

async function savePortColConfig(s) {
  try {
    await fetch(`${API}/api/presets/__port_cols__`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({ colOrder: s.colOrder, colVisible: s.colVisible, colWidths: s.colWidths })
    });
  } catch(e) {}
}

async function loadPortColConfig() {
  try {
    const r = await fetch(`${API}/api/presets`);
    if (!r.ok) return null;
    const d = await r.json();
    return d['__port_cols__'] || null;
  } catch(e) { return null; }
}

function loadPortStateFromStorage(pid) {
  try {
    const d = JSON.parse(localStorage.getItem(`td_port_${pid}`) || '{}');
    const s = getPortState(pid);
    if (d.account)    s.account    = d.account;
    if (d.filter)     s.filter     = d.filter;
    if (typeof d.attentionOnly === 'boolean') s.attentionOnly = d.attentionOnly;
    if (d.view)       s.view       = d.view;
    if (d.sortCol)    s.sortCol    = d.sortCol;
    if (d.sortDir)    s.sortDir    = d.sortDir;
    if (d.colOrder || d.colVisible || d.colWidths) {
      const cols = normalizePortColumns(d);
      s.colOrder = cols.colOrder;
      s.colVisible = cols.colVisible;
      s.colWidths = cols.colWidths;
    }
  } catch(e) {}
}

async function loadPortData(pid, forceRefresh = false) {
  const s = getPortState(pid);
  if (s.loading) return;
  const account = String(s.account);
  s.loading = true;
  renderPortPanel(pid);
  try {
    const r = await fetch(`${API}/api/etoro/portfolio?account=${account}${forceRefresh ? '&refresh=1' : ''}`);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const data = await r.json();
    // Odpoveď patrí inému účtu než tomu, ktorý je práve zvolený — zahoď ju.
    // POZOR: `return` tu NESMIE obísť upratanie `s.loading`, inak by prepnutie
    // účtu počas načítavania nechalo panel navždy v stave „načítavam" a každé
    // ďalšie volanie by padlo na `if (s.loading) return`. Preto je celé
    // dokončenie vo `finally` nižšie.
    if (account !== String(s.account)) return;
    s.data = data;
    preparePortfolioSnapshot(s.data);
    rememberLiveInstruments(s.data.positions);
    rememberLiveInstruments(s.data.orders);   // WS live ceny aj pre tickery limitiek
    await hydrateOrderRates(s.data, account);
    if (account !== String(s.account)) return;
    portfolioAccountData[account] = s.data;
    scheduleWsReconciliation();
    // Force refresh nech je vidieť aj v grafoch (etoroPositionsAll/etoroOrdersAll
    // sú samostatná cache pre chart panely) — inak by graf ešte 24h ukazoval
    // staré objednávky/pozície, hoci Portfólio už má čerstvé dáta.
    // POZOR: ak backend vrátil stale:true (eToro proxy výpadok, fallback na
    // starú cache), nesmieme "potvrdiť" tieto dáta ako čerstvé — inak by ⟳
    // počas výpadku predĺžil platnosť starých dát o ďalších 24h namiesto toho,
    // aby appka skúsila znova pri najbližšej príležitosti.
    if (forceRefresh) etoroPositionsStale[account] = Boolean(s.data.stale);
    if (forceRefresh && !s.data.stale) {
      etoroPositionsAll[account] = s.data.positions || [];
      etoroOrdersAll[account] = s.data.orders || [];
      etoroPositionsFetchedAt[account] = Date.now();
    }
    updateHeaderEquities();
  } catch(e) {
    if (account === String(s.account)) {
      s.data = { error: e.message };
      scheduleWsReconciliation();
    }
  } finally {
    s.loading = false;
    if (account !== String(s.account)) {
      // Používateľ medzitým prepol účet — načítaj ten, ktorý naozaj chce.
      loadPortData(pid);
    } else {
      renderPortPanel(pid);
    }
  }
}

function livePriceForInstrument(instrumentId) {
  const iid = Number(instrumentId);
  if (!iid || typeof wsLivePrices !== 'object' || !wsLivePrices) return null;
  const wsp = wsLivePrices[iid];
  if (!wsp) return null;
  return [wsp.last, wsp.bid, wsp.ask].map(Number).find(v => Number.isFinite(v) && v > 0) ?? null;
}

async function hydrateOrderRates(data, account) {
  const orders = Array.isArray(data?.orders) ? data.orders : [];
  const ids = [...new Set(orders.map(o => Number(o.instrumentId)).filter(v => Number.isFinite(v) && v > 0))];
  if (!ids.length) return;
  try {
    const r = await fetch(`${API}/api/etoro/rates-batch?instrument_ids=${encodeURIComponent(ids.join(','))}&account=${encodeURIComponent(account || '1')}`);
    if (!r.ok) return;
    const payload = await r.json();
    const byId = {};
    for (const item of (payload.rates || [])) {
      const iid = Number(item.instrumentId);
      const price = [item.last, item.bid, item.ask].map(Number).find(v => Number.isFinite(v) && v > 0);
      if (iid && price) byId[iid] = price;
    }
    for (const o of orders) {
      const price = byId[Number(o.instrumentId)];
      if (price) o.currentRate = price;
    }
  } catch(e) {}
}

function updatePortfolioOrderRowsDom(pid, state, symbols) {
  const container = document.getElementById(`port-inner-${pid}`);
  if (!container) return;
  const orders = state?.data?.orders || [];
  for (const o of orders) {
    const sym = (o.symbol || '').toUpperCase();
    if (!symbols.has(sym)) continue;
    const cur = Number(o.currentRate);
    const rate = Number(o.rate);
    const dist = Number.isFinite(cur) && cur > 0 && Number.isFinite(rate) && rate > 0
      ? (rate - cur) / cur * 100
      : null;
    // orderId v selektore — bez neho by 2+ objednávky na ten istý ticker
    // prepisovali navzájom svoje bunky poslednou iterovanou hodnotou.
    container.querySelectorAll(`[data-port-order-current="${pid}-${sym}-${o.orderId}"]`).forEach(el => {
      el.textContent = Number.isFinite(cur) && cur > 0 ? cur.toFixed(4) : '—';
    });
    container.querySelectorAll(`[data-port-order-distance="${pid}-${sym}-${o.orderId}"]`).forEach(el => {
      if (dist == null) {
        el.textContent = '—';
        el.className = 'r';
        el.removeAttribute('title');
        return;
      }
      el.innerHTML = `<span class="${Math.abs(dist) <= 1 ? 'port-pos' : ''}" style="${Math.abs(dist) <= 1 ? 'font-weight:700;' : 'color:var(--muted);'}" title="O koľko % sa musí cena pohnúť, aby sa objednávka vyplnila">${dist >= 0 ? '+' : ''}${dist.toFixed(2)}%</span>`;
    });
  }
}

const portfolioAnalystCache = new Map();
const portfolioAnalystPending = new Map();

function analystConsensusSummary(data) {
  const consensus = data?.analyst_consensus;
  const targetRaw = data?.price_target?.mean;
  const target = targetRaw == null || targetRaw === '' ? NaN : Number(targetRaw);
  const validTarget = Number.isFinite(target) && target > 0;
  if (!consensus && !validTarget) return null;
  const buy = Number(consensus?.strong_buy || 0) + Number(consensus?.buy || 0);
  const hold = Number(consensus?.hold || 0);
  const sell = Number(consensus?.sell || 0) + Number(consensus?.strong_sell || 0);
  return {
    target: validTarget ? target : null,
    buy, hold, sell,
    cls: buy > hold && buy > sell ? 'positive'
      : sell > buy && sell > hold ? 'negative'
      : 'neutral',
    updatedAt: data?.price_target?.updated_at || data?.fetched_at || null,
    targetSource: data?.price_target?.source || null,
  };
}

async function getPortfolioAnalystInfo(symbol) {
  const sym = String(symbol || '').trim().toUpperCase();
  if (!sym) return null;
  if (portfolioAnalystCache.has(sym)) return portfolioAnalystCache.get(sym);
  if (portfolioAnalystPending.has(sym)) return portfolioAnalystPending.get(sym);
  const pending = fetch('/api/ticker/insights/' + encodeURIComponent(sym))
    .then(async response => {
      if (!response.ok) return null;
      const data = await response.json();
      return data?.error ? null : analystConsensusSummary(data);
    })
    .catch(() => null)
    .then(info => {
      portfolioAnalystCache.set(sym, info);
      portfolioAnalystPending.delete(sym);
      return info;
    });
  portfolioAnalystPending.set(sym, pending);
  return pending;
}

function applyPortfolioAnalystInfo(data, symbol, info) {
  for (const position of (data?.positions || [])) {
    if (String(position.symbol || '').toUpperCase() !== symbol) continue;
    position.analystInfo = info;
    position.analystTarget = info?.target ?? null;
  }
}

function isPortfolioStock(position) {
  const type = position?.type;
  return !type || type === 'Stock' || type === 'Other';
}

// Časový test: akcie/ETF držané dlhšie než rok (oslobodenie od dane z príjmu pri
// predaji, SK). Crypto/Forex/Commodity sem nepatria. Per-trade pohľad — každý
// obchod má vlastný dátum otvorenia.
function tradePassedYearTest(row) {
  const t = row?.type;
  const eligible = !t || t === 'Stock' || t === 'ETF' || t === 'Other';
  if (!eligible) return false;
  const raw = row.openDateTime || row.openTimestamp || row.openDate;
  if (!raw) return false;
  const opened = new Date(raw);
  if (isNaN(opened.getTime())) return false;
  const cutoff = new Date();
  cutoff.setFullYear(cutoff.getFullYear() - 1);
  return opened <= cutoff;
}

// Per ticker pohľad: hviezdička len keď VŠETKY tranže titulu prešli časovým
// testom — jedna nedávno dokúpená tranža celý titul ešte nerobí voľným na
// predaj bez dane, takže "aspoň jedna" by bolo zavádzajúce.
function tickerPassedYearTest(row) {
  const trades = row?._trades;
  if (!trades || !trades.length) return tradePassedYearTest(row);
  return trades.every(tradePassedYearTest);
}

async function ensurePortfolioAnalystTargets(pid) {
  const state = getPortState(pid);
  if (!state?.data?.positions || !state.colVisible.analystTarget) return;
  const symbols = [...new Set(state.data.positions
    .filter(isPortfolioStock)
    .map(position => String(position.symbol || '').trim().toUpperCase())
    .filter(Boolean))];
  const queue = symbols.filter(symbol =>
    !state.data.positions.some(position =>
      String(position.symbol || '').toUpperCase() === symbol &&
      Object.prototype.hasOwnProperty.call(position, 'analystInfo')));
  if (!queue.length) return;

  let cursor = 0;
  const worker = async () => {
    while (cursor < queue.length) {
      const symbol = queue[cursor++];
      const info = await getPortfolioAnalystInfo(symbol);
      if (getPortState(pid).data !== state.data) return;
      applyPortfolioAnalystInfo(state.data, symbol, info);
      document.querySelectorAll(`[data-port-analyst="${pid}-${symbol}"]`).forEach(cell => {
        cell.innerHTML = fmtPortVal(info, 'analystTarget');
      });
    }
  };
  await Promise.all([worker(), worker()]);
}

// Týždenný pohyb CENY titulu voči eToro oficiálnemu close minulého týždňa
// (`weeklyClose` z backendu). Zámerne nie P/L pozície: tranža kúpená v stredu
// by inak dostala pohyb od piatku, ktorý nevlastnila (rozhodnutie používateľa).
// Rovnaké pre všetky tranže titulu, takže per-ticker riadok ho nesčítava.
function portWeeklyPct(row) {
  const base = Number(row?.weeklyClose);
  const price = Number(row?.currentRate);
  if (!(base > 0) || !(price > 0)) return null;
  return (price - base) / base * 100;
}

function fmtPortVal(val, fmt) {
  if (val == null || val === '') return '<span style="color:var(--muted)">—</span>';
  if (fmt === 'analystTarget') {
    if (!val || typeof val !== 'object') return '<span style="color:var(--muted)">—</span>';
    const target = Number(val.target);
    const targetText = Number.isFinite(target) && target > 0 ? fmtPrice(target) : '—';
    const title = `Buy / Hold / Sell: ${val.buy}/${val.hold}/${val.sell}${val.targetSource === 'finviz' ? ' · Cieľ: Finviz' : ''}${val.updatedAt ? ` · ${val.updatedAt}` : ''}`;
    return `<div class="port-analyst-target ${val.cls || 'neutral'}" title="${escHtml(title)}">
      <strong>${targetText}</strong><span>${val.buy}/${val.hold}/${val.sell}${val.targetSource === 'finviz' ? ' · Finviz' : ''}</span>
    </div>`;
  }
  const n = parseFloat(val);
  switch(fmt) {
    case 'sym':   return ''; // handled separately
    case 'type':  return `<span class="port-type-badge port-type-${val}">${val}</span>`;
    case 'dir':   return val
      ? '<span class="port-dir-buy">▲ BUY</span>'
      : '<span class="port-dir-sell">▼ SELL</span>';
    case 'date':  return val ? val.substring(0,10) : '—';
    case 'usd':   return `$${n.toFixed(2)}`;
    case 'num4':  return n.toFixed(4);
    case 'price': return n.toFixed(4);
    case 'pnl':   return `<span class="${n>=0?'port-pos':'port-neg'}">${n>=0?'+':''}$${n.toFixed(2)}</span>`;
    case 'pct':   return `<span class="port-pct ${n>=0?'port-pos':'port-neg'}">${n>=0?'+':''}${n.toFixed(2)}%</span>`;
    case 'lev':   return `x${n}`;
    case 'id':    return `<span style="color:var(--muted);font-size:9px;">${val}</span>`;
    default:      return String(val);
  }
}

// ── Periodická resynchronizácia snapshotu ────────────────────────────────────
// Živé súčty sú extrapolácia zo snapshotu, takže sa od reality postupne
// vzďaľujú. Namiesto vylepšovania odhadu sa snapshot pravidelne obnoví —
// odchýlka sa tým nemôže kumulovať a hlavička ostane zároveň živá.
//
// Beží LEN keď je karta viditeľná: refresh=1 obchádza 24h POSITIONS_CACHE_TTL
// a ide na eToro, takže nemá zmysel volať to do prázdna na skrytej karte.
const PORTFOLIO_RESYNC_MS = 5 * 60 * 1000;
let _portfolioResyncTimer = null;

let _lastResyncAt = 0;

async function resyncPortfolioSnapshots() {
  if (document.visibilityState !== 'visible') return;
  _lastResyncAt = Date.now();
  for (const acct of ['1', '2']) {
    if (!portfolioAccountData[acct]) continue;   // účet sa ešte nenačítal
    try {
      const r = await fetch(`${API}/api/etoro/portfolio?account=${acct}&refresh=1`);
      if (!r.ok) continue;
      const data = await r.json();
      // Pri výpadku proxy vracia backend staršie dáta s `stale: true` — tie by
      // resync len "potvrdili" ako čerstvé, takže sa ignorujú (rovnaký dôvod
      // ako pri manuálnom refreshi Portfólia).
      if (data?.stale || !data?.positions || !data?.summary) continue;
      preparePortfolioSnapshot(data);
      portfolioAccountData[acct] = data;
      if (typeof rememberLiveInstruments === 'function') rememberLiveInstruments(data.positions);
      // Panel Portfólia drží vlastný `s.data` — bez tohto ostala tabuľka aj
      // súhrn (cash, P/L) na snapshote z načítania stránky, kým hlavička už
      // mala čerstvý.
      const panels = Object.entries(portState).filter(([, st]) => String(st.account) === acct && st.data && !st.loading);
      if (panels.length) {
        try { await hydrateOrderRates(data, acct); } catch (e) {}
        if (typeof rememberLiveInstruments === 'function') rememberLiveInstruments(data.orders);
      }
      for (const [pid, st] of panels) {
        if (st.loading || String(st.account) !== acct) continue;
        st.data = data;
        // Prekreslenie panela by bez tohto vrátilo posunutú tabuľku na začiatok.
        const cont = document.getElementById('port-inner-' + pid);
        const scrolled = [];
        for (let el = cont; el; el = el.parentElement) if (el.scrollTop) scrolled.push([el, el.scrollTop, el.scrollLeft]);
        const inner = cont ? [...cont.querySelectorAll('*')].filter(el => el.scrollTop || el.scrollLeft)
          .map(el => [el.className, el.scrollTop, el.scrollLeft]) : [];
        try { renderPortPanel(pid); } catch (e) {}
        for (const [el, top, left] of scrolled) { el.scrollTop = top; el.scrollLeft = left; }
        for (const [cls, top, left] of inner) {
          try {
            const el = typeof cls === 'string' && cls.trim() && cont.querySelector('.' + cls.trim().split(/\s+/).join('.'));
            if (el) { el.scrollTop = top; el.scrollLeft = left; }
          } catch (e) {}
        }
      }
    } catch (e) { /* fail-soft: ďalší pokus o 5 minút */ }
  }
  if (typeof updateHeaderEquities === 'function') updateHeaderEquities();
  if (typeof updateHomeKpiLive === 'function') updateHomeKpiLive();
}

// Snapshot zo serverovej cache môže byť až 24 h starý (2026-12-10: cash $0,91
// a P/L o ~$300 vyšší než eToro, nikto ho neobnovil). Interval 5 min nestačí:
// po otvorení stránky alebo návrate na kartu sa ukazoval starý stav. Preto
// resync aj krátko po štarte a pri návrate na kartu, ak je posledný starší.
function resyncPortfolioIfStale() {
  if (Date.now() - _lastResyncAt >= PORTFOLIO_RESYNC_MS) resyncPortfolioSnapshots();
}

function startPortfolioResync() {
  if (_portfolioResyncTimer) return;
  _portfolioResyncTimer = setInterval(resyncPortfolioSnapshots, PORTFOLIO_RESYNC_MS);
  setTimeout(resyncPortfolioIfStale, 8000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') resyncPortfolioIfStale();
  });
}

function preparePortfolioSnapshot(data) {
  if (!data || data.error) return;
  const sum = data.summary || {};
  sum._snapshotTotalPnl = Number(sum.total_pnl || 0);
  sum._snapshotEquity = Number(sum.equity || 0);
  sum._liveTotalPnl = sum._snapshotTotalPnl;
  sum._liveEquity = sum._snapshotEquity;
  (data.positions || []).forEach(pos => {
    pos._snapshotPnl = Number(pos.pnl || 0);
    pos._snapshotCurrentRate = Number(pos.currentRate || 0);
    pos._previousClose = Number(pos.previousClose || 0);
    pos._livePnl = pos._snapshotPnl;
    pos._liveDailyPnl = Number(pos.dailyPnl || 0);
  });
}

// Odhad P/L z živej ceny. Je to EXTRAPOLÁCIA zo snapshotu, nie meraná hodnota —
// `(cena − snapshot) × units`. Pôvodne bol krypto z odhadu vynechaný, lebo pri
// TRX (~35 900 jednotiek) nameraný drift 2026-08-06 bol +$37 proti eToro
// (serverový súčet pritom sedel na dva centy). Skutočná príčina, overená
// naživo 2026-08-19 cez eToro Public API (get-instruments-overview vs
// get-my-portfolio-summary v tom istom momente): WS `livePrice` uprednostňoval
// `LastExecution` (cena POSLEDNÉHO obchodu KOHOKOĽVEK na trhu), kým eToro
// dlhú pozíciu oceňuje BIDOM — TRX currentRate v portfóliu (0,33343) sedel
// PRESNE na dobovom bide (0,33343), nie na ask (0,33348) ani na last. Nebola
// to amplifikácia šumu veľkým počtom jednotiek, bola to systematicky zlá
// strana spreadu — tá sa veľkým počtom jednotiek len zviditeľnila.
// `valuationPriceForDirection()` preto namiesto jedného `livePrice` použije
// bid pre long a ask pre short (rovnaká konvencia ako eToro), takže krypto už
// nie je potrebné z odhadu vynechávať.
function valuationPriceForDirection(direction, livePrice, priceObj) {
  const bid = Number(priceObj?.bid);
  const ask = Number(priceObj?.ask);
  const sidePrice = direction === -1
    ? (Number.isFinite(ask) && ask > 0 ? ask : null)
    : (Number.isFinite(bid) && bid > 0 ? bid : null);
  return sidePrice ?? livePrice;
}

function estimatePositionLivePnl(pos, livePrice, priceObj) {
  const snapshotPnl = Number(pos._snapshotPnl ?? pos.pnl ?? 0);
  const snapshotRate = Number(pos._snapshotCurrentRate || pos.currentRate || 0);
  const units = Number(pos.units || 0);
  if (!Number.isFinite(livePrice) || livePrice <= 0 || !snapshotRate || !units) return snapshotPnl;
  const direction = pos.isBuy === false ? -1 : 1;
  const valuationPrice = valuationPriceForDirection(direction, livePrice, priceObj);
  return snapshotPnl + (valuationPrice - snapshotRate) * units * direction * positionPriceFx(pos);
}

// USD za jednotku ceny (backend `priceFx`, odvodené z amount/pnl/units/rate).
// Cena NOVO-B.CO je v DKK, P/L v USD — bez prepočtu bol pohyb ~7× nadsadený.
function positionPriceFx(pos) {
  const fx = Number(pos?.priceFx);
  return Number.isFinite(fx) && fx > 0 ? fx : 1;
}

function recalcPortfolioLiveSummary(data) {
  if (!data?.positions || !data.summary) return;
  const sum = data.summary;
  const snapshotTotal = Number(sum._snapshotTotalPnl ?? sum.total_pnl ?? 0);
  const snapshotEquity = Number(sum._snapshotEquity ?? sum.equity ?? 0);
  const liveTotal = data.positions.reduce((acc, pos) => acc + Number(pos._livePnl ?? pos.pnl ?? 0), 0);
  const snapshotRows = data.positions.reduce((acc, pos) => acc + Number(pos._snapshotPnl ?? pos.pnl ?? 0), 0);
  const liveDelta = liveTotal - snapshotRows;
  sum._liveTotalPnl = snapshotTotal + liveDelta;
  sum._liveEquity = snapshotEquity + liveDelta;
  sum._liveDailyPnl = data.positions.reduce(
    (acc, pos) => acc + Number(pos._liveDailyPnl ?? pos.dailyPnl ?? 0),
    0
  );
}

function updatePortfolioSummaryDom(pid, data) {
  const sum = data?.summary;
  if (!sum) return;
  const pnl = Number(sum._liveTotalPnl ?? sum.total_pnl ?? 0);
  const eq = Number(sum._liveEquity ?? sum.equity ?? 0);
  const daily = Number(sum._liveDailyPnl ?? sum.daily_pnl ?? 0);
  const pnlEl = document.getElementById(`port-sum-${pid}-pnl`);
  const eqEl = document.getElementById(`port-sum-${pid}-equity`);
  const dailyEl = document.getElementById(`port-sum-${pid}-daily`);
  if (pnlEl) {
    pnlEl.className = `port-sum-val ${pnl >= 0 ? 'port-pos' : 'port-neg'}`;
    pnlEl.textContent = `${pnl >= 0 ? '+' : ''}$${pnl.toFixed(2)}`;
  }
  if (eqEl) eqEl.textContent = `$${eq.toFixed(2)}`;
  if (dailyEl) {
    dailyEl.className = `port-sum-val ${daily >= 0 ? 'port-pos' : 'port-neg'}`;
    dailyEl.textContent = `${daily >= 0 ? '+' : ''}$${daily.toFixed(2)}`;
  }
}

function findLivePortfolioSummaryByAccount(accountId) {
  const wanted = String(accountId);
  for (const state of Object.values(portState)) {
    if (String(state?.account || '1') !== wanted || !state?.data?.summary) continue;
    return state.data.summary;
  }
  return null;
}

function updateHeaderEquities() {
  const accounts = etoroAccounts.length ? etoroAccounts : [{ id:'1', name:'Ucet 1' }, { id:'2', name:'Ucet 2' }];
  for (const acc of accounts.slice(0, 2)) {
    const id = String(acc.id);
    const label = document.getElementById(`header-equity-label-${id}`);
    const valEl = document.getElementById(`header-equity-${id}`);
    const box = valEl?.closest('.header-equity');
    if (label) label.textContent = acc.name || `Ucet ${id}`;
    if (!valEl || !box) continue;
    const sum = findLivePortfolioSummaryByAccount(id) || portfolioAccountData[id]?.summary || etoroSummary[id] || null;
    const eq = Number(sum?._liveEquity ?? sum?.equity);
    if (Number.isFinite(eq) && eq > 0) {
      valEl.textContent = `$${eq.toFixed(2)}`;
      box.classList.add('live');
      box.classList.remove('stale');
    } else {
      valEl.textContent = '--';
      box.classList.remove('live');
      box.classList.add('stale');
    }
  }
}

// Index symbol → [pozícia, účet] zo všetkých zdrojov naraz. Predtým sa pre KAŽDÝ
// symbol kopíroval celý zoznam pozícií oboch účtov a až potom filtroval —
// pri ~86 tituloch to bolo ~40 ms na každý prepočet Portfólia (2026-12-05).
function portfolioLiveAggregateIndex() {
  const index = new Map();
  const add = (pos, acct) => {
    const sym = normalizePortSymbol(pos?.symbol);
    if (!sym) return;
    let list = index.get(sym);
    if (!list) index.set(sym, list = []);
    list.push([pos, acct]);
  };
  const seenData = new Set();
  for (const [pid, state] of Object.entries(portState || {})) {
    const data = state?.data;
    if (!data?.positions || seenData.has(data)) continue;
    seenData.add(data);
    for (const pos of data.positions) add(pos, String(state.account || pid || ''));
  }
  for (const [accountId, data] of Object.entries(portfolioAccountData || {})) {
    if (!data?.positions || seenData.has(data)) continue;
    seenData.add(data);
    for (const pos of data.positions) add(pos, String(accountId || ''));
  }
  for (const [accountId, list] of Object.entries(etoroPositionsAll || {})) {
    if (Array.isArray(list)) for (const pos of list) add(pos, String(accountId || pos._acct || ''));
  }
  return index;
}

function getPortfolioLiveAggregateForSymbol(symbol, aggIndex = null) {
  const sym = normalizePortSymbol(symbol);
  if (!sym) return null;

  const entries = (aggIndex || portfolioLiveAggregateIndex()).get(sym) || [];
  const seenPositions = new Set();
  const unique = [];
  for (const [pos, acct] of entries) {
    const key = `${acct || pos._acct || pos.accountId || ''}:${pos.positionId || pos.openTimestamp || pos.openRate || ''}:${pos.amount || ''}:${pos.units || ''}`;
    if (seenPositions.has(key)) continue;
    seenPositions.add(key);
    unique.push(pos);
  }

  if (!unique.length) {
    const h = _holdings?.[sym];
    if (!h) return null;
    const pnl = Number(h.pnl || 0);
    const amount = Number(h.amount || 0);
    const pct = Number.isFinite(Number(h.pnl_pct))
      ? Number(h.pnl_pct)
      : (amount ? pnl / amount * 100 : 0);
    return { symbol: sym, count: Number(h.count || 1), pnl, amount, pct, pnl_pct: pct, source: 'holdings' };
  }

  const amount = unique.reduce((sum, pos) => sum + Number(pos.amount || 0), 0);
  const pnl = unique.reduce((sum, pos) => sum + Number(pos._livePnl ?? pos.pnl ?? 0), 0);
  const dailyPnl = unique.reduce((sum, pos) => sum + Number(pos._liveDailyPnl ?? pos.dailyPnl ?? 0), 0);
  const units = unique.reduce((sum, pos) => sum + Math.abs(Number(pos.units || 0)), 0);
  const pct = amount ? pnl / amount * 100 : 0;
  const dailyPnlPct = amount ? dailyPnl / amount * 100 : null;
  const currentRates = unique.map(pos => Number(pos.currentRate)).filter(v => Number.isFinite(v) && v > 0);
  const previousCloses = unique.map(pos => Number(pos._previousClose ?? pos.previousClose)).filter(v => Number.isFinite(v) && v > 0);
  const currentRate = currentRates.length ? currentRates[currentRates.length - 1] : null;
  const previousClose = previousCloses.length ? previousCloses[previousCloses.length - 1] : null;
  const dailyChangePct = currentRate && previousClose
    ? (currentRate - previousClose) / previousClose * 100
    : null;

  return {
    symbol: sym,
    count: unique.length,
    pnl,
    amount,
    pct,
    pnl_pct: pct,
    dailyPnl,
    dailyPnlPct,
    dailyChangePct,
    currentRate,
    previousClose,
    units,
    source: 'portfolio',
  };
}

async function loadHeaderPortfolioAccounts() {
  const accountIds = (etoroAccounts.length ? etoroAccounts.map(a => String(a.id)) : ['1', '2']).slice(0, 2);
  await Promise.all(accountIds.map(async accountId => {
    if (portfolioAccountData[accountId]) return;
    try {
      const r = await fetch(`${API}/api/etoro/portfolio?account=${accountId}`);
      if (!r.ok) return;
      const data = await r.json();
      preparePortfolioSnapshot(data);
      portfolioAccountData[accountId] = data;
      rememberLiveInstruments(data.positions);
    } catch(e) {}
  }));
  updateHeaderEquities();
}

// skipTotals: dávkový flush tickov prepočíta SPOLU riadok raz za dávku sám.
function updatePortfolioTickerRowsDom(pid, state, symbols, filteredRows) {
  const container = document.getElementById(`port-inner-${pid}`);
  if (!container) return;
  const byTicker = state.view === 'ticker';
  const rows = byTicker ? filteredRows : (state.data?.positions || []);
  for (const row of rows) {
    if (!symbols.has(row.symbol)) continue;
    const rowKey = `${pid}-${byTicker ? row.symbol : (row.positionId || row.symbol)}`;
    const livePnl = Number(row._livePnl ?? row.pnl ?? 0);
    const pct = row.amount ? livePnl / row.amount * 100 : (row.pnlPct ?? 0);
    const values = {
      currentRate: [row.currentRate, 'price'],
      dailyPnl: [byTicker ? row.dailyPnl : (row._liveDailyPnl ?? row.dailyPnl), 'pnl'],
      weeklyPct: [portWeeklyPct(row), 'pct'],
      pnl: [livePnl, 'pnl'],
      pnlPct: [Number(byTicker ? (row._livePnlPct ?? pct) : pct), 'pct'],
    };
    for (const [key, [value, format]] of Object.entries(values)) {
      container.querySelectorAll(`[data-port-cell="${rowKey}-${key}"]`).forEach(el => {
        el.innerHTML = fmtPortVal(value, format);
      });
    }
  }
}

// SPOLU riadok: rovnaké live hodnoty ako bunky riadkov — počítané z toho
// istého zdroja (getFilteredPositions), takže sedí aj s filtrami/drilldownom.
function updatePortfolioTotalsDom(pid, state, filteredRows = null) {
  const pnlEl = document.querySelector(`[data-port-total="${pid}-pnl"]`);
  const pctEl = document.querySelector(`[data-port-total="${pid}-pnlPct"]`);
  if (!pnlEl && !pctEl) return;
  const rows = filteredRows || getFilteredPositions(state);
  const invested = rows.reduce((s, r) => s + (r.amount || 0), 0);
  const pnl = rows.reduce((s, r) => s + Number(r._livePnl ?? r.pnl ?? 0), 0);
  const pct = invested ? pnl / invested * 100 : 0;
  const cls = pnl >= 0 ? 'port-pos' : 'port-neg';
  const sign = pnl >= 0 ? '+' : '';
  if (pnlEl) pnlEl.innerHTML = `<span class="${cls}" style="font-weight:700;">${sign}$${pnl.toFixed(2)}</span>`;
  if (pctEl) pctEl.innerHTML = `<span class="${cls}" style="font-weight:700;">${sign}${pct.toFixed(2)}%</span>`;
}

// Živé triedenie: po každom price ticku (updatePortfolioTickerRowsDom už napatchol
// bunky) fyzicky preusporiada <tr> podľa aktuálneho s.sortCol/sortDir bez full
// re-renderu, s FLIP animáciou (First-Last-Invert-Play) namiesto skoku.
function reorderPortRowsIfSorted(pid, state, filteredRows = null) {
  // Panel môže mať aj orders/mirrors <table class="port-table"> bez data-port-row
  // riadkov — nájdi konkrétne ten tbody, čo obsahuje hlavné pozičné riadky.
  const container = document.getElementById(`port-inner-${pid}`);
  if (!container) return;
  const anchorRow = container.querySelector('tr[data-port-row]');
  const tbody = anchorRow?.parentElement;
  if (!tbody) return;

  const currentRows = Array.from(tbody.querySelectorAll('tr[data-port-row]'));
  if (currentRows.length < 2) return;

  const sortedRows = filteredRows || getFilteredPositions(state);
  if (!sortedRows || sortedRows.length !== currentRows.length) return; // filter/data mismatch mid-tick — skip, next full render fixes it

  const prefix = `${pid}-`;
  const rowMap = new Map();
  for (const tr of currentRows) {
    const key = tr.getAttribute('data-port-row').slice(prefix.length);
    rowMap.set(key, tr);
  }

  const sortedNodes = sortedRows.map(r => rowMap.get(String(r.positionId || r.symbol || '')));
  if (sortedNodes.some(row => !row) || new Set(sortedNodes).size !== currentRows.length) return;
  const changedRows = currentRows.filter((row, i) => row !== sortedNodes[i]);
  if (!changedRows.length) return;

  // Prerušenie: ak ešte beží predchádzajúca animácia, zruš ju čisto pred štartom novej.
  if (tbody._flipCleanup) { tbody._flipCleanup(); tbody._flipCleanup = null; }

  // Large reorders skip FLIP to avoid forcing layout for the whole table.
  const firstRects = new Map();
  if (changedRows.length <= 30) {
    for (const tr of changedRows) firstRects.set(tr, tr.getBoundingClientRect().top);
  }

  let next = null;
  for (let i = sortedNodes.length - 1; i >= 0; i--) {
    const tr = sortedNodes[i];
    if (tr !== currentRows[i] && tr.nextElementSibling !== next) tbody.insertBefore(tr, next);
    next = tr;
  }

  const animated = [];
  const deltas = [...firstRects].map(([tr, top]) => [tr, top - tr.getBoundingClientRect().top]);
  for (const [tr, dy] of deltas) {
    if (Math.abs(dy) < 0.5) continue;
    animated.push(tr);
    tr.style.transition = 'none';
    tr.style.transform = `translateY(${dy}px)`;
  }
  if (!animated.length) return;
  void tbody.offsetHeight; // force reflow, aby sa invert aplikoval pred play

  // PLAY
  for (const tr of animated) {
    tr.style.transition = 'transform .25s ease';
    tr.style.transform = '';
  }

  const cleanup = () => {
    for (const tr of animated) { tr.style.transition = ''; tr.style.transform = ''; }
    tbody._flipCleanup = null;
    tbody.removeEventListener('transitionend', onEnd);
    clearTimeout(fallbackTimer);
  };
  const onEnd = (ev) => { if (ev.target.parentNode === tbody) cleanup(); };
  tbody.addEventListener('transitionend', onEnd);
  const fallbackTimer = setTimeout(cleanup, 400); // istota, keby transitionend nenaskočil (napr. dy bolo 0 pre všetky)
  tbody._flipCleanup = cleanup;
}

function getVisibleCols(s) {
  return s.colOrder
    .map(k => PORT_COLS.find(c => c.key === k))
    .filter(c => c && s.colVisible[c.key]);
}

function portColWidth(s, key) {
  const saved = Number(s.colWidths?.[key]);
  if (Number.isFinite(saved) && saved >= 50) return Math.min(520, saved);
  return PORT_DEFAULT_WIDTHS[key] || 110;
}

function portColStyle(s, key) {
  const w = portColWidth(s, key);
  return ` style="width:${w}px;min-width:${w}px;max-width:${w}px;"`;
}

function groupPortRowsByTicker(rows) {
  const groups = {};
  for (const r of rows) {
    const sym = r.symbol || '';
    if (!groups[sym]) groups[sym] = {
      ...r,
      amount:   r.amount   || 0,
      pnl:      r.pnl      || 0,
      _livePnl: r._livePnl ?? r.pnl ?? 0,
      dailyPnl: r.dailyPnl || 0,
      fees:     r.fees     || 0,
      _count: 1, _trades: [r]
    };
    else {
      const g = groups[sym];
      g.amount    += (r.amount   || 0);
      g.pnl       += (r.pnl      || 0);
      g._livePnl  += (r._livePnl ?? r.pnl ?? 0);
      g.dailyPnl  += (r.dailyPnl || 0);
      g.fees      += (r.fees     || 0);
      g.units     = (g.units || 0) + (r.units || 0);
      g._count    += 1;
      g._trades.push(r);
      g.pnlPct = g.amount ? g.pnl / g.amount * 100 : 0;
      if (g._livePnl != null) g._livePnlPct = g.amount ? g._livePnl / g.amount * 100 : 0;
      const totalUnits = g._trades.reduce((sum, t) => sum + (t.units || 0), 0);
      g.openRate = totalUnits > 0
        ? g._trades.reduce((sum, t) => sum + (t.openRate || 0) * (t.units || 0), 0) / totalUnits
        : g._trades.reduce((sum, t) => sum + (t.openRate || 0), 0) / g._trades.length;
      const currentRates = g._trades
        .map(t => Number(t.currentRate))
        .filter(v => Number.isFinite(v) && v > 0);
      g.currentRate = currentRates.length
        ? currentRates.reduce((sum, v) => sum + v, 0) / currentRates.length
        : g.currentRate;
    }
  }
  return groups;
}

function getFilteredPositions(s, aggIndex = null) {
  if (!s.data?.positions) return [];
  let rows = s.data.positions;
  // Filter podľa typu — Other/null zaraď do Stocks
  if (s.filter !== 'all' && s.filter !== 'mirrors') {
    rows = rows.filter(r => {
      const t = r.type || 'Stock';
      if (s.filter === 'Stock') return t === 'Stock' || t === 'Other' || !t;
      return t === s.filter;
    });
  }
  // Symbol drilldown filter
  if (s._symFilter) {
    rows = rows.filter(r => r.symbol === s._symFilter);
  }
  // Per ticker — zoskup podľa symbolu
  if (s.view === 'ticker') {
    const groups = {};
    for (const r of rows) {
      if (!groups[r.symbol]) groups[r.symbol] = {
        ...r,
        amount:   r.amount   || 0,
        pnl:      r.pnl      || 0,
        _livePnl: r._livePnl ?? r.pnl ?? 0,
        // pct aj pre single-trade skupinu — else vetva sa pri nej nespustí
        // a zdedená hodnota z ...r by bola snapshot (nekonzistentná s live pnl)
        _livePnlPct: r.amount ? (Number(r._livePnl ?? r.pnl ?? 0) / r.amount * 100) : (r.pnlPct || 0),
        dailyPnl: r.dailyPnl || 0,
        fees:     r.fees     || 0,
        _count: 1, _trades: [r]
      };
      else {
        const g = groups[r.symbol];
        g.amount    += (r.amount   || 0);
        g.pnl       += (r.pnl      || 0);
        g._livePnl  += (r._livePnl ?? r.pnl ?? 0);
        g.dailyPnl  += (r.dailyPnl || 0);
        g.fees      += (r.fees     || 0);
        g.units     = (g.units || 0) + (r.units || 0);
        g._count    += 1;
        g._trades.push(r);
        g.pnlPct = g.amount ? g.pnl / g.amount * 100 : 0;
        if (g._livePnl != null) g._livePnlPct = g.amount ? g._livePnl / g.amount * 100 : 0;
        // Vážený priemer vstupnej ceny (weighted by units)
        const totalUnits = g._trades.reduce((s, t) => s + (t.units || 0), 0);
        g.openRate = totalUnits > 0
          ? g._trades.reduce((s, t) => s + (t.openRate || 0) * (t.units || 0), 0) / totalUnits
          : g._trades.reduce((s, t) => s + (t.openRate || 0), 0) / g._trades.length;
        const currentRates = g._trades
          .map(t => Number(t.currentRate))
          .filter(v => Number.isFinite(v) && v > 0);
        g.currentRate = currentRates.length
          ? currentRates.reduce((s, v) => s + v, 0) / currentRates.length
          : g.currentRate;
      }
    }
    rows = Object.values(groups);
  }
  const attentionGroups = s.view === 'ticker'
    ? Object.fromEntries(rows.map(row => [normalizePortSymbol(row.symbol), row]))
    : groupPortRowsByTicker(rows);
  const attentionBySymbol = {};
  aggIndex ??= portfolioLiveAggregateIndex();
  for (const group of Object.values(attentionGroups)) {
    const reasons = portfolioAttentionReasonsForRow(group, aggIndex);
    if (reasons.length) attentionBySymbol[normalizePortSymbol(group.symbol)] = reasons;
  }
  if (s.attentionOnly) {
    rows = rows.filter(row => attentionBySymbol[normalizePortSymbol(row.symbol)]);
  }
  if (s.tickerSetSymbols) {
    rows = rows.filter(row => s.tickerSetSymbols.has(normalizePortSymbol(row.symbol)));
  }
  for (const row of rows) {
    row._attentionReasons = attentionBySymbol[normalizePortSymbol(row.symbol)] || [];
  }
  // Sort — pnl/pnlPct majú live-aktualizovanú tieňovú hodnotu (_livePnl/_livePnlPct
  // na zoskupených riadkoch, _livePnl priamo na surových pozíciách); ak by sme
  // triedili podľa statického r.pnl, live re-order (reorderPortRowsIfSorted) by
  // pri týchto stĺpcoch nikdy nezachytil zmenu poradia. dailyPnl je už live priamo
  // (updatePositionRowsWithLive prepisuje pos.dailyPnl), netreba špeciálny prípad.
  const resolveSortVal = (r) => {
    if (s.sortCol === 'pnl') return Number(r._livePnl ?? r.pnl ?? 0);
    // null (krypto, chýbajúci close) na koniec v oboch smeroch triedenia
    if (s.sortCol === 'weeklyPct') return portWeeklyPct(r) ?? 1e15 * s.sortDir;
    if (s.sortCol === 'pnlPct') {
      if (r._livePnlPct != null) return Number(r._livePnlPct);
      const livePnl = Number(r._livePnl ?? r.pnl ?? 0);
      return r.amount ? (livePnl / r.amount * 100) : Number(r.pnlPct ?? 0);
    }
    return r[s.sortCol] ?? '';
  };
  rows.sort((a, b) => {
    const va = resolveSortVal(a), vb = resolveSortVal(b);
    if (typeof va === 'number') return (va - vb) * s.sortDir;
    return String(va).localeCompare(String(vb)) * s.sortDir;
  });
  return rows;
}

function exportPortCSV(pid) {
  const s = getPortState(pid);
  if (!s.data?.positions) return;
  const cols = getVisibleCols(s).filter(col => col.key !== 'spark30');
  const rows = getFilteredPositions(s);
  const lines = [cols.map(c => c.label).join(',')];
  for (const r of rows) {
    lines.push(cols.map(c => {
      const v = r[c.key];
      return v == null ? '' : `"${String(v).replace(/"/g,'""')}"`;
    }).join(','));
  }
  // Mirrors
  if (s.filter === 'all' || s.filter === 'mirrors') {
    lines.push('');
    lines.push('"Smart portfóliá / Copy"');
    lines.push('"Názov","Investované","P/L ($)","P/L (%)","Closed P/L","Pozícií"');
    for (const m of (s.data.mirrors || [])) {
      lines.push(`"${m.name}","${m.amount}","${m.pnl}","${m.pnlPct}","${m.closedPnl}","${m.posCount}"`);
    }
  }
  const blob = new Blob([lines.join("\n")], {type:"text/csv;charset=utf-8;"});
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `portfolio_${s.account}_${new Date().toISOString().slice(0,10)}.csv`;
  a.click();
}

function portToggleInsights() {
  const row = document.querySelector('#port-inner-main .port-workspace');
  if (!row) return;
  const collapsed = row.classList.toggle('insights-collapsed');
  localStorage.setItem('td_port_insights_collapsed', collapsed ? '1' : '0');
  const button = document.getElementById('port-insights-toggle');
  if (button) button.setAttribute('aria-expanded', String(!collapsed));
}

const portSparkCache = new Map();
const portSparkPending = new Set();

function portSparkHtml(symbol) {
  const cached = portSparkCache.get(symbol);
  if (!cached) return '<span class="muted" title="Načítava sa história cien">…</span>';
  const series = cached.series;
  if (!series) return `<span class="muted" title="${cached.error ? 'Históriu sa nepodarilo načítať' : 'Málo dostupných denných cien'}">—</span>`;
  const prices = series.closes;
  const change = ((prices.at(-1) / prices[0] - 1) * 100).toFixed(1);
  const label = `${series.from} až ${series.to} · ${Number(change) >= 0 ? '+' : ''}${change} %`;
  return `<span class="port-sparkline" role="img" aria-label="${escHtml(label)}" title="${escHtml(label)}">${drawSparkSvg(prices, Number(change) >= 0, 76, 24)}</span>`;
}

async function loadPortSparklines(rows) {
  const symbols = [...new Set(rows.map(row => normalizeTickerDestination(row.symbol)).filter(Boolean))]
    .filter(symbol => !portSparkPending.has(symbol) && (portSparkCache.get(symbol)?.expires || 0) <= Date.now());
  symbols.forEach(symbol => portSparkPending.add(symbol));
  for (let i = 0; i < symbols.length; i += 120) {
    const batch = symbols.slice(i, i + 120);
    let items = {}, error = false;
    try {
      const response = await fetch(`${API}/api/portfolio/sparklines?symbols=${encodeURIComponent(batch.join(','))}`);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      items = (await response.json()).items || {};
    } catch (e) {
      error = true;
    }
    const expires = Date.now() + (error ? 60000 : 15 * 60000);
    for (const symbol of batch) {
      const series = items[symbol];
      const valid = series?.closes?.length >= 2 && series.closes.every(price => Number.isFinite(price) && price > 0);
      const previous = portSparkCache.get(symbol);
      portSparkCache.set(symbol, {series: valid ? series : (error ? previous?.series : null), error, expires});
      portSparkPending.delete(symbol);
    }
    const loaded = new Set(batch);
    for (const cell of document.querySelectorAll('[data-port-spark]')) {
      if (loaded.has(cell.dataset.portSpark)) cell.innerHTML = portSparkHtml(cell.dataset.portSpark);
    }
  }
}

function renderPortPanel(pid) {
  const cont = document.getElementById('port-inner-' + pid);
  if (!cont) return;
  const s = getPortState(pid);
  const accts = etoroAccounts.length ? etoroAccounts : [{id:'1',name:'Účet 1'},{id:'2',name:'Účet 2'}];

  if (s.loading) {
    cont.innerHTML = `<div style="padding:20px;text-align:center;color:var(--muted);font-family:var(--font-mono);font-size:12px;">Načítavam portfólio…</div>`;
    return;
  }
  if (s.data?.error) {
    cont.innerHTML = `<div style="padding:20px;color:var(--red);font-family:var(--font-mono);font-size:12px;">⚠ ${s.data.error}<br><small>Beží eToro proxy na :8765?</small></div>`;
    return;
  }
  if (!s.data) {
    cont.innerHTML = `<div style="padding:20px;text-align:center;color:var(--muted);font-family:var(--font-mono);font-size:12px;">Klikni ⟳ pre načítanie</div>`;
    return;
  }

  maybeRefreshPortfolioAttention(pid);

  const sum = s.data.summary || {};
  const rows = getFilteredPositions(s);
  const cols = getVisibleCols(s);
  const mirrors = s.data.mirrors || [];
  const showMirrors = !s.attentionOnly && !s.tickerSet && (s.filter === 'all' || s.filter === 'mirrors') && mirrors.length;

  // Zostav HTML
  let html = `<div class="port-panel">`;

  // Toolbar
  html += `<div class="port-toolbar">`;
  // Účty
  html += `<div class="tb-group"><span class="tb-label">Účet</span><div class="tb-items">`;
  for (const acc of accts) {
    html += `<button class="port-acct-btn${s.account===acc.id?' active':''}"
      onclick="portSetAccount('${pid}','${acc.id}')">${acc.name}</button>`;
  }
  html += `</div></div><div class="tb-sep"></div>`;
  // Filtre
  html += `<div class="tb-group"><span class="tb-label">Filter</span><div class="tb-items">`;
  const filters = ['all','Stock','ETF','Crypto','Forex','mirrors'];
  const fLabels = {all:'Všetko',Stock:'Akcie',ETF:'ETF',Crypto:'Krypto',Forex:'Forex',mirrors:'Smart/Copy'};
  for (const f of filters) {
    html += `<button class="port-filter-btn${s.filter===f?' active':''}"
      onclick="portSetFilter('${pid}','${f}')">${fLabels[f]}</button>`;
  }
  html += `</div></div><div class="tb-sep"></div>`;
  // View
  html += `<div class="tb-group"><span class="tb-label">Pohľad</span><div class="tb-items">`;
  html += `<button class="port-view-btn${s.view==='ticker'?' active':''}" onclick="portSetView('${pid}','ticker')">Per ticker</button>`;
  html += `<button class="port-view-btn${s.view==='trade'?' active':''}" onclick="portSetView('${pid}','trade')">Per trade</button>`;
  const selectedSet = s.attentionOnly ? 'attention' : s.tickerSet || '';
  html += `<select class="sel" aria-label="Filtrovať podľa sady" style="max-width:155px" onchange="portSelectTickerSet('${pid}', this.value)">
    ${Object.entries(PORT_TICKER_SETS).map(([key, label]) =>
      `<option value="${key}"${key === selectedSet ? ' selected' : ''}>${label}</option>`).join('')}
  </select>`;
  html += `</div></div>`;
  // Späť tlačidlo pri drilldown
  if (s._symFilter) {
    html += `<div class="tb-sep"></div><button class="port-filter-btn active" onclick="portClearDrillDown('${pid}')" style="border-color:var(--blue);color:var(--blue);align-self:center;">← ${s._symFilter}</button>`;
  }
  html += `<div class="tb-sep"></div><div class="tb-group"><span class="tb-label">Štítky</span><div class="tb-items"><button class="port-cols-btn" onclick="openPortfolioTagsModal()">Spravovať</button></div></div>`;
  html += `<div class="port-actions"><div class="tb-group"><span class="tb-label">Tabuľka</span><div class="tb-items">`;
  html += `<button class="port-cols-btn" onclick="portToggleColDrop('${pid}')">⚙ Stĺpce</button>`;
  html += `<button class="port-cols-btn" onclick="portSaveCols('${pid}')" title="Uložiť konfiguráciu stĺpcov" style="border-color:var(--green);color:var(--green);">💾</button>`;
  html += `<button class="port-export-btn" onclick="exportPortCSV('${pid}')">↓ CSV</button>`;
  html += `<button class="port-export-btn" onclick="loadPortData('${pid}', true)" title="Vynútiť čerstvé dáta z eToro (obíde cache)" style="color:var(--blue);">⟳</button>`;
  if (s.data?.stale) {
    html += `<span style="font-size:10px;color:var(--yellow);white-space:nowrap;" title="eToro proxy nedostupný — zobrazujú sa posledné známe dáta">⚠ zastarané dáta</span>`;
  }
  if (pid === 'main') {
    html += `<button id="port-insights-toggle" class="port-cols-btn" onclick="portToggleInsights()" aria-controls="port-insights-main" aria-expanded="${localStorage.getItem('td_port_insights_collapsed') !== '1'}" title="Zobraziť alebo skryť analýzu portfólia">Analýza</button>`;
  }
  html += `</div></div></div></div>`;

  if (pid !== 'main') html += `<div class="port-main-row"><aside class="port-side-col">`;

  // Summary bar
  const liveSummaryPnl = Number(sum._liveTotalPnl ?? sum.total_pnl ?? 0);
  const liveSummaryEquity = Number(sum._liveEquity ?? sum.equity ?? 0);
  const dailyPnlSum = Number(sum.daily_pnl ?? 0);
  html += `<div class="port-summary">
    <div class="port-sum-item"><div class="port-sum-label">Cash</div><div class="port-sum-val" style="color:var(--green);">$${(sum.cash||0).toFixed(2)}</div></div>
    <div class="port-sum-item"><div class="port-sum-label">Invested</div><div class="port-sum-val">$${(sum.invested||0).toFixed(2)}</div></div>
    <div class="port-sum-item"><div class="port-sum-label">P/L</div><div id="port-sum-${pid}-pnl" class="port-sum-val ${liveSummaryPnl>=0?'port-pos':'port-neg'}">${liveSummaryPnl>=0?'+':''}$${liveSummaryPnl.toFixed(2)}</div></div>
    <div class="port-sum-item"><div class="port-sum-label">Dnes P/L</div><div id="port-sum-${pid}-daily" class="port-sum-val ${dailyPnlSum>=0?'port-pos':'port-neg'}">${dailyPnlSum>=0?'+':''}$${dailyPnlSum.toFixed(2)}</div></div>
    <div class="port-sum-item"><div class="port-sum-label">Equity</div><div id="port-sum-${pid}-equity" class="port-sum-val" style="color:var(--blue);">$${liveSummaryEquity.toFixed(2)}</div>${
      // Serverová (snapshot) hodnota vedľa živej. Živá je extrapolácia z WS
      // tickov, serverová je to, čo naposledy povedalo eToro — keď sa rozídu,
      // vidno to hneď a netreba otvárať /api/diagnostics/summary.
      // Ukazuje sa len pri rozdiele nad $1, aby to bežne nerušilo.
      (() => {
        const snap = Number(sum._snapshotEquity ?? sum.equity ?? 0);
        const diff = liveSummaryEquity - snap;
        if (!snap || Math.abs(diff) < 1) return '';
        const ageMin = _lastResyncAt ? Math.round((Date.now() - _lastResyncAt) / 60000) : null;
        return `<div class="port-sum-sub" title="Živá hodnota je odhad z WebSocket tickov; serverová je posledný stav z eToro. Snapshot sa obnovuje každých 5 minút.">server $${snap.toFixed(2)} · ${diff >= 0 ? '+' : ''}${diff.toFixed(2)}${ageMin != null ? ` · ${ageMin} min` : ''}</div>`;
      })()
    }</div>
    <div class="port-sum-item"><div class="port-sum-label">Pozícií</div><div class="port-sum-val">${sum.positions_count||0}</div></div>
    <div class="port-sum-item"><div class="port-sum-label">Smart/Copy</div><div class="port-sum-val">${sum.mirrors_count||0}</div></div>
    ${(sum.orders_count || (s.data.orders || []).length) ? `<div class="port-sum-item"><div class="port-sum-label">Objednávky</div><div class="port-sum-val" style="color:var(--yellow);">${sum.orders_count || s.data.orders.length}</div></div>` : ''}
  </div>`;

  // Výkonnostný panel (gain)
  if (s.attentionOnly) {
    const shownTickers = new Set(rows.map(row => normalizePortSymbol(row.symbol)).filter(Boolean)).size;
    const stale = !portfolioAttentionLoadedAt || Date.now() - portfolioAttentionLoadedAt >= PORT_ATTENTION_TTL_MS;
    html += `<div class="port-attention-note">
      <b>Pozornosť:</b> zobrazené ${shownTickers} ${shownTickers === 1 ? 'titul' : 'titulov'} s dôvodom na kontrolu.
      <span>${stale ? 'Inbox sa aktualizuje...' : 'Zdroj: Investor Inbox + denný pohyb.'}</span>
    </div>`;
  }
  if (s.tickerSetError || s.tickerSet) {
    const shown = new Set(rows.map(row => normalizePortSymbol(row.symbol))).size;
    const message = s.tickerSetError || (s.tickerSetSymbols ? `Zobrazené tituly: ${shown}.` : 'Načítava sa sada…');
    html += `<div class="port-attention-note">${escHtml(message)}</div>`;
  }
  html += `<div id="port-gain-${pid}" class="port-summary" style="border-top:1px solid var(--border);padding:8px 16px;min-height:44px;"></div>`;
  setTimeout(() => renderGainPanel(`port-gain-${pid}`, s.account), 0);
  if (pid === 'main') {
    html += `<div class="port-main-row port-workspace${localStorage.getItem('td_port_insights_collapsed') === '1' ? ' insights-collapsed' : ''}"><aside id="port-insights-main" class="port-side-col"><div class="port-insights-heading">Analýza portfólia</div>`;
    html += `<div id="portfolio-dca">
    ${dcaCardHead()}
    <div style="color:var(--muted);font-size:11px;padding:8px 0;">Načítavam…</div>
  </div>`;
    html += `<div id="portfolio-build">${buildCardHead(_buildCache.data)}</div>`;
    html += `<div id="portfolio-sectors">${sectorCardHead(_sectorsCache.data)}</div>`;
    if (typeof isAdvancedUiMode !== 'function' || isAdvancedUiMode()) {
      html += `<div id="portfolio-corr" class="advanced-only">${corrCardHead(_corrCache.data)}</div>`;
    }
    setTimeout(() => loadDcaCandidates(), 0);
    setTimeout(() => { if (!isPortfolioBuildCollapsed()) loadBuildCard(); else renderBuildCard(_buildCache.data); }, 0);
    setTimeout(() => { if (!isPortfolioSectorsCollapsed()) loadSectorCard(); }, 0);
    if (typeof isAdvancedUiMode !== 'function' || isAdvancedUiMode()) {
      setTimeout(() => { if (!isPortfolioCorrCollapsed()) loadCorrelationCard(); }, 0);
    }
  }

  html += `</aside><div id="port-side-resizer-${pid}" class="port-side-resizer"></div><div class="port-content-col">`;

  // Tabuľka pozícií
  if (s.filter !== 'mirrors') {
    const tableWidth = cols.reduce((sum, col) => sum + portColWidth(s, col.key), 0);
    html += `<div class="port-table-wrap port-main-table-wrap"><table class="port-table" style="table-layout:fixed;width:${tableWidth}px;min-width:${tableWidth}px;max-width:${tableWidth}px;"><colgroup>`;
    for (const col of cols) html += `<col data-col="${col.key}"${portColStyle(s, col.key)}>`;
    html += `</colgroup><thead><tr>`;
    for (const col of cols) {
      const sortCls = s.sortCol === col.key ? (s.sortDir === -1 ? ' sort-desc' : ' sort-asc') : '';
      const sortMark = s.sortCol === col.key ? (s.sortDir === 1 ? ' ▲' : ' ▼') : '';
      html += `<th class="${sortCls}" data-col="${col.key}" draggable="true"${portColStyle(s, col.key)}
        ${col.key === 'spark30' ? '' : `onclick="portSort('${pid}','${col.key}')"`}
        ondragstart="portDragStart(event,'${pid}','${col.key}')"
        ondragover="portDragOver(event,'${pid}','${col.key}')"
        ondrop="portDrop(event,'${pid}','${col.key}')"
        ondragleave="portDragLeave(event)"
        ><span class="port-th-label">${col.label}${sortMark}</span><span class="port-col-resizer" style="float:right;width:8px;height:18px;cursor:col-resize;opacity:.55;" onclick="event.stopPropagation()" onmousedown="portResizeStart(event,'${pid}','${col.key}')">⋮</span></th>`;
    }
    html += `</tr></thead><tbody>`;
    for (const row of rows) {
      const sym = row.symbol || '';
      const isTickerView = s.view === 'ticker';
      const rowKey = row.positionId || sym;
      html += `<tr data-port-row="${pid}-${rowKey}" onclick="${isTickerView ? `portDrillDown('${pid}','${sym}')` : `portRowClick('${pid}','${sym}')`}"
        oncontextmenu="onPortRowContextMenu(event,'${pid}','${sym}',${isTickerView})" style="cursor:pointer;">`;
      for (const col of cols) {
        if (col.key === 'symbol') {
          const count = row._count > 1 ? ` <span style="color:var(--muted);font-size:9px;">(${row._count})</span>` : '';
          html += `<td ${portTickerTagAttrs(sym)}><div class="port-sym-cell" style="flex-direction:row;align-items:center;gap:6px;cursor:pointer;" title="${portTickerTagTitle(sym)}" onclick="event.stopPropagation();openChartDock('${sym}')">
            ${getLogoWrapper(sym, 26, (row.pnl||0)>=0?'var(--green)':'var(--red)')}
            <div style="display:flex;flex-direction:column;gap:1px;flex:1;">
              <span class="port-sym"><a class="ticker-link" ${tickerLinkAttrs(sym, 'charts', 'dock')}>${escHtml(sym)}</a>${count}${gfLinkHtml(sym)}</span>
              <span class="port-name">${row.name||''}</span>
              ${renderPortfolioAttentionBadges(row._attentionReasons)}
            </div>
          </div></td>`;
        } else if (col.key === 'spark30') {
          const ticker = normalizeTickerDestination(sym);
          html += `<td data-port-spark="${escHtml(ticker)}">${ticker ? portSparkHtml(ticker) : '—'}</td>`;
        } else if (col.key === 'trade') {
          html += `<td class="port-trade-cell" onclick="event.stopPropagation();" style="text-align:center;">${etoroTradeBtnHtml(sym)}</td>`;
        } else if (col.key === 'openDateTime') {
          const passedTest = s.view === 'ticker' ? tickerPassedYearTest(row) : tradePassedYearTest(row);
          const starTitle = s.view === 'ticker'
            ? 'Časový test splnený — VŠETKY tranže tohto titulu držané dlhšie než rok (oslobodenie od dane z príjmu pri predaji)'
            : 'Časový test splnený — akcia/ETF držaná dlhšie než rok (oslobodenie od dane z príjmu pri predaji)';
          const star = passedTest
            ? ` <span class="port-year-test" title="${starTitle}">★</span>`
            : '';
          html += `<td>${fmtPortVal(row.openDateTime, 'date')}${star}</td>`;
        } else if (col.key === 'analystTarget') {
          const isStock = isPortfolioStock(row);
          const info = isStock ? row.analystInfo : null;
          const pending = isStock && !Object.prototype.hasOwnProperty.call(row, 'analystInfo');
          html += `<td class="r" data-port-analyst="${pid}-${sym}">${pending
            ? '<span class="port-analyst-loading">…</span>'
            : fmtPortVal(info, 'analystTarget')}</td>`;
        } else {
          const liveCols = ['currentRate','dailyPnl','weeklyPct','pnl','pnlPct'];
          const liveRowKey = s.view === 'ticker' ? `${pid}-${sym}` : `${pid}-${row.positionId || sym}`;
          const liveAttr = liveCols.includes(col.key) ? `data-port-cell="${liveRowKey}-${col.key}"` : '';
          // Live hodnoty v OBOCH pohľadoch — currentRate/dailyPnl sa mutujú
          // live priamo na pozíciách, takže snapshot pnl vedľa live ceny by
          // bol vnútorne nekonzistentný riadok (a pri prepnutí view by čísla skákali).
          const livePnlVal = row._livePnl ?? row.pnl;
          const val = col.key === 'pnl'
            ? livePnlVal
            : col.key === 'pnlPct'
              ? (row._livePnlPct ?? (row.amount ? Number(livePnlVal ?? 0) / row.amount * 100 : row.pnlPct))
              : col.key === 'dailyPnl'
                ? (row._liveDailyPnl ?? row.dailyPnl)
                : col.key === 'weeklyPct'
                  ? portWeeklyPct(row)
                  : row[col.key];
          html += `<td ${liveAttr} class="${['amount','units','openRate','currentRate','dailyPnl','weeklyPct','pnl','pnlPct','fees'].includes(col.key)?'r':''}">${fmtPortVal(val, col.fmt)}</td>`;
        }
      }
      html += `</tr>`;
    }
    if (!rows.length) {
      html += `<tr><td colspan="${cols.length}" style="padding:20px;text-align:center;color:var(--muted);">Žiadne pozície</td></tr>`;
    }
    // Súhrnný riadok — z LIVE hodnôt (rovnaký zdroj ako bunky riadkov),
    // inak SPOLU po WS tickoch protirečí riadkom nad sebou
    if (rows.length) {
      const totalInvested = rows.reduce((s, r) => s + (r.amount || 0), 0);
      const totalPnl      = rows.reduce((s, r) => s + Number(r._livePnl ?? r.pnl ?? 0), 0);
      const totalPnlPct   = totalInvested ? totalPnl / totalInvested * 100 : 0;
      const totalFees     = rows.reduce((s, r) => s + (r.fees   || 0), 0);
      const pnlCls = totalPnl >= 0 ? 'port-pos' : 'port-neg';
      const pnlSign = totalPnl >= 0 ? '+' : '';
      html += `<tr style="border-top:2px solid var(--border2);background:rgba(255,255,255,0.04);">`;
      for (const col of cols) {
        if (col.key === 'symbol') {
          html += `<td style="font-family:var(--font-ui);font-size:10px;font-weight:700;color:var(--muted2);letter-spacing:.5px;padding:7px 8px;">SPOLU (${rows.length})</td>`;
        } else if (col.key === 'trade') {
          html += `<td></td>`;
        } else if (col.key === 'amount') {
          html += `<td class="r" style="font-weight:700;">$${totalInvested.toFixed(2)}</td>`;
        } else if (col.key === 'pnl') {
          html += `<td class="r" data-port-total="${pid}-pnl"><span class="${pnlCls}" style="font-weight:700;">${pnlSign}$${totalPnl.toFixed(2)}</span></td>`;
        } else if (col.key === 'pnlPct') {
          html += `<td class="r" data-port-total="${pid}-pnlPct"><span class="${pnlCls}" style="font-weight:700;">${pnlSign}${totalPnlPct.toFixed(2)}%</span></td>`;
        } else if (col.key === 'fees') {
          html += `<td class="r" style="color:var(--muted);">$${totalFees.toFixed(2)}</td>`;
        } else {
          html += `<td></td>`;
        }
      }
      html += `</tr>`;
    }
    html += `</tbody></table></div>`;
  }

  // Čakajúce objednávky (limitky + market orders čakajúce na exekúciu)
  const orders = s.data.orders || [];
  if (!s.attentionOnly && !s.tickerSet && orders.length) {
    const open = s.ordersOpen === true;   // default zbalené — počet je v hlavičke
    html += `<div class="port-mirrors-hdr" onclick="portToggleOrders('${pid}')">
      ${open ? '▾' : '▸'} Čakajúce objednávky (${orders.length})
    </div>`;
    if (open) {
      html += `<div class="port-table-wrap" style="max-height:240px;"><table class="port-table"><thead><tr>
        <th>Ticker</th><th>Typ</th><th>Smer</th><th class="r">Cieľová cena</th>
        <th class="r">Aktuálna</th><th class="r">Vzdialenosť</th><th class="r">Suma</th>
        <th class="r">SL / TP</th><th>Vytvorená</th>
      </tr></thead><tbody>`;
      for (const o of orders) {
        const iid = Number(o.instrumentId);
        // aktuálna cena: WS live → currentRate držanej pozície rovnakého tickera
        let cur = null;
        cur = livePriceForInstrument(iid);
        if (cur == null && Number(o.currentRate) > 0) cur = Number(o.currentRate);
        if (cur == null) {
          const held = (s.data.positions || []).find(p => p.symbol === o.symbol && Number(p.currentRate) > 0);
          if (held) cur = Number(held.currentRate);
        }
        const rate = Number(o.rate);
        const dist = (cur && Number.isFinite(rate) && rate > 0)
          ? (rate - cur) / cur * 100
          : null;
        const slTp = [o.stopLoss ? `SL ${o.stopLoss}${o.isTsl ? ' (TSL)' : ''}` : null,
                      o.takeProfit ? `TP ${o.takeProfit}` : null].filter(Boolean).join(' · ') || '—';
        html += `<tr class="port-order-row" onclick="portRowClick('${pid}','${o.symbol}')"
          oncontextmenu="onPortRowContextMenu(event,'${pid}','${o.symbol}',false)" style="cursor:pointer;">
          <td ${portTickerTagAttrs(o.symbol)}><div class="port-sym-cell" style="flex-direction:row;align-items:center;gap:6px;" title="${portTickerTagTitle(o.symbol)}" onclick="event.stopPropagation();openChartDock('${o.symbol}')">
            ${getLogoWrapper(o.symbol, 22)}
            <div style="display:flex;flex-direction:column;gap:1px;">
              <a class="port-sym ticker-link" ${tickerLinkAttrs(o.symbol, 'charts', 'dock')}>${escHtml(o.symbol)}</a>
              <span class="port-name">${o.name || ''}</span>
            </div>
          </div></td>
          <td><span class="port-type-badge">${o.kind === 'limit' ? 'Limit' : 'Market'}</span></td>
          <td>${fmtPortVal(o.isBuy, 'dir')}</td>
          <td class="r" style="font-weight:600;">${Number.isFinite(rate) && rate > 0 ? rate.toFixed(4) : '—'}</td>
          <td class="r" data-port-order-current="${pid}-${o.symbol}-${o.orderId}">${cur != null ? cur.toFixed(4) : '—'}</td>
          <td class="r" data-port-order-distance="${pid}-${o.symbol}-${o.orderId}">${dist != null
            ? `<span class="${Math.abs(dist) <= 1 ? 'port-pos' : ''}" style="${Math.abs(dist) <= 1 ? 'font-weight:700;' : 'color:var(--muted);'}" title="O koľko % sa musí cena pohnúť, aby sa objednávka vyplnila">${dist >= 0 ? '+' : ''}${dist.toFixed(2)}%</span>`
            : '—'}</td>
          <td class="r">$${Number(o.amount || 0).toFixed(2)}${o.leverage > 1 ? ` <span style="color:var(--muted);font-size:9px;">x${o.leverage}</span>` : ''}</td>
          <td class="r" style="font-size:10px;color:var(--muted);">${slTp}</td>
          <td style="font-size:10px;color:var(--muted);">${fmtPortVal(o.openDateTime, 'date')}</td>
        </tr>`;
      }
      html += `</tbody></table></div>`;
    }
  }

  // Mirrors sekcia
  if (showMirrors) {
    html += `<div class="port-mirrors-hdr" onclick="portToggleMirrors('${pid}')">
      ${s.mirrorOpen ? '▾' : '▸'} Smart portfóliá / Copy trade (${mirrors.length})
    </div>`;
    if (s.mirrorOpen) {
      html += `<div class="port-table-wrap" style="max-height:200px;"><table class="port-table"><thead><tr>
        <th>Názov</th><th class="r">Investované</th><th class="r">P/L ($)</th>
        <th class="r">P/L (%)</th><th class="r">Closed P/L</th><th class="r">Pozícií</th>
      </tr></thead><tbody>`;
      for (const m of mirrors) {
        html += `<tr class="port-mirror-row">
          <td><span class="port-sym">${m.name}</span></td>
          <td class="r">$${m.amount.toFixed(2)}</td>
          <td class="r">${fmtPortVal(m.pnl,'pnl')}</td>
          <td class="r">${fmtPortVal(m.pnlPct,'pct')}</td>
          <td class="r">${fmtPortVal(m.closedPnl,'pnl')}</td>
          <td class="r">${m.posCount}</td>
        </tr>`;
      }
      html += `</tbody></table></div>`;
    }
  }

  html += `</div></div>`;
  html += `</div>`;
  cont.innerHTML = html;
  if (s.colVisible.analystTarget) ensurePortfolioAnalystTargets(pid);
  if (s.colVisible.spark30) loadPortSparklines(rows);
  resolveGfLinks();
  if (typeof window.initPortSideResize === 'function') window.initPortSideResize(pid);
  if (pid === 'main' && typeof syncChartDockPosition === 'function') {
    syncChartDockPosition();
  }
}

// Portfolio akcie
function portSetAccount(pid, acc) {
  const s = getPortState(pid); s.account = acc; s.data = null;
  scheduleWsReconciliation();
  if (pid === 'main') {
    _dcaCache = { account: null, data: null };
  }
  // Aplikuj tint na portfolio tab podľa zvoleného účtu
  const portEl = document.getElementById('main-portfolio');
  if (portEl) {
    portEl.classList.remove('port-acct1', 'port-acct2');
    portEl.classList.add(acc === '2' ? 'port-acct2' : 'port-acct1');
  }
  savePortState(pid);
  if (s.tickerSet?.startsWith('portfolio-')) portSelectTickerSet(pid, s.tickerSet);
  loadPortData(pid);
}
function portSetFilter(pid, f) {
  const s = getPortState(pid); s.filter = f;
  savePortState(pid); renderPortPanel(pid);
}
function portSetView(pid, v) {
  const s = getPortState(pid); s.view = v;
  savePortState(pid); renderPortPanel(pid);
}
const PORT_TICKER_SETS = {
  '': 'Všetky tituly',
  'portfolio-down': 'Top pohyby · pokles',
  'portfolio-up': 'Top pohyby · rast',
  'earnings-week': 'Výsledky tento týždeň',
  'earnings-recent': 'Výsledky zverejnené za posledných 14 dní',
  'attention': 'Pozornosť',
  'clipboard': 'Zo schránky',
};

async function portSelectTickerSet(pid, choice) {
  const s = getPortState(pid);
  s.tickerSetRequest?.abort();
  const request = new AbortController();
  s.tickerSetRequest = request;
  s.attentionOnly = choice === 'attention';
  s.tickerSet = s.attentionOnly ? '' : choice;
  s.tickerSetSymbols = null;
  s.tickerSetError = '';
  savePortState(pid);
  renderPortPanel(pid);
  if (!s.tickerSet) {
    s.tickerSetRequest = null;
    return;
  }
  try {
    const cols = parseInt(document.getElementById('col-sel')?.value) || 2;
    const items = await fetchTickerSet(choice, s.account, {limit: Math.max(2, cols * 2), signal: request.signal});
    if (s.tickerSetRequest !== request) return;
    if (choice === 'clipboard' && !items.length) {
      s.tickerSet = '';
      s.tickerSetError = 'V schránke sa nenašli žiadne tickery.';
    } else {
      s.tickerSetSymbols = new Set(items.map(item => normalizePortSymbol(item.symbol)));
    }
  } catch (error) {
    if (s.tickerSetRequest !== request) return;
    s.tickerSet = '';
    s.tickerSetError = `Sadu sa nepodarilo načítať. ${error.message}`;
  } finally {
    if (s.tickerSetRequest === request) s.tickerSetRequest = null;
  }
  renderPortPanel(pid);
}

function portSort(pid, col) {
  const s = getPortState(pid);
  if (s.sortCol === col) s.sortDir *= -1;
  // Prvý klik: text (ticker) A-Z, čísla (P/L, váha, ...) najväčšie prvé —
  // opačné poradie by pri tickeri pôsobilo ako "prehodené" triedenie.
  else { s.sortCol = col; s.sortDir = col === 'symbol' ? 1 : -1; }
  savePortState(pid); renderPortPanel(pid);
}
function portToggleMirrors(pid) {
  const s = getPortState(pid); s.mirrorOpen = !s.mirrorOpen;
  renderPortPanel(pid);
}
function portToggleOrders(pid) {
  const s = getPortState(pid); s.ordersOpen = s.ordersOpen !== true;
  renderPortPanel(pid);
}
async function portSaveCols(pid) {
  const s = getPortState(pid); if (!s) return;
  savePortColConfig(s);
  // Vizuálna spätná väzba
  const btn = document.querySelector(`#port-inner-${pid} .port-actions button[onclick*="portSaveCols"]`);
  if (btn) { btn.textContent = '✓'; setTimeout(() => btn.textContent = '💾', 1500); }
}

function portClearDrillDown(pid) {
  const s = getPortState(pid);
  s._symFilter = null;
  s.view = 'ticker';
  savePortState(pid);
  renderPortPanel(pid);
}

// Duplikuje presne to, čo je na riadku Portfólia už klikateľné — dock ikonka,
// "G" odkaz na Google Finance, Trade odkaz na eToro a samotný klik na riadok.
// `isTickerView` rozlišuje, čo robí klik na riadok (drill-down na tranže
// vs. otvorenie v Grafoch) — objednávky posielajú `false`, majú len jedno.
function onPortRowContextMenu(event, pid, sym, isTickerView) {
  if (!sym) return;
  event.preventDefault();
  const t = gfNormSym(sym);
  const gfExch = _gfExchange[t];
  const gfHref = gfExch ? googleFinanceQuoteUrl(t, gfExch) : googleFinanceSearchUrl(t);
  const items = [
    { label: 'Zobraziť v bočnom paneli', action: () => openChartDock(sym) },
    isTickerView
      ? { label: 'Zobraziť tranže', action: () => portDrillDown(pid, sym) }
      : { label: 'Otvoriť v Grafoch', action: () => portRowClick(pid, sym) },
    // The chart basket existed on Home and Scanner since 2026-08-06 but was
    // never offered here, although Portfolio is where most tickers are picked.
    { label: 'Košík grafov', checked: isInChartBasket(sym), action: () => toggleChartBasket(sym) },
    { sep: true },
    { label: 'Google Finance ↗', action: () => window.open(gfHref, '_blank', 'noopener') },
    { label: 'Trade na eToro ↗', action: () => window.open(etoroTradeUrl(sym), '_blank', 'noopener') },
  ];
  const assigned = portfolioTickerTags.assignments[normalizePortSymbol(sym)];
  items.push({sep:true});
  for (const tag of portfolioTickerTags.tags) {
    items.push({label:tag.label, checked:assigned === tag.id,
      action:() => assignPortfolioTickerTag(sym, tag.id)});
  }
  items.push({label:'Bez štítku', checked:!assigned,
    action:() => assignPortfolioTickerTag(sym, null)});
  items.push({label:'Spravovať štítky…', action:openPortfolioTagsModal});
  showContextMenu(event.clientX, event.clientY, items);
}

function portDrillDown(pid, sym) {
  // Prepni na per-trade view a filtruj podľa symbolu
  const s = getPortState(pid);
  s.view = 'trade';
  s._symFilter = sym;  // dočasný filter na symbol
  savePortState(pid);
  renderPortPanel(pid);
}

function portRowClick(pid, sym) {
  if (!sym) return;
  // Prepni na grafy tab a otvor ticker
  switchMainTab('charts');
  const chartPanel = [...document.querySelectorAll('.panel')].find(p => p.id !== dockPanelId && p.id !== verdictPanelId && p.querySelector('.p-sym'));
  if (chartPanel) {
    chartPanel.querySelector('.p-sym').value = sym;
    loadChart(chartPanel.id);
    setActivePanel(chartPanel.id);
  } else {
    // Vytvor nový panel
    const cfg = {symbol: sym, period:'auto', interval:'1d', indicators:{ema:false,ichimoku:false,rsi:false,adx:false,wizard:false,ha:false,macd:false,news:false}};
    const newId = createPanel(cfg);
    setActivePanel(newId);
    loadChart(newId);
  }
}

// Drag & drop pre stĺpce
let portDragKey = null;
function portDragStart(e, pid, key) {
  portDragKey = key;
  e.target.classList.add('dragging');
}
function portDragOver(e, pid, key) {
  e.preventDefault();
  document.querySelectorAll('.port-table th').forEach(th => th.classList.remove('drag-over'));
  e.target.classList.add('drag-over');
}
function portDragLeave(e) { e.target.classList.remove('drag-over'); }
function portDrop(e, pid, targetKey) {
  e.preventDefault();
  const s = getPortState(pid);
  const from = s.colOrder.indexOf(portDragKey);
  const to   = s.colOrder.indexOf(targetKey);
  if (from >= 0 && to >= 0 && from !== to) {
    s.colOrder.splice(from, 1);
    s.colOrder.splice(to, 0, portDragKey);
    savePortState(pid);
    renderPortPanel(pid);
  }
  portDragKey = null;
}

let portResizeState = null;
function portResizeStart(e, pid, key) {
  e.preventDefault();
  e.stopPropagation();
  const th = e.target.closest('th');
  if (!th) return;
  portResizeState = { pid, key, startX: e.clientX, startW: th.getBoundingClientRect().width };
  document.body.style.cursor = 'col-resize';
  document.body.style.userSelect = 'none';
  document.addEventListener('mousemove', portResizeMove);
  document.addEventListener('mouseup', portResizeEnd);
}
function portResizeMove(e) {
  if (!portResizeState) return;
  const s = getPortState(portResizeState.pid);
  const w = Math.max(50, Math.min(520, Math.round(portResizeState.startW + e.clientX - portResizeState.startX)));
  s.colWidths[portResizeState.key] = w;
  const root = document.getElementById('port-inner-' + portResizeState.pid);
  root?.querySelectorAll(`[data-col="${portResizeState.key}"]`).forEach(el => {
    el.style.width = w + 'px';
    el.style.minWidth = w + 'px';
    el.style.maxWidth = w + 'px';
  });
  const table = root?.querySelector('.port-table');
  if (table) {
    const total = getVisibleCols(s).reduce((sum, col) => sum + portColWidth(s, col.key), 0);
    table.style.width = total + 'px';
    table.style.minWidth = total + 'px';
    table.style.maxWidth = total + 'px';
  }
}
function portResizeEnd() {
  if (portResizeState) savePortState(portResizeState.pid);
  portResizeState = null;
  document.body.style.cursor = '';
  document.body.style.userSelect = '';
  document.removeEventListener('mousemove', portResizeMove);
  document.removeEventListener('mouseup', portResizeEnd);
}

// Konfigurácia stĺpcov
function portCloseColDrop(pid) {
  const drop = document.getElementById('port-cols-drop-' + pid);
  if (drop) drop.remove();
  const s = getPortState(pid);
  s.showColDrop = false;
}

function portToggleColDrop(pid) {
  const s = getPortState(pid);
  const existing = document.getElementById('port-cols-drop-' + pid);
  if (existing) {
    portCloseColDrop(pid);
    return;
  }
  const btn = document.querySelector(`#port-inner-${pid} .port-cols-btn`);
  if (!btn) return;
  document.querySelectorAll('.port-cols-dropdown').forEach(d => d.remove());
  Object.values(portState).forEach(st => { st.showColDrop = false; });

  s.showColDrop = true;
  const rect = btn.getBoundingClientRect();
  const drop = document.createElement('div');
  drop.className = 'port-cols-dropdown';
  drop.id = 'port-cols-drop-' + pid;
  drop.style.cssText = `display:flex;flex-direction:column;gap:6px;top:${rect.bottom+4}px;right:${Math.max(8, window.innerWidth-rect.right)}px;min-width:230px;max-width:min(320px,calc(100vw - 16px));max-height:min(520px,calc(100vh - ${Math.ceil(rect.bottom + 16)}px));overflow:auto;padding:10px;`;
  drop.innerHTML = `<div style="font-family:var(--font-ui);font-size:10px;color:var(--muted);margin-bottom:6px;font-weight:700;">VIDITEĽNÉ STĹPCE</div>` +
    s.colOrder.map(k => {
      const col = PORT_COLS.find(c => c.key === k); if (!col) return '';
      return `<label class="port-col-item" style="display:flex;align-items:center;gap:7px;white-space:nowrap;">
        <span class="port-col-drag-handle">⠿</span>
        <input type="checkbox" ${s.colVisible[k]?'checked':''} onchange="portToggleCol('${pid}','${k}',this.checked)">
        <span style="flex:1;">${col.label}</span>
        <span style="font-family:var(--font-mono);font-size:9px;color:var(--muted2);">${portColWidth(s, k)} px</span>
      </label>`;
    }).join('');
  document.body.appendChild(drop);

  setTimeout(() => {
    document.addEventListener('mousedown', function closeDrop(e) {
      if (!drop.contains(e.target) && e.target !== btn) {
        portCloseColDrop(pid);
        document.removeEventListener('mousedown', closeDrop);
      }
    });
  }, 50);
}
function portToggleCol(pid, key, visible) {
  const s = getPortState(pid);
  s.colVisible[key] = visible;
  savePortState(pid);
  renderPortPanel(pid);
}

// ── ETORO ────────────────────────────────────────────────────────────────────
let etoroPositions = [];
let etoroLoaded    = false;
let etoroSortMode  = 'pnl'; // 'pnl' | 'az' | 'za'
let etoroAccounts  = [];
let activeAccount  = '1';
let etoroSummary   = {};   // { accountId: { total_pnl, total_value, ... } }

async function loadEtoroAccounts() {
  try {
    const r = await fetch(`${API}/api/etoro/accounts`);
    if (r.ok) { etoroAccounts = await r.json(); renderAccountTabs(); updateHeaderEquities(); }
  } catch(e) {}
}

function renderAccountTabs() {
  const existing = document.getElementById('etoro-account-tabs');
  if (existing) existing.remove();
  if (etoroAccounts.length <= 1) return;
  const tabs = document.createElement('div');
  tabs.id = 'etoro-account-tabs';
  tabs.style.cssText = 'display:flex;border-bottom:1px solid var(--border);flex-shrink:0;';
  tabs.innerHTML = etoroAccounts.map(acc => {
    const s = etoroSummary[acc.id];
    const pnl = s?.total_pnl;
    const equity = s?.equity;
    const equityStr = equity != null ? `<div style="font-size:9px;color:var(--muted2);font-weight:400;">${equity.toFixed(0)}$ equity</div>` : '';
    const pnlStr = pnl != null ? `<div style="font-size:9px;font-weight:600;color:${pnl>=0?'var(--green)':'var(--red)'};">${pnl>=0?'+':''}${pnl.toFixed(0)}$ P&L</div>` : '';
    return `<div onclick="switchAccount('${acc.id}')" id="etoro-tab-${acc.id}"
      style="flex:1;padding:4px 2px;text-align:center;font-size:11px;font-weight:700;
      letter-spacing:.5px;cursor:pointer;
      border-bottom:2px solid ${acc.id===activeAccount?'var(--blue)':'transparent'};
      color:${acc.id===activeAccount?'var(--blue)':'var(--muted)'};">${acc.name}${equityStr}${pnlStr}</div>`;
  }).join('');
  const sbEtoro = document.getElementById('sb-etoro');
  if (sbEtoro) sbEtoro.insertBefore(tabs, sbEtoro.firstChild);
}

function applyAccountTint(accountId) {
  document.body.classList.remove('acct1-active', 'acct2-active');
  document.body.classList.add(accountId === '2' ? 'acct2-active' : 'acct1-active');
}

function switchAccount(id) {
  activeAccount = id;
  ratesData = null;
  historyData = null;
  _dcaCache = { account: null, data: null };
  applyAccountTint(id);
  renderAccountTabs();
  // Ak máme cache pre tento účet, zobraz okamžite
  // Backend cache (TTL 120s) zaručí rýchlosť
  etoroLoaded = false;
  loadEtoroPositions();
}

// ── REMOVE / ADD ──────────────────────────────────────────────────────────────
function addPortfolioPanel() {
  // Skontroluj či portfolio panel už existuje
  const existing = document.getElementById('port-panel-1') || document.getElementById('port-panel-2');
  if (existing) { setActivePanel(existing.id); return; }

  const pid = 'port-panel-' + Date.now();
  const div = document.createElement('div');
  div.className = 'panel';
  div.id = pid;
  div.style.cssText = 'display:flex;flex-direction:column;min-height:400px;';
  div.innerHTML = `
    <div style="display:flex;align-items:center;gap:8px;padding:6px 10px;background:var(--bg);border-bottom:1px solid var(--border);flex-shrink:0;">
      <span style="font-family:var(--font-ui);font-size:12px;font-weight:700;letter-spacing:.5px;color:var(--blue);">📊 PORTFÓLIO</span>
      <span style="flex:1;"></span>
      <button onclick="removePortPanel('${pid}')" style="background:transparent;border:none;color:var(--muted);cursor:pointer;font-size:14px;padding:0 4px;">✕</button>
    </div>
    <div id="port-inner-${pid}" style="flex:1;overflow:hidden;display:flex;flex-direction:column;"></div>
  `;
  document.getElementById('grid').appendChild(div);
  loadPortStateFromStorage(pid);
  renderPortPanel(pid);
  setActivePanel(pid);
  saveLayout();
}

let _holdings = null;          // {TICKER: {pnl, pnl_pct, amount}}
let _pendingOrderSymbols = new Set();

async function loadHoldings() {
  try {
    const r = await fetch('/api/portfolio/holdings');
    if (!r.ok) return;
    const data = await r.json();
    _holdings = data.holdings || {};
    _pendingOrderSymbols = new Set((data.order_symbols || []).map(sym => String(sym).toUpperCase()));
    applyAllChartPortfolioFlags();
    if (typeof renderSidebar === 'function') renderSidebar();
  } catch (e) { /* non-critical */ }
}
