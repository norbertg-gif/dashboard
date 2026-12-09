// ── GRAFY (PANELY) ───────────────────────────────────────────────────────────
// Chart panely Grafy tabu: factory (LWC v5), lifecycle (create/remove/loadChart),
// indikátory + wizard, eToro/pattern markery s hover tooltipmi (hoveredInfo
// .objectId), portfolio-held border podľa P/L, presety+layout, Top pohyby,
// clipboard import, panel ticker search. Súčasť splitu dashboard.js.

const PERIODS = ['auto'];
const ALL_INTERVALS = ['1m','5m','15m','30m','1h','4h','12h','1d','1wk','1mo'];
const CHART_INITIAL_BARS = 300;
const CHART_HISTORY_PAGE = 300;
const DEFAULTS = [
  {symbol:'AAPL',period:'auto',interval:'1d',indicators:{ema:false,ichimoku:false,rsi:false,adx:false,wizard:false,ha:false,macd:false,events:false}},
  {symbol:'MSFT',period:'auto',interval:'1d',indicators:{ema:false,ichimoku:false,rsi:false,adx:false,wizard:false,ha:false,macd:false,events:false}},
  {symbol:'NVDA',period:'auto',interval:'1d',indicators:{ema:false,ichimoku:false,rsi:false,adx:false,wizard:false,ha:false,macd:false,events:false}},
  {symbol:'TSLA',period:'auto',interval:'1d',indicators:{ema:false,ichimoku:false,rsi:false,adx:false,wizard:false,ha:false,macd:false,events:false}},
];

const TAGS = [
  { label:'—',              color:'var(--muted)' },
  { label:'Sledujem',       color:'#4a9eff' },
  { label:'Čakám na vstup', color:'var(--yellow)' },
  { label:'Chcem kúpiť',    color:'var(--green)' },
  { label:'Pozor/vyhni sa', color:'var(--red)' },
];

// tag storage: { SYMBOL: 0-4 }
function loadTags()  { try { return JSON.parse(localStorage.getItem('td_tags') || '{}'); } catch(e) { return {}; } }
function saveTags(t) { localStorage.setItem('td_tags', JSON.stringify(t)); }
let tagMap = loadTags();

function getTag(sym)  { return tagMap[sym] || 0; }
function cycleTag(sym) {
  tagMap[sym] = (getTag(sym) + 1) % TAGS.length;
  saveTags(tagMap);
  renderSidebar();
  // Aktualizuj panel border ak existuje
  document.querySelectorAll('.panel').forEach(p => {
    if (p.querySelector('.p-sym')?.value?.trim()?.toUpperCase() === sym) {
      applyTagToPanel(p.id, tagMap[sym]);
    }
  });
}

function applyTagToPanel(id, tag) {
  const panel = document.getElementById(id); if (!panel) return;
  panel.classList.remove('tag-panel-1','tag-panel-2','tag-panel-3','tag-panel-4');
  if (tag > 0) panel.classList.add(`tag-panel-${tag}`);
}

const registry = {};
let panelSeq = 0, autoTimer = null;
let activePanelId = null;

// ── ACTIVE PANEL ──────────────────────────────────────────────────────────────
function setActivePanel(id) {
  // Odznač predchádzajúci
  if (activePanelId && activePanelId !== id) {
    document.getElementById(activePanelId)?.classList.remove('focused');
  }
  activePanelId = id;
  // Ak je to portfolio panel, nezobrazuj chart hint
  const isPortPanel = id?.startsWith('port-panel-');
  if (id) {
    document.getElementById(id)?.classList.add('focused');
    const sym = getActivePanelSymbol();
    document.getElementById('active-hint').className = '';
    document.getElementById('hint-text').textContent = `aktívny panel: ${sym} — klik na ticker zmení tento graf`;
  } else {
    document.getElementById('active-hint').className = 'none';
    document.getElementById('hint-text').textContent = 'žiadny aktívny panel — klik na panel ho aktivuje';
  }
  renderSidebar();
}

function onGridClick(e) {
  // Klik priamo na grid (nie na panel) → deaktivuj
  if (e.target.id === 'grid') setActivePanel(null);
}

function getActivePanelSymbol() {
  if (!activePanelId) return null;
  return document.getElementById(activePanelId)?.querySelector('.p-sym')?.value?.trim()?.toUpperCase() || null;
}

function currentContextTicker() {
  if (activeMainTab === 'predictive') {
    const pred = document.getElementById('tickerInput')?.value?.trim()?.toUpperCase();
    if (pred) return pred;
  }
  if (activeMainTab === 'verdict') {
    const verdict = document.getElementById('verdictTickerInput')?.value?.trim()?.toUpperCase();
    if (verdict) return verdict;
  }
  const active = getActivePanelSymbol();
  if (active) return active;
  const pred = document.getElementById('tickerInput')?.value?.trim()?.toUpperCase();
  if (pred) return pred;
  const verdict = document.getElementById('verdictTickerInput')?.value?.trim()?.toUpperCase();
  if (verdict) return verdict;
  return verdictLastTicker || localStorage.getItem(VERDICT_TICKER_KEY) || '';
}

function onSbTickerClick(symbol) {
  if (activeMainTab === 'predictive') {
    const input = document.getElementById('tickerInput');
    if (input) input.value = symbol;
    if (typeof rememberPredictiveTicker === 'function') rememberPredictiveTicker(symbol);
    if (typeof pc_closeDropdown === 'function') pc_closeDropdown();
    if (typeof loadData === 'function') loadData();
    return;
  }

  // Nájdi aktívny CHART panel (nie portfolio)
  let chartPanelId = activePanelId;
  if (chartPanelId?.startsWith('port-panel-')) {
    chartPanelId = [...document.querySelectorAll('.panel')].find(p => !p.id.startsWith('port-panel-') && p.id !== dockPanelId && p.id !== verdictPanelId && p.querySelector('.p-sym'))?.id || null;
  }
  if (chartPanelId && document.getElementById(chartPanelId)) {
    const panel = document.getElementById(chartPanelId);
    panel.querySelector('.p-sym').value = symbol;
    loadChart(chartPanelId);
  } else {
    // Žiadny aktívny panel — vytvor nový
    openNewChartPanel(symbol);
  }
}

// Vždy vytvorí nový panel, nikdy neprepíše existujúci — na rozdiel od
// onSbTickerClick, ktorý pri aktívnom paneli prepisuje jeho ticker. Right-click
// akcia "Nový graf" túto reuse-logiku zámerne obchádza.
// ── Predvolené zobrazenie nového panela v Grafoch ────────────────────────────
// Platí LEN pre panely v mriežke Grafov (Nový graf, Tickery, Top pohyby).
// Bočný graf v Portfóliu, panel vo Verdikte a Analytika ho zámerne nepoužívajú.
// Zdroj pravdy je server (/api/charts/defaults); localStorage je len zrkadlo,
// aby bol default k dispozícii synchrónne ešte pred dokončením fetchu.
const CHART_DEFAULTS_KEY = 'td_chart_defaults';
const CHART_DEFAULT_LABELS = [
  ['ha', 'Heikin Ashi'], ['ema', 'EMA'], ['ichimoku', 'Ichimoku'], ['rsi', 'RSI'],
  ['adx', 'ADX'], ['macd', 'MACD'], ['ipp', 'IPP'], ['consensus', 'Zhoda'],
  ['events', 'Udalosti'],
];
let chartDefaults = null;
let consensusSettings = {...CONSENSUS_DEFAULT_PARAMS};
const CONSENSUS_SETTING_FIELDS = [
  ['RSI','rsi_period','Obdobie',2,200,1],['RSI','rsi_bull','Priaznivé od',0,100,0.1],['RSI','rsi_bear','Nepriaznivé pod',0,100,0.1],
  ['RSI','rsi_oversold','Priaznivé pod (prepredané)',0,100,0.1],['RSI','rsi_overbought','Nepriaznivé nad (prekúpené)',0,100,0.1],
  ['Stochastic','stoch_period','Obdobie',2,200,1],['Stochastic','stoch_smooth','Vyhladenie',1,20,1],['Stochastic','stoch_bull','Priaznivé od',0,100,0.1],['Stochastic','stoch_bear','Nepriaznivé pod',0,100,0.1],
  ['Stochastic','stoch_oversold','Priaznivé pod (prepredané)',0,100,0.1],['Stochastic','stoch_overbought','Nepriaznivé nad (prekúpené)',0,100,0.1],
  ['MACD','macd_fast','Rýchla',2,200,1],['MACD','macd_slow','Pomalá',2,200,1],['MACD','macd_signal','Signál',2,50,1],
  ['Ichimoku','ichi_tenkan','Tenkan',2,200,1],['Ichimoku','ichi_kijun','Kijun',2,200,1],['Ichimoku','ichi_senkou','Senkou',2,300,1],
];

async function loadConsensusSettings() {
  try { const r=await fetch(`${API}/api/charts/consensus-settings`); if(r.ok) consensusSettings={...CONSENSUS_DEFAULT_PARAMS,...await r.json()}; } catch(e) {}
}
function openConsensusSettingsModal() {
  const root=document.getElementById('consensus-settings-sections');
  if(root) root.innerHTML=['RSI','Stochastic','MACD','Ichimoku'].map(section=>{
    const fields=CONSENSUS_SETTING_FIELDS.filter(x=>x[0]===section);
    const oscillator=section==='RSI'||section==='Stochastic';
    const prefix=section==='RSI'?'rsi':section==='Stochastic'?'stoch':'';
    const mode=oscillator?`<label>Režim<select data-consensus-setting="${prefix}_mode"><option value="trend">Trend — zelená nad prahom</option><option value="dip">Dip — zelená pri prepredanosti</option></select></label>`:'';
    const inputs=fields.map(([,key,label,min,max,step])=>{
      const isTrend=key.endsWith('_bull')||key.endsWith('_bear');
      const isDip=key.endsWith('_oversold')||key.endsWith('_overbought');
      const group=!oscillator?'':isTrend?'trend':isDip?'dip':'';
      return `<label data-consensus-section="${prefix}" data-consensus-mode-group="${group}">${label}<input type="number" data-consensus-setting="${key}" min="${min}" max="${max}" step="${step}" value="${consensusSettings[key]}"></label>`;
    }).join('');
    const hint=oscillator?'':section==='MACD'?'Histogram nad nulou priaznivé, pod nulou nepriaznivé.':'Close voči oblaku Senkou, posunutému o Kijun.';
    return `<section class="consensus-settings-section"><h3>${section}</h3><div class="consensus-settings-grid">${mode}${inputs}</div><small data-consensus-hint="${prefix}">${hint}</small></section>`;
  }).join('');
  document.querySelectorAll('[data-consensus-setting]').forEach(el=>{el.value=consensusSettings[el.dataset.consensusSetting];});
  document.querySelectorAll('[data-consensus-setting$="_mode"]').forEach(el=>el.addEventListener('change',updateConsensusModeFields));
  updateConsensusModeFields();
  const note=document.getElementById('consensus-settings-status'); if(note)note.textContent='';
  document.getElementById('consensus-settings-modal-bg')?.classList.add('open');
}
function closeConsensusSettingsModal(){document.getElementById('consensus-settings-modal-bg')?.classList.remove('open');}
function updateConsensusModeFields(){
  for(const prefix of ['rsi','stoch']){
    const mode=document.querySelector(`[data-consensus-setting="${prefix}_mode"]`)?.value||CONSENSUS_DEFAULT_PARAMS[`${prefix}_mode`];
    document.querySelectorAll(`[data-consensus-section="${prefix}"]`).forEach(el=>{el.hidden=!!el.dataset.consensusModeGroup&&el.dataset.consensusModeGroup!==mode;});
    const hint=document.querySelector(`[data-consensus-hint="${prefix}"]`);
    if(hint)hint.textContent=mode==='dip'?'Zelená pod prahom prepredanosti, červená nad prahom prekúpenosti, medzi nimi neutrálne.':'Zelená nad priaznivým prahom, červená pod nepriaznivým prahom, medzi nimi neutrálne.';
  }
}
function resetConsensusSettingsModal(){document.querySelectorAll('[data-consensus-setting]').forEach(el=>{el.value=CONSENSUS_DEFAULT_PARAMS[el.dataset.consensusSetting];});updateConsensusModeFields();}
async function saveConsensusSettingsModal(){
  const body={}; document.querySelectorAll('[data-consensus-setting]').forEach(el=>{body[el.dataset.consensusSetting]=el.tagName==='SELECT'?el.value:Number(el.value);});
  const note=document.getElementById('consensus-settings-status');
  try {
    const response=await fetch(`${API}/api/charts/consensus-settings`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    const result=await response.json().catch(()=>({detail:response.statusText}));
    if(!response.ok)throw new Error(result.detail||`HTTP ${response.status}`);
    consensusSettings={...CONSENSUS_DEFAULT_PARAMS,...result}; closeConsensusSettingsModal();
    _ohlcvBatchCache.clear();
    Object.entries(registry).forEach(([id,r])=>{if(r.indicators?.consensus)loadChart(id,{bypassDataCache:true});});
    if(typeof pc_reloadConsensusSettings==='function')pc_reloadConsensusSettings();
  } catch(e){if(note)note.textContent=e.message;}
}

function cleanChartDefaults(raw) {
  const indicators = {};
  for (const key of PANEL_VIEW_KEYS) indicators[key] = raw?.indicators?.[key] === true;
  return { interval: ALL_INTERVALS.includes(raw?.interval) ? raw.interval : '1d', indicators };
}

function getChartDefaults() {
  if (!chartDefaults) {
    let stored = null;
    try { stored = JSON.parse(localStorage.getItem(CHART_DEFAULTS_KEY) || 'null'); } catch (e) {}
    chartDefaults = cleanChartDefaults(stored);
  }
  return chartDefaults;
}

function rememberChartDefaults(raw) {
  chartDefaults = cleanChartDefaults(raw);
  try { localStorage.setItem(CHART_DEFAULTS_KEY, JSON.stringify(chartDefaults)); } catch (e) {}
  return chartDefaults;
}

async function loadChartDefaults() {
  try {
    const r = await fetch(`${API}/api/charts/defaults`);
    if (r.ok) rememberChartDefaults(await r.json());
  } catch (e) {}
}

async function saveChartDefaults(raw) {
  const body = cleanChartDefaults(raw);
  const r = await fetch(`${API}/api/charts/defaults`, {
    method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body),
  });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return rememberChartDefaults(await r.json());
}

// Config for a NEW grid panel. `interval` can be forced (Top pohyby stay 1d,
// because the mover percentage is a daily figure).
// Zoom is stored RIGHT-ANCHORED: how many bars are visible and how far the
// right edge sits from the last bar. A raw logical {from,to} range is an index
// into one particular data array: once older history is prepended (scrolling
// left loads +300 bars) every index shifts, and after a reload with fewer bars
// the saved range pointed past the data and the chart fell back to the default
// view. Bars + right offset survive prepends, reloads and a different ticker.
function panelViewFromRange(r, from, to) {
  const last = (r?._chartData?.length || 0) - 1;
  if (last < 0 || !Number.isFinite(from) || !Number.isFinite(to)) return null;
  return { bars: Math.max(1, to - from), right: last - to };
}
function cleanPanelView(view) {
  if (!view) return null;
  if (Number.isFinite(Number(view.bars)) && Number(view.bars) > 0) {
    return { bars: Number(view.bars), right: Number.isFinite(Number(view.right)) ? Number(view.right) : 0 };
  }
  if (Number.isFinite(Number(view.from)) && Number.isFinite(Number(view.to))) {
    return { from: Number(view.from), to: Number(view.to) };   // legacy layouts
  }
  return null;
}
function panelRangeFromView(view, bars) {
  const v = cleanPanelView(view);
  const last = bars - 1;
  if (!v || last < 0) return null;
  let span, right;
  if (v.bars != null) { span = v.bars; right = v.right; }
  else { span = Math.max(1, v.to - v.from); right = Math.max(0, last - v.to); }
  const to = last - right;
  return { from: Math.max(0, to - span), to };
}
// Height and zoom of the grid panels by position, taken before a bulk replace
// (Top pohyby, Tickery) so the new charts keep the size the user had set.
function gridPanelGeometry() {
  return getCurrentConfig().filter(c => c && c.symbol)
    .map(c => ({ chartHeight: c.chartHeight || null, view: cleanPanelView(c.view) }));
}
function geometryForSlot(geometry, i) {
  const g = geometry[i] || {};
  const out = {};
  const h = g.chartHeight || geometry.find(x => x.chartHeight)?.chartHeight;
  if (h) out.chartHeight = h;
  if (g.view) out.view = g.view;
  return out;
}

function chartDefaultPanelCfg(symbol, extra = {}) {
  const d = getChartDefaults();
  return {
    symbol, period: 'auto', interval: d.interval,
    indicators: { ...d.indicators, wizard: false },
    ...extra,
  };
}

function openChartDefaultsModal() {
  const d = getChartDefaults();
  const sel = document.getElementById('chart-defaults-interval');
  if (sel) sel.innerHTML = intervalOpts(d.interval);
  const box = document.getElementById('chart-defaults-indicators');
  if (box) box.innerHTML = CHART_DEFAULT_LABELS.map(([key, label]) =>
    `<label class="chart-defaults-check"><input type="checkbox" data-chart-default="${key}"${d.indicators[key] ? ' checked' : ''}>${escHtml(label)}</label>`).join('');
  const note = document.getElementById('chart-defaults-status');
  if (note) note.textContent = '';
  document.getElementById('chart-defaults-modal-bg')?.classList.add('open');
}

function closeChartDefaultsModal() {
  document.getElementById('chart-defaults-modal-bg')?.classList.remove('open');
}

function resetChartDefaultsModal() {
  const sel = document.getElementById('chart-defaults-interval');
  if (sel) sel.value = '1d';
  document.querySelectorAll('[data-chart-default]').forEach(el => { el.checked = false; });
}

async function saveChartDefaultsModal() {
  const indicators = {};
  document.querySelectorAll('[data-chart-default]').forEach(el => { indicators[el.dataset.chartDefault] = el.checked; });
  const note = document.getElementById('chart-defaults-status');
  try {
    await saveChartDefaults({ interval: document.getElementById('chart-defaults-interval')?.value, indicators });
    closeChartDefaultsModal();
    setStatus('Predvolené zobrazenie grafov uložené', 'ok');
  } catch (e) {
    // Never pretend it was saved: the modal stays open with the reason.
    if (note) note.textContent = `Neuložené (${e.message}). Skús znova.`;
  }
}

async function setPanelViewAsChartDefault(id) {
  const r = registry[id], panel = document.getElementById(id);
  if (!r || !panel) return;
  try {
    await saveChartDefaults({ interval: panel.querySelector('.interval-sel')?.value, indicators: r.indicators });
    setStatus('Toto zobrazenie je odteraz predvolené pre nové grafy', 'ok');
  } catch (e) {
    setStatus(`Predvolené zobrazenie sa neuložilo: ${e.message}`, 'err');
  }
}

function openNewChartPanel(symbol) {
  const cfg = chartDefaultPanelCfg(symbol);
  const newId = createPanel(cfg);
  setActivePanel(newId);
  loadChart(newId);
  saveLayout();
}

function onSbTickerContextMenu(event, symbol) {
  event.preventDefault();
  showContextMenu(event.clientX, event.clientY, [
    { label: `🗺 Nový graf — ${symbol}`, action: () => openNewChartPanel(symbol) },
  ]);
}

// Duplikát všetkých ikoniek z hlavičky chart panela do right-click menu —
// ikonky ostávajú (netreba sa učiť nové miesto), toto je len rýchlejšia
// cesta k tej istej funkcii pre toho, kto vie, čo chce.
function onChartPanelContextMenu(event, id) {
  const panel = document.getElementById(id);
  const r = registry[id];
  if (!panel || !r) return;
  event.preventDefault();
  const sym = panel.querySelector('.p-sym')?.value?.trim()?.toUpperCase() || '';
  const inds = r.indicators || {};
  const inWl = typeof isInWatchlist === 'function' && sym ? isInWatchlist(sym) : false;
  const tradeBtn = document.getElementById('trade-btn-' + id);
  const tradeAvailable = sym && tradeBtn && tradeBtn.style.display !== 'none';
  const items = [
    { label: 'Otvoriť v Analytike', action: () => openPanelInAnalytika(id) },
    { label: inWl ? 'Vo watchliste' : 'Pridať do watchlistu', checked: inWl,
      action: () => sym && addCurrentToWatchlist(sym) },
    tradeAvailable
      ? { label: 'Trade na eToro ↗', action: () => window.open(etoroTradeUrl(sym), '_blank', 'noopener') }
      : { label: 'Trade na eToro ↗ (titul nie je v portfóliu)', disabled: true },
    { sep: true },
    { label: 'Obnoviť graf', action: () => loadChart(id) },
    { sep: true },
    ...Object.entries(PANEL_INDICATOR_LABELS).map(([key, label]) => ({
      label, checked: !!inds[key], action: () => togglePanelIndicator(id, key),
    })),
    { label: 'Nastaviť semafor…', action: () => openConsensusSettingsModal() },
  ];
  // Hromadné nastavenie má zmysel len pre panely v mriežke Grafov — dock a
  // Verdikt panel sú samostatné pohľady mimo nej.
  if (gridChartPanelIds().includes(id)) {
    const others = gridChartPanelIds().length - 1;
    items.push(
      { sep: true },
      others > 0
        ? { label: `Použiť toto zobrazenie na všetky grafy (${others})`, action: () => applyViewToAllCharts(id) }
        : { label: 'Použiť toto zobrazenie na všetky grafy (žiadne ďalšie)', disabled: true },
      { label: 'Všetky grafy na predvolené zobrazenie', action: () => resetAllChartsToDefault() },
      { label: 'Nastaviť toto zobrazenie ako predvolené', action: () => setPanelViewAsChartDefault(id) },
    );
  }
  // Dock a Verdikt panel majú vlastný uzatvárací tok (closeChartDock,
  // resetuje dockPanelId) — priamy removePanel(id) by ho obišiel a nechal
  // dockPanelId ukazovať na už zmazaný panel.
  if (id === dockPanelId) {
    items.push({ sep: true }, { label: '✕ Zavrieť graf', action: () => closeChartDock() });
  } else if (id !== verdictPanelId) {
    items.push({ sep: true }, { label: '✕ Zavrieť graf', action: () => removePanel(id) });
  }
  showContextMenu(event.clientX, event.clientY, items);
}

// ── Hromadné zobrazenie grafov ───────────────────────────────────────────────
// Kopíruje sa interval, HA, čiarové/oscilátorové indikátory a Wizard.
// Zoom sa nekopíruje: pri inom intervale ho
// loadChart aj tak resetuje a pri rovnakom má každý ticker vlastný rozsah.
const PANEL_VIEW_KEYS = ['ha', 'ema', 'ichimoku', 'rsi', 'adx', 'macd', 'ipp', 'consensus', 'events'];
const PANEL_DEFAULT_INTERVAL = '1d';
const PANEL_INDICATOR_LABELS = {
  ha: 'Heikin Ashi', ema: 'EMA', ichimoku: 'Ichimoku', rsi: 'RSI', adx: 'ADX',
  macd: 'MACD', ipp: 'IPP · prijatie pohybu', consensus: 'Zhoda indikátorov',
  events: 'Udalosti', wizard: 'Wizard',
};

function togglePanelIndicator(id, key) {
  if (key === 'ha') toggleHA(id);
  else if (key === 'wizard') toggleWizard(id);
  else if (Object.hasOwn(PANEL_INDICATOR_LABELS, key)) toggleIndicator(id, key);
}

function syncPanelIndicatorControls(id) {
  const panel = document.getElementById(id);
  const inds = registry[id]?.indicators;
  if (!panel || !inds) return;
  const add = panel.querySelector('.p-ind-add');
  const options = [new Option('+', '')];
  let restoreFocus = false;
  for (const [key, label] of Object.entries(PANEL_INDICATOR_LABELS)) {
    const btnId = key === 'ha' ? `ha-${id}` : key === 'wizard' ? `wiz-btn-${id}` : `ind-${id}-${key}`;
    const btn = document.getElementById(btnId);
    if (!inds[key]) {
      options.push(new Option(label, key));
      restoreFocus ||= btn === document.activeElement;
    }
    btn?.setAttribute('aria-pressed', String(!!inds[key]));
  }
  if (!add) return;
  add.replaceChildren(...options);
  add.disabled = options.length === 1;
  if (restoreFocus) add.focus();
}

function gridChartPanelIds() {
  return [...document.querySelectorAll('#grid .panel')]
    .map(p => p.id)
    .filter(pid => registry[pid] && pid !== dockPanelId && pid !== verdictPanelId
      && document.getElementById(pid)?.querySelector('.p-sym'));
}

// Nastaví stav panela BEZ načítania — načíta sa až raz hromadne cez loadAll(),
// inak by každý prepnutý indikátor spustil vlastný loadChart.
function setPanelView(pid, interval, inds) {
  const r = registry[pid];
  const panel = document.getElementById(pid);
  if (!r || !panel) return;
  const sel = panel.querySelector('.interval-sel');
  if (sel && interval && [...sel.options].some(o => o.value === interval)) sel.value = interval;
  for (const k of PANEL_VIEW_KEYS) {
    r.indicators[k] = !!inds[k];
    if (k === 'ha') document.getElementById('ha-' + pid)?.classList.toggle('active', r.indicators.ha);
    else document.getElementById(`ind-${pid}-${k}`)?.classList.toggle(`active-${k}`, r.indicators[k]);
  }
  syncPanelIndicatorControls(pid);
  updateSubVisibility(pid);
}

function reapplySavedChartViews() {
  for (const id of gridChartPanelIds()) {
    const r = registry[id];
    if (r?.mainChart && r._chartData?.length && r.viewRange) restorePanelView(id, r);
  }
}

function applyViewToAllCharts(sourceId) {
  const src = registry[sourceId];
  const interval = document.getElementById(sourceId)?.querySelector('.interval-sel')?.value;
  if (!src || !interval) return;
  const targets = gridChartPanelIds().filter(pid => pid !== sourceId);
  targets.forEach(pid => {
    setPanelView(pid, interval, src.indicators);
    setPanelWizard(pid, src.indicators.wizard, { load: false });
    // Zoom (right-anchored: počet sviečok + odstup od poslednej) ide tiež.
    if (registry[pid]) { registry[pid].viewRange = src.viewRange ? { ...src.viewRange } : null; registry[pid]._keepViewOnReload = true; }
  });
  saveLayout();
  setStatus(`Zobrazenie použité na ${targets.length} grafov`, 'ok');
  loadAll();
}

function resetAllChartsToDefault() {
  const ids = gridChartPanelIds();
  ids.forEach(pid => {
    setPanelView(pid, getChartDefaults().interval, getChartDefaults().indicators);
    setPanelWizard(pid, false);
  });
  saveLayout();
  setStatus(`${ids.length} grafov nastavených na predvolené`, 'ok');
  loadAll();
}

// ── HELPERS ───────────────────────────────────────────────────────────────────
const getIntervals = () => ALL_INTERVALS;

const intervalOpts = (sel) => {
  const selected = ALL_INTERVALS.includes(sel) ? sel : '1d';
  return ALL_INTERVALS.map(i => `<option value="${i}"${i===selected?' selected':''}>${i}</option>`).join('');
};

// ── PRESETS ───────────────────────────────────────────────────────────────────
async function fetchPresets() {
  try { const r = await fetch(`${API}/api/presets`); return r.ok ? r.json() : {}; } catch(e) { return {}; }
}
async function refreshPresetDropdown(sel) {
  const presets = await fetchPresets();
  const names = Object.keys(presets)
    .filter(n => !String(n).startsWith('__'))
    .sort();
  const selected = names.includes(sel) ? sel : '';
  const dropdown = document.getElementById('preset-sel');
  dropdown.replaceChildren(new Option('— vyber —', ''), ...names.map(name => new Option(name, name)));
  dropdown.value = selected;
}
async function loadPreset() {
  const name = document.getElementById('preset-sel').value; if (!name) return;
  if (String(name).startsWith('__')) return;
  const presets = await fetchPresets();
  const cfg = presets[name]; if (!cfg?.length) return;
  [...document.querySelectorAll('.panel')].forEach(p => { if (p.id !== dockPanelId && p.id !== verdictPanelId) removePanel(p.id); });
  setActivePanel(null);
  cfg.forEach(c => createPanel(c));
  saveLayout(); loadAll();
  setStatus(`Preset „${name}" načítaný`, 'ok');
}
async function deletePreset() {
  const name = document.getElementById('preset-sel').value;
  if (String(name).startsWith('__')) return;
  if (!name || !confirm(`Zmazať preset „${name}"?`)) return;
  await fetch(`${API}/api/presets/${encodeURIComponent(name)}`, { method:'DELETE' });
  refreshPresetDropdown('');
  setStatus(`Preset „${name}" zmazaný`, '');
}
function openSaveModal() {
  document.getElementById('modal-input').value = document.getElementById('preset-sel').value || '';
  document.getElementById('modal-bg').classList.add('open');
  setTimeout(() => { const i = document.getElementById('modal-input'); i.focus(); i.select(); }, 50);
}
function closeModal() { document.getElementById('modal-bg').classList.remove('open'); }
async function confirmSave() {
  const name = document.getElementById('modal-input').value.trim(); if (!name) return;
  if (name.startsWith('__')) {
    alert('Názvy začínajúce "__" sú interné nastavenia dashboardu.');
    return;
  }
  await fetch(`${API}/api/presets/${encodeURIComponent(name)}`, {
    method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(getCurrentConfig()),
  });
  refreshPresetDropdown(name); closeModal();
  setStatus(`Preset „${name}" uložený`, 'ok');
}

// ── LAYOUT ────────────────────────────────────────────────────────────────────
function getCurrentConfig() {
  try {
    return [...document.querySelectorAll('.panel')].map(p => {
      if (p.id === dockPanelId || p.id === verdictPanelId) return null;
      if (p.id.startsWith('port-panel-')) return { type: 'portfolio' };
      const symEl = p.querySelector('.p-sym');
      if (!symEl) return null;
      const r = registry[p.id];
      return {
        symbol: symEl.value.trim().toUpperCase(),
        period: 'auto',
        interval: p.querySelector('.interval-sel')?.value || '1d',
        indicators: r ? {...r.indicators} : {ema:false,ichimoku:false,rsi:false,adx:false,wizard:false,ha:false,macd:false,events:false},
        view: r?.viewRange || null,
        // offsetHeight je 0 keď je záložka Grafy skrytá (saveLayout beží aj z
        // pozadia) — fallback na inline style.height, ktorý prežije display:none
        chartHeight: (() => {
          const cEl = p.querySelector('.p-chart');
          // flexBasis is the height the user dragged to. offsetHeight is NOT:
          // a chart in a grid row next to a panel with sub-charts is stretched
          // to the row, so saving it made heights creep up on every reload.
          return parseInt(cEl?.style.flexBasis) || cEl?.offsetHeight || parseInt(cEl?.style.height) || null;
        })(),
      };
    }).filter(Boolean);
  } catch(e) { console.error('getCurrentConfig error:', e); return []; }
}
// Writes only when THIS tab's layout actually changed. Many paths call
// saveLayout() routinely (every chart load, sidebar render); a second open
// dashboard tab used to rewrite its stale layout this way and wipe zoom and
// indicators set in the other tab.
let _savedLayoutJson = null;
const directChartTicker = (() => {
  const params = new URLSearchParams(location.search);
  return params.get('tab') === 'charts' ? normalizeTickerDestination(params.get('ticker')) : '';
})();
function saveLayout() {
  if (directChartTicker) return;
  const json = JSON.stringify(getCurrentConfig());
  if (_savedLayoutJson === null) _savedLayoutJson = localStorage.getItem('td_layout');
  if (json === _savedLayoutJson) return;
  _savedLayoutJson = json;
  localStorage.setItem('td_layout', json);
}
function loadLayout() {
  if (directChartTicker) return [chartDefaultPanelCfg(directChartTicker)];
  try { const s = localStorage.getItem('td_layout'); if(s) { _savedLayoutJson = s; return JSON.parse(s); } } catch(e){}
  return DEFAULTS;
}

let _chartHoldingsPromise = null;

function applyChartPortfolioFlag(id, live) {
  const panel = document.getElementById(id);
  if (!panel || panel.id.startsWith('port-panel-')) return;
  const sym = panel.querySelector('.p-sym')?.value?.trim()?.toUpperCase();
  if (live === undefined) live = getPortfolioLiveAggregateForSymbol(sym);
  const h = live || _holdings?.[sym];
  const held = !!h;
  panel.classList.toggle('portfolio-held', held);
  const pnl = Number(h?.pnl);
  const pct = Number(h?.pct ?? h?.pnl_pct);
  panel.classList.toggle('profit', held && Number.isFinite(pnl) && pnl >= 0);
  panel.classList.toggle('loss', held && Number.isFinite(pnl) && pnl < 0);
  panel.title = held ? `${sym} je v portfóliu (${h.pnl >= 0 ? '+' : ''}${h.pnl_pct.toFixed(1)} %)` : '';
}

function applyAllChartPortfolioFlags() {
  document.querySelectorAll('.panel').forEach(panel => applyChartPortfolioFlag(panel.id));
}

async function ensureHoldingsForChartFlags() {
  if (_holdings) { applyAllChartPortfolioFlags(); return; }
  if (!_chartHoldingsPromise) {
    _chartHoldingsPromise = loadHoldings().finally(() => { _chartHoldingsPromise = null; });
  }
  try { await _chartHoldingsPromise; } catch(e) {}
  applyAllChartPortfolioFlags();
}

// ── CHART DOCK (bočný graf z Portfólia) ────────────────────────────────────────
// Jediný panel mimo #grid, vylúčený zo všetkých bulk operácií Grafy tabu
// (loadPreset, clearAllPanels, clearChartPanelsForImport, loadMovers,
// getCurrentConfig/saveLayout, onSbTickerClick) — má vlastný ✕ close.
// Zámerne ZAHRNUTÝ v loadAll() bulk refreshi a v applyAllChartPortfolioFlags.
let dockPanelId = null;
// Panel s grafom vedľa Verdiktu. Rovnako ako chart dock MUSÍ byť vylúčený zo
// všetkých hromadných operácií nad `.panel` (clearAllPanels, loadMovers,
// saveLayout, import…) — inak by ho tie funkcie uniesli alebo zmazali.
let verdictPanelId = null;

function syncChartDockVisibilityForTab() {
  const dock = document.getElementById('chart-dock');
  if (!dock || dock.classList.contains('hidden')) return;
  const inPortfolio = activeMainTab === 'portfolio';
  dock.classList.toggle('tab-hidden', !inPortfolio);
  document.body.classList.toggle('dock-open', inPortfolio);
  if (inPortfolio) syncChartDockPosition();
}

function resizeChartPanelNow(id) {
  const panel = document.getElementById(id);
  const r = registry[id];
  if (!panel || !r) return;
  const mainCont = panel.querySelector('.p-chart');
  const w = mainCont?.clientWidth || panel.clientWidth;
  const h = mainCont?.clientHeight;
  if (w > 0 && h > 0) {
    try { r.mainChart?.applyOptions({ width: w, height: h }); } catch(e) {}
  } else if (w > 0) {
    try { r.mainChart?.applyOptions({ width: w }); } catch(e) {}
  }
  for (const [chart, height] of [[r.rsiChart,80],[r.adxChart,80],[r.macdChart,80],[r.ippChart,80],[r.consensusChart,68]]) {
    try { chart?.applyOptions({ width: w, height }); } catch(e) {}
  }
}

function syncChartDockPosition() {
  const dock = document.getElementById('chart-dock');
  if (!dock || dock.classList.contains('hidden') || dock.classList.contains('tab-hidden')) return;
  let top = null;
  if (activeMainTab === 'portfolio') {
    const tableWrap = document.querySelector('#main-portfolio .port-main-table-wrap');
    const rect = tableWrap?.getBoundingClientRect();
    if (rect && Number.isFinite(rect.top) && rect.top > 0) top = rect.top;
  }
  if (top == null) {
    const tabs = document.querySelector('#tabs');
    const rect = tabs?.getBoundingClientRect();
    top = rect ? rect.bottom : 183;
  }
  document.documentElement.style.setProperty('--dock-top', `${Math.max(120, Math.round(top))}px`);
  setTimeout(() => {
    if (dockPanelId && registry[dockPanelId]) {
      resizeChartPanelNow(dockPanelId);
    }
  }, 0);
}

function openChartDock(symbol) {
  const sym = String(symbol || '').trim().toUpperCase();
  if (!sym) return;
  const dock = document.getElementById('chart-dock');
  dock?.classList.remove('hidden');
  dock?.classList.remove('tab-hidden');
  document.body.classList.add('dock-open');
  syncChartDockPosition();
  localStorage.setItem('td_dock_open', '1');
  const titleEl = document.getElementById('dock-title');
  if (titleEl) titleEl.textContent = sym;

  if (dockPanelId && document.getElementById(dockPanelId)) {
    const panel = document.getElementById(dockPanelId);
    const symEl = panel.querySelector('.p-sym');
    if (symEl) symEl.value = sym;
    loadChart(dockPanelId);
    setActivePanel(dockPanelId);
    return;
  }
  const cfg = {
    symbol: sym, period: 'auto', interval: '1d',
    indicators: {ema:false,ichimoku:false,rsi:false,adx:false,wizard:false,ha:false,macd:false,events:false},
    container: 'dock-grid',
  };
  dockPanelId = createPanel(cfg);
  setActivePanel(dockPanelId);
  loadChart(dockPanelId);
}

// Graf vedľa Verdiktu — ten istý `createPanel` factory ako Grafy a chart dock,
// takže funguje aj s indikátormi, markermi a eToro čiarami. Zámerne NIE
// analytický graf z Analytiky: na Verdikte ide o rýchly vizuálny súhlas s
// rozhodnutím, nie o ďalšiu analytickú vrstvu.
function openVerdictChart(symbol) {
  const sym = String(symbol || '').trim().toUpperCase();
  const host = document.getElementById('verdict-grid');
  if (!sym || !host) return;

  if (verdictPanelId && document.getElementById(verdictPanelId)) {
    const panel = document.getElementById(verdictPanelId);
    const symEl = panel.querySelector('.p-sym');
    if (symEl && symEl.value.trim().toUpperCase() === sym) return;   // už ten istý
    if (symEl) symEl.value = sym;
    loadChart(verdictPanelId);
    return;
  }
  verdictPanelId = createPanel({
    symbol: sym, period: 'auto', interval: '1d',
    indicators: {ema:false,ichimoku:false,rsi:false,adx:false,wizard:false,ha:false,macd:false,events:false},
    container: 'verdict-grid',
  });
  loadChart(verdictPanelId);
}

function closeChartDock() {
  if (dockPanelId) { removePanel(dockPanelId); dockPanelId = null; }
  document.getElementById('chart-dock')?.classList.add('hidden');
  document.body.classList.remove('dock-open');
  localStorage.setItem('td_dock_open', '0');
}

function getPanelChangeForSymbol(sym, r, candlePct, live = getPortfolioLiveAggregateForSymbol(sym)) {
  const liveDaily = Number(live?.dailyChangePct);
  if (Number.isFinite(liveDaily)) {
    return { pct: liveDaily, title: 'Denny pohyb z eToro/live portfolia' };
  }
  const mover = Number(r?.moverChangePct);
  if (Number.isFinite(mover)) {
    return {
      pct: mover,
      title: `Top pohyby: denny pohyb (${r.moverPriceSource === 'etoro_live' ? 'eToro live' : 'OHLCV cache'})`,
    };
  }
  return {
    pct: Number.isFinite(Number(candlePct)) ? Number(candlePct) : 0,
    title: 'Fallback: pohyb podla poslednych sviecok grafu',
  };
}

function openPanelInAnalytika(id) {
  const sym = document.getElementById(id)?.querySelector('.p-sym')?.value?.trim()?.toUpperCase();
  if (sym && typeof openScannerTicker === 'function') openScannerTicker(sym);
}

function renderChartPositionBadge(sym, live = getPortfolioLiveAggregateForSymbol(sym)) {
  if (!live?.count) return '';
  const pnl = Number(live.pnl || 0);
  const amount = Number(live.amount || 0);
  const amountTxt = amount > 0
    ? ` · $${Math.round(amount).toLocaleString('sk-SK')}`
    : '';
  return `<span class="p-pos-badge" style="font-family:var(--font-mono);font-size:11px;padding:2px 7px;border-radius:3px;background:var(--bg3);border:1px solid var(--border2);color:var(--muted);"
           title="Otvorene pozicie: ${live.count}${amount > 0 ? ` · investovane spolu $${Math.round(amount).toLocaleString('sk-SK')}` : ''}">
           ${live.count}x${amountTxt} <span class="p-pos-badge-pnl" style="color:${pnl>=0?'var(--green)':'var(--red)'};">${pnl>=0?'+':''}$${pnl.toFixed(2)}</span>
         </span>`;
}

function renderChartOrderBadge(sym) {
  const items = [];
  for (const acct of ['1', '2']) {
    for (const o of (etoroOrdersAll?.[acct] || [])) {
      if (o.symbol === sym && Number(o.rate) > 0) items.push({ acct, rate: Number(o.rate) });
    }
  }
  if (!items.length) return '';
  const label = items.length > 1 ? 'Orders' : 'Order';
  const text = items.map(it => `${fmtPrice(it.rate)}${it.acct === '2' ? ' ·2' : ''}`).join(', ');
  return `<span class="p-order-badge" style="font-family:var(--font-mono);font-size:11px;font-weight:700;padding:2px 7px;border-radius:3px;background:${CHART_COLORS.pending}22;color:var(--yellow);border:1px solid ${CHART_COLORS.pending}44;"
           title="Čakajúca objednávka na tento ticker (cieľová cena)">${label}: ${text}</span>`;
}

function updateChartLiveBadges(id, aggregateIndex) {
  const panel = document.getElementById(id);
  const r = registry[id];
  if (!panel || !r) return;
  const sym = panel.querySelector('.p-sym')?.value?.trim()?.toUpperCase();
  if (!sym) return;
  const live = getPortfolioLiveAggregateForSymbol(sym, aggregateIndex);

  const last = r._chartData?.[r._chartData.length - 1];
  const prev = r._chartData?.length > 1 ? r._chartData[r._chartData.length - 2] : null;
  const candlePct = last && prev ? (Number(last.close) - Number(prev.close)) / Number(prev.close) * 100 : 0;
  const change = getPanelChangeForSymbol(sym, r, candlePct, live);
  const chgEl = panel.querySelector('.p-chg');
  if (chgEl) {
    chgEl.classList.toggle('up', change.pct >= 0);
    chgEl.classList.toggle('down', change.pct < 0);
    chgEl.title = change.title;
    chgEl.textContent = `${change.pct >= 0 ? '▲' : '▼'} ${Math.abs(change.pct).toFixed(2)}%`;
  }

  const oldBadge = panel.querySelector('.p-pos-badge');
  const html = renderChartPositionBadge(sym, live);
  if (oldBadge && html) {
    oldBadge.outerHTML = html;
  } else if (!oldBadge && html) {
    const cnts = panel.querySelector('.p-cnts');
    if (cnts) cnts.insertAdjacentHTML('beforebegin', html);
  } else if (oldBadge && !html) {
    oldBadge.remove();
  }

  const oldOrderBadge = panel.querySelector('.p-order-badge');
  const orderHtml = renderChartOrderBadge(sym);
  if (oldOrderBadge && orderHtml) {
    oldOrderBadge.outerHTML = orderHtml;
  } else if (!oldOrderBadge && orderHtml) {
    const cnts = panel.querySelector('.p-cnts');
    if (cnts) cnts.insertAdjacentHTML('beforebegin', orderHtml);
  } else if (oldOrderBadge && !orderHtml) {
    oldOrderBadge.remove();
  }
  refreshEntryLineTitles(r);
  applyChartPortfolioFlag(id, live);
}
// ── PANEL TICKER SEARCH DROPDOWN ──────────────────────────────────────────────
let ddTarget = null, ddTimer = null, ddResults = [], ddActive = -1;
const ddEl = document.getElementById('ticker-dd');

function positionDropdown(input) {
  const r = input.getBoundingClientRect();
  ddEl.style.top  = (r.bottom + 4) + 'px';
  ddEl.style.left = r.left + 'px';
  ddEl.style.width = Math.max(300, input.closest('.panel')?.clientWidth || 300) + 'px';
}
function openDropdown(input) { ddTarget = input; positionDropdown(input); ddEl.classList.add('open'); }
function closeDropdown() { ddEl.classList.remove('open'); ddTarget = null; ddActive = -1; }

let ddHovered = false;  // true kým je myš nad dropdownom

function renderDropdown(items, loading) {
  // Ak user mieri na dropdown, neprepíš výsledky
  if (loading && ddHovered && ddResults.length > 0) return;
  ddResults = items; ddActive = -1;
  if (loading) { ddEl.innerHTML = '<div class="dd-loading">Hľadám…</div>'; return; }
  if (!items.length) { ddEl.innerHTML = '<div class="dd-empty">Nič sa nenašlo</div>'; return; }
  ddEl.innerHTML = items.map((it, i) => {
    const sym  = it.symbol || '';
    const name = it.name || '';
    const badge = it.type === 'ETF' ? '<span class="dd-type">ETF</span>' : '';
    return `<div class="dd-item" data-i="${i}"
      onmouseenter="ddHovered=true" onmouseleave="ddHovered=false"
      onmousedown="selectTicker(${i})" style="display:flex;align-items:center;gap:8px;">
      ${getLogoImg(sym, 22)}
      <span class="dd-sym">${sym}</span>${badge}
      <span class="dd-name" title="${name}">${name}</span>
    </div>`;
  }).join('');
}
function selectTicker(i) {
  const it = ddResults[i]; if (!it || !ddTarget) return;
  ddTarget.value = it.symbol;
  cacheInstrumentId(it.symbol, it.instrumentId);
  const addInput = ddTarget.id === 'chart-add-input' ? ddTarget : null;
  closeDropdown();
  ddHovered = false;
  if (addInput) { addChartFromInput(addInput); return; }
  const pid = ddTarget.closest('.panel')?.id;
  if (pid) loadChart(pid);
}
function highlightItem(delta) {
  const items = ddEl.querySelectorAll('.dd-item'); if(!items.length) return;
  items[ddActive]?.classList.remove('active');
  ddActive = Math.max(-1, Math.min(items.length-1, ddActive+delta));
  items[ddActive]?.classList.add('active');
  items[ddActive]?.scrollIntoView({block:'nearest'});
}
async function doSearch(q) {
  if (q.length < 1) { closeDropdown(); return; }
  openDropdown(ddTarget || document.activeElement);
  if (!ddHovered) renderDropdown([], true);
  try {
    const r = await fetch(`${API}/api/search?q=${encodeURIComponent(q)}`);
    if (!ddHovered) renderDropdown(r.ok ? await r.json() : [], false);
    else {
      // Výsledky pripravené — zobraz ich len keď user odíde z dropdownu
      const newItems = r.ok ? await r.json() : [];
      ddEl.addEventListener('mouseleave', () => { renderDropdown(newItems, false); }, {once: true});
    }
  } catch(e) { if (!ddHovered) ddEl.innerHTML = `<div class="dd-empty">Chyba: ${e.message}</div>`; }
}
function onSymInput(e) {
  scheduleWsReconciliation();
  ddTarget = e.target; clearTimeout(ddTimer);
  const q = e.target.value.trim();
  if (!q) { closeDropdown(); return; }
  openDropdown(e.target); renderDropdown([], true);
  ddTimer = setTimeout(() => doSearch(q), 200);
}
// Pole „+ Graf“ v lište Grafov: rovnaké eToro vyhľadávanie ako ticker v paneli,
// ale výber otvorí NOVÝ panel (alebo zvýrazní existujúci s tým istým tickerom)
// — bez obchádzky cez watchlist.
function addChartFromInput(input) {
  const symbol = normalizeTickerDestination(input?.value || '');
  if (!symbol) return;
  input.value = '';
  openTickerDestination(symbol, 'charts');
  setStatus(`Graf ${symbol} pridaný`, 'ok');
}
function onChartAddKeydown(e) {
  if (!ddEl.classList.contains('open')) { if (e.key === 'Enter') addChartFromInput(e.target); return; }
  if (e.key==='ArrowDown')  { e.preventDefault(); highlightItem(1); return; }
  if (e.key==='ArrowUp')    { e.preventDefault(); highlightItem(-1); return; }
  if (e.key==='Enter')      { e.preventDefault(); if (ddActive >= 0) selectTicker(ddActive); else { closeDropdown(); addChartFromInput(e.target); } return; }
  if (e.key==='Escape')     { closeDropdown(); e.target.value = ''; return; }
}
function onSymKeydown(e, pid) {
  if (!ddEl.classList.contains('open')) { if(e.key==='Enter') loadChart(pid); return; }
  if (e.key==='ArrowDown')  { e.preventDefault(); highlightItem(1); return; }
  if (e.key==='ArrowUp')    { e.preventDefault(); highlightItem(-1); return; }
  if (e.key==='Enter')      { e.preventDefault(); ddActive>=0 ? selectTicker(ddActive) : (closeDropdown(), loadChart(pid)); return; }
  if (e.key==='Escape')     { closeDropdown(); return; }
}

// ── INDICATOR TOGGLE ──────────────────────────────────────────────────────────
function toggleIndicator(pid, ind) {
  const r = registry[pid]; if (!r) return;
  r.indicators[ind] = !r.indicators[ind];
  document.getElementById(`ind-${pid}-${ind}`)?.classList.toggle(`active-${ind}`, r.indicators[ind]);
  syncPanelIndicatorControls(pid);
  updateSubVisibility(pid);
  saveLayout();
  if (ind === 'events') {
    const symbol = document.getElementById(pid)?.querySelector('.p-sym')?.value?.trim()?.toUpperCase();
    if (r.indicators.events) loadChartEvents(pid, symbol, r, r._chartData || []);
    else {
      for (const key of Object.keys(r._markerMeta || {})) if (key.startsWith(`finviz:${symbol}:`)) delete r._markerMeta[key];
      r._eventMarkersList = [];
      if (r.candleSeries) setSeriesMarkers(r.candleSeries, combinedChartMarkers(r));
    }
    return;
  }
  // noLiveAfter: prepnutie indikátora nepotrebuje čerstvejšie sviečky — tie sú
  // už na obrazovke a nemenia sa, mení sa len to, čo sa cez ne kreslí. Bez toho
  // si každý toggle vypýtal aj následný refresh=1 load, ktorý ide na eToro po
  // tail sviečky (~15 s, keď je disk cache staršia než TTL). Živé ceny tečú
  // nezávisle cez WebSocket, takže sa tu o aktuálnosť neprichádza.
  loadChart(pid, { noLiveAfter: true });
}

function updateSubVisibility(pid) {
  const r = registry[pid]; if (!r) return;
  const showRsi = r.indicators.rsi, showAdx = r.indicators.adx;
  const showMacd = r.indicators.macd, showIpp = r.indicators.ipp, showConsensus = r.indicators.consensus;
  document.getElementById(`sub-consensus-${pid}`)?.classList.toggle('hidden', !showConsensus);
  document.getElementById(`sub-rsi-${pid}`)?.classList.toggle('hidden', !showRsi);
  document.getElementById(`sub-adx-${pid}`)?.classList.toggle('hidden', !showAdx);
  document.getElementById(`sub-macd-${pid}`)?.classList.toggle('hidden', !showMacd);
  document.getElementById(`sub-ipp-${pid}`)?.classList.toggle('hidden', !showIpp);
  document.getElementById(`chart-${pid}`)?.classList.toggle('with-sub', showRsi || showAdx || showMacd || showIpp || showConsensus);
  requestAnimationFrame(() => {
    resizeChartPanelNow(pid);
    requestAnimationFrame(() => resizeChartPanelNow(pid));
  });
  setTimeout(() => {
    const panel = document.getElementById(pid); if (!panel) return;
    const w = panel.clientWidth;
    if (w > 0) {
      if (showRsi  && r.rsiChart)  r.rsiChart.resize(w, 80);
      if (showAdx  && r.adxChart)  r.adxChart.resize(w, 80);
      if (showMacd && r.macdChart) r.macdChart.resize(w, 80);
      if (showIpp && r.ippChart) r.ippChart.resize(w, 80);
      if (showConsensus && r.consensusChart) r.consensusChart.resize(w, 68);
    }
  }, 30);
  // MACD resize po odkrytí
  if (showMacd) {
    setTimeout(() => {
      const panel = document.getElementById(pid); if (!panel) return;
      const w = panel.clientWidth;
      if (w > 0 && r.macdChart) r.macdChart.resize(w, 80);
    }, 50);
  }
}

function getActiveIndicators(pid) {
  const r = registry[pid]; if (!r) return '';
  return Object.entries(r.indicators).filter(([,v])=>v).map(([k])=>k).join(',');
}

// ── CHART FACTORY ─────────────────────────────────────────────────────────────
function getChartTheme() {
  // Graphite canvas; indicator and candle colors remain unchanged.
  // bg z CSS premennej --chart-bg — rovnakú hodnotu používa pozadie .p-chart,
  // takže okolo canvasu nevznikne rámik inej farby.
  if (document.documentElement.dataset.variant === 'glass') return {
    bg: getComputedStyle(document.documentElement).getPropertyValue('--chart-bg').trim() || '#17191c',
    text:'#a6adb6', grid:'#25282c',
    border:'#34373c', crosshair:'#528bff88', crosshairLbl:'#23262a',
  };
  return {
    bg:'#0b0e15', text:'#4d5a70', grid:'#151a26',
    border:'#232b3d', crosshair:'#4a9eff55', crosshairLbl:'#151a26',
  };
}

// Doraz veľkosti všetkých dashboard grafov podľa aktuálnej šírky panelov.
// Volá sa pri prepnutí na záložku Grafy — rieši grafy vytvorené so šírkou 0.
function fixupChartSizes() {
  for (const id of Object.keys(registry)) {
    const r = registry[id];
    const panel = document.getElementById(id);
    if (!r || !panel) continue;
    const w = panel.clientWidth;
    if (w <= 0) continue;
    try {
      resizeChartPanelNow(id);
    } catch (e) {}
  }
}

// LWC v5: markers are a series primitive (createSeriesMarkers), not series.setMarkers().
// Keep one primitive per series so repeated calls update instead of stacking.
const _seriesMarkerPrims = new WeakMap();
const _seriesRingPrims = new WeakMap();
function setSeriesMarkers(series, markers) {
  const prim = _seriesMarkerPrims.get(series);
  if (prim) prim.setMarkers(markers);
  else _seriesMarkerPrims.set(series, LightweightCharts.createSeriesMarkers(series, markers));
  // Obrúčka okolo markerov s `_ring` (napr. vstup, ktorý prešiel časovým testom).
  let ring = _seriesRingPrims.get(series);
  const hasRing = (markers || []).some(m => m && m._ring);
  if (!ring && !hasRing) return;
  if (!ring) {
    ring = new MarkerRingPrimitive();
    try { series.attachPrimitive(ring); } catch (e) { return; }
    _seriesRingPrims.set(series, ring);
  }
  ring.setMarkers(markers || []);
}

// LWC v5 markery nemajú orámovanie. Tento primitive dokreslí obrúčku presne
// tam, kde LWC nakreslí koliesko: replikuje jeho geometriu (series-markers
// plugin 5.2.0 — size/shapeMargin/fillSizeAndY a stohovanie markerov na tej
// istej sviečke v poradí poľa). Pri upgrade LWC overiť, že obrúčka stále sedí.
class MarkerRingPrimitive {
  constructor() {
    this._markers = [];
    this._chart = null;
    this._series = null;
    this._requestUpdate = null;
    const self = this;
    this._view = { renderer: () => ({ draw: target => self._draw(target) }) };
  }
  attached({ chart, series, requestUpdate }) {
    this._chart = chart; this._series = series; this._requestUpdate = requestUpdate;
  }
  detached() { this._chart = null; this._series = null; this._requestUpdate = null; }
  setMarkers(markers) { this._markers = markers; this._requestUpdate?.(); }
  updateAllViews() {}
  paneViews() { return [this._view]; }
  _draw(target) {
    const chart = this._chart, series = this._series;
    if (!chart || !series || !this._markers.some(m => m && m._ring)) return;
    const ts = chart.timeScale();
    const ceiledOdd = x => { const c = Math.ceil(x); return c % 2 === 0 ? c - 1 : c; };
    const ceiledEven = x => { const c = Math.ceil(x); return c % 2 !== 0 ? c - 1 : c; };
    const lwcSize = (bs, k) => ceiledOdd(Math.min(Math.max(bs, 12), 30) * k);
    const barSpacing = ts.options().barSpacing;
    const shapeHeight = ceiledEven(lwcSize(barSpacing, 1));
    const margin = Math.max(lwcSize(barSpacing, 0.1), 3);
    const fontSize = chart.options().layout?.fontSize || 12;
    const inverted = !!series.priceScale().options().invertScale;
    const rings = [];
    let prevTime = null, offA = margin, offB = margin;
    for (const m of this._markers) {
      if (!m) continue;
      if (m.time !== prevTime) { offA = margin; offB = margin; prevTime = m.time; }
      const itemSize = shapeHeight * (Number.isFinite(m.size) ? Math.max(m.size, 0) : 1);
      const half = itemSize / 2;
      const textH = m.text ? fontSize * 1.2 : 0;
      let price = null, y = null;
      if (m.position === 'belowBar' || m.position === 'aboveBar' || m.position === 'inBar') {
        const idx = ts.timeToIndex(m.time, false);
        const bar = idx == null ? null : series.dataByIndex(idx, 0);
        if (bar && Number.isFinite(bar.low)) {
          price = m.position === 'inBar' ? bar.close
            : (m.position === 'belowBar') !== inverted ? bar.low : bar.high;
        }
      } else if (Number.isFinite(m.price)) {
        price = m.price;
      }
      const py = price == null ? null : series.priceToCoordinate(price);
      if (m.position === 'belowBar') {
        if (py != null) y = py + half + offB;
        offB += textH + itemSize + margin;
      } else if (m.position === 'aboveBar') {
        if (py != null) y = py - half - offA;
        offA += textH + itemSize + margin;
      } else if (py != null) {
        y = m.position === 'atPriceTop' ? py - half : m.position === 'atPriceBottom' ? py + half : py;
      }
      if (!m._ring || y == null || m.shape !== 'circle' || itemSize <= 0) continue;
      const x = ts.timeToCoordinate(m.time);
      if (x == null) continue;
      rings.push({ x, y, r: (lwcSize(itemSize, 0.8) - 1) / 2, color: m._ring });
    }
    if (!rings.length) return;
    target.useBitmapCoordinateSpace(({ context: ctx, horizontalPixelRatio: hpr, verticalPixelRatio: vpr }) => {
      ctx.save();
      ctx.lineWidth = Math.max(1, Math.round(1.5 * hpr));
      for (const ring of rings) {
        ctx.strokeStyle = ring.color;
        ctx.beginPath();
        ctx.arc(Math.round(ring.x * hpr), ring.y * vpr, ring.r * hpr + ctx.lineWidth / 2, 0, 2 * Math.PI);
        ctx.stroke();
      }
      ctx.restore();
    });
  }
}

// Obrúčka pre vstup, ktorý prešiel ročným časovým testom (rovnaké pravidlo
// ako ★ v Portfóliu — tradePassedYearTest). Biela, aby bola vidieť na zelenom
// aj červenom koliesku oboch účtov.
const YEAR_TEST_RING_COLOR = 'rgba(255,255,255,0.95)';

// Zjednotenie všetkých marker zdrojov (eToro pozície, pattern rozpoznania,
// earnings) — každý zdroj sa napĺňa/refreshuje async nezávisle, tento helper
// je jediné miesto, čo ich skladá dokopy pred zápisom do série.
function combinedChartMarkers(r) {
  return [
    ...(r._etoroMarkersList || []),
    ...(r._patternMarkers || []),
    // Finviz udalosti nesú výsledky (aj nadchádzajúce) – staré earnings značky
    // by ich zdvojili, takže sa skryjú, kým Finviz pre titul nejaké E dodal.
    ...(eventStripHasEarnings(r._eventMarkersList) ? [] : (r._earningsMarkers || [])),
  ].sort((a, b) => a.time < b.time ? -1 : 1);
}

function chartEventTooltip(event) {
  const esc = value => escHtml(value == null || value === '' ? '—' : String(value));
  const fmt = value => Number.isFinite(Number(value)) ? Number(value).toLocaleString('sk-SK', {maximumFractionDigits: 4}) : '—';
  if (event.type === 'E') {
    const upcoming = event.upcoming;
    return `<b>Výsledky · ${esc(event.fiscal_period || event.date)}</b>` +
      (upcoming ? '<div class="tip-muted">nadchádzajúce</div>' : '') +
      `<div>EPS ${upcoming ? 'odhad' : 'skutočnosť / odhad'}: ${upcoming ? fmt(event.eps_estimate) : `${fmt(event.eps_actual)} / ${fmt(event.eps_estimate)}`}</div>` +
      (!upcoming && event.eps_actual != null && event.eps_estimate != null && Number(event.eps_estimate) !== 0
        ? `<div>Prekvapenie: ${((Number(event.eps_actual) - Number(event.eps_estimate)) / Math.abs(Number(event.eps_estimate)) * 100).toFixed(1)} %</div>` : '') +
      `<div>Tržby ${upcoming ? 'odhad' : 'skutočnosť / odhad'}: ${upcoming ? fmt(event.sales_estimate) : `${fmt(event.sales_actual)} / ${fmt(event.sales_estimate)}`}</div>`;
  }
  if (event.type === 'R') {
    const items = Array.isArray(event.ratings) && event.ratings.length ? event.ratings : [event];
    const decode = value => String(value ?? '').replace(/&rarr;/g, '→');
    return `<b>Zmena odporúčania · ${esc(event.date)}</b>` + items.map(item =>
      `<div><b>${esc(item.analyst)}</b>: ${esc(item.action)} · ${esc(decode(item.rating))}` +
      (item.target_price != null && item.target_price !== '' ? ` · cieľ ${esc(item.target_price)}` : '') + '</div>').join('');
  }
  if (event.type === 'D') return `<b>Dividenda · ${esc(event.date)}</b><div>Bežná: ${fmt(event.ordinary)} / akciu</div><div>Mimoriadna: ${fmt(event.special)} / akciu</div>`;
  return `<b>Split · ${esc(event.date)}</b><div>Pomer: ${esc(event.ratio)}</div>`;
}

// Finviz udalosti sa kreslia ako odznaky (štvorček s tučným písmenom) v jednom
// riadku na spodku grafu, ako na Finvize. Kreslí ich vlastný primitive na
// neviditeľnej sérii s hodnotou na KAŽDEJ sviečke (inak by séria posunula
// doménu, pitfall -4). Viac udalostí na jednej sviečke ide vedľa seba.
// hitTest vracia externalId = id udalosti, takže tooltip ide cez ten istý
// attachMarkerTooltip / _markerMeta mechanizmus ako ostatné značky.
const EVENT_BADGE = { size: 13, gap: 2, bottom: 6, order: { E: 0, R: 1, D: 2, S: 3 } };

class EventBadgesPrimitive {
  constructor() { this._items = []; this._boxes = []; this._chart = null; this._request = null; }
  attached({ chart, requestUpdate }) { this._chart = chart; this._request = requestUpdate; }
  detached() { this._chart = null; this._request = null; }
  setItems(items) { this._items = items || []; this._request?.(); }
  updateAllViews() {}
  paneViews() {
    return [{ zOrder: () => 'top', renderer: () => ({ draw: target => this._draw(target) }) }];
  }
  hitTest(x, y) {
    const box = this._boxes.find(b => x >= b.x - 1 && x <= b.x + b.w + 1 && y >= b.y - 1 && y <= b.y + b.h + 1);
    return box ? { externalId: box.id, zOrder: 'top', cursorStyle: 'pointer' } : null;
  }
  _draw(target) {
    const boxes = [];
    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      const ts = this._chart?.timeScale();
      if (!ts) return;
      const groups = new Map();
      for (const item of this._items) {
        if (!groups.has(item.time)) groups.set(item.time, []);
        groups.get(item.time).push(item);
      }
      const { gap, bottom, order } = EVENT_BADGE;
      // Veľkosť podľa hustoty sviečok: odznak nesmie zasahovať do susednej
      // sviečky. Pod 9 px už písmeno nie je čitateľné — ostane farebný štvorček,
      // detail ukáže tooltip.
      const spacing = Number(ts.options().barSpacing) || EVENT_BADGE.size;
      const size = Math.max(5, Math.min(EVENT_BADGE.size, Math.floor(spacing - 1)));
      const showText = size >= 9;
      const y = Math.round(mediaSize.height - bottom - size);
      ctx.save();
      ctx.font = `700 ${size >= 11 ? 9 : 8}px ${getComputedStyle(document.body).fontFamily || 'sans-serif'}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (const [time, list] of groups) {
        const cx = ts.timeToCoordinate(time);
        if (cx == null || cx < -size || cx > mediaSize.width + size) continue;
        list.sort((a, b) => (order[a.text] ?? 9) - (order[b.text] ?? 9));
        // Jedna udalosť = spodný riadok (všetky zarovnané); ďalšie na tej istej
        // sviečke idú nad ňu.
        const x = Math.round(cx - size / 2);
        list.forEach((item, row) => {
          const yRow = y - row * (size + gap);
          ctx.fillStyle = item.color;
          ctx.beginPath();
          if (ctx.roundRect) ctx.roundRect(x, yRow, size, size, 2); else ctx.rect(x, yRow, size, size);
          ctx.fill();
          if (showText) {
            ctx.fillStyle = '#0d1015';
            ctx.fillText(item.text, x + size / 2, yRow + size / 2 + 0.5);
          }
          boxes.push({ id: item.id, x, y: yRow, w: size, h: size, row });
        });
      }
      ctx.restore();
    });
    this._boxes = boxes;
  }
}

function eventStripSeries(chart, holder, key, candles) {
  if (!chart) return null;
  let series = holder[key];
  if (series && holder[key + 'Chart'] !== chart) series = null;
  if (!series) {
    series = chart.addSeries(LightweightCharts.LineSeries, {
      priceScaleId: 'finviz_events', color: 'rgba(0,0,0,0)', lineVisible: false,
      lastValueVisible: false, priceLineVisible: false, crosshairMarkerVisible: false,
      pointMarkersVisible: false,
    });
    chart.priceScale('finviz_events').applyOptions({ visible: false });
    const prim = new EventBadgesPrimitive();
    series.attachPrimitive(prim);
    holder[key] = series;
    holder[key + 'Chart'] = chart;
    holder[key + 'Prim'] = prim;
  }
  series.setData((candles || []).filter(c => c && c.time != null).map(c => ({ time: c.time, value: 0 })));
  return series;
}

function setEventStrip(holder, key, items) {
  holder?.[key + 'Prim']?.setItems(items);
}

function eventStripHasEarnings(markers) {
  return (markers || []).some(m => m && m.text === 'E');
}

// Badge farby: E zelená/červená podľa beat/miss (sivomodrá nadchádzajúce),
// R neutrálna, D zelenkavá — výplň odznaku, písmeno je tmavé.
function eventStripMarker(marker) {
  return { id: marker.id, time: marker.time, text: marker.text, color: marker.color };
}

function clearEventStrip(holder, key) {
  setEventStrip(holder, key, []);
}

function applyChartEventMarkers(id, symbol, r, candles) {
  if (!r.indicators?.events || !r.candleSeries || !candles?.length) return;
  const interval = document.getElementById(id)?.querySelector('.interval-sel')?.value;
  r._markerMeta ||= {};
  for (const key of Object.keys(r._markerMeta)) if (key.startsWith(`finviz:${symbol}:`)) delete r._markerMeta[key];
  r._eventMarkersList = (r._chartEvents || []).map(event => {
    const time = resolveMarkerTime({ openDate: event.date }, candles, interval);
    if (!time) return null;
    const markerId = `finviz:${symbol}:${event.id}`;
    r._markerMeta[markerId] = { html: chartEventTooltip(event) };
    const estimate = Number(event.eps_estimate), actual = Number(event.eps_actual);
    const color = event.type === 'E' && !event.upcoming && Number.isFinite(actual) && Number.isFinite(estimate)
      ? (actual >= estimate ? CHART_COLORS.up : CHART_COLORS.down)
      : event.type === 'D' ? CHART_COLORS.up : CHART_COLORS.neutral;
    return eventStripMarker({ id: markerId, time, color, text: event.type });
  }).filter(Boolean);
  const strip = eventStripSeries(r.mainChart, r, '_eventStrip', candles);
  if (strip) setEventStrip(r, '_eventStrip', r._eventMarkersList);
  setSeriesMarkers(r.candleSeries, combinedChartMarkers(r));
}

async function loadChartEvents(id, symbol, r, candles) {
  if (!r.indicators?.events || !symbol || !candles?.length) return;
  const isCurrent = () => registry[id] === r &&
    document.getElementById(id)?.querySelector('.p-sym')?.value?.trim()?.toUpperCase() === symbol;
  try {
    const response = await fetch(`${API}/api/chart-events/${encodeURIComponent(symbol)}`, { signal: r.panelAbortController?.signal });
    if (!isCurrent()) return;
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const payload = await response.json();
    if (!isCurrent()) return;
    r._chartEvents = Array.isArray(payload.events) ? payload.events : [];
    r._chartEventsFetchedFor = symbol;
    const button = document.getElementById(`ind-${id}-events`);
    if (button && payload.stale) button.title = payload.reason || 'Teraz sa nepodarilo obnoviť udalosti; zobrazené uložené dáta.';
    applyChartEventMarkers(id, symbol, r, candles);
  } catch (error) {
    if (!isCurrent() || error.name === 'AbortError') return;
    const button = document.getElementById(`ind-${id}-events`);
    if (button) button.title = 'Udalosti sa teraz nepodarilo načítať; skúste to znova neskôr.';
    console.warn('chart events failed:', error);
  }
}

function attachMarkerTooltip(chart, container, getMarkerMeta) {
  if (!chart || !container) return;
  if (getComputedStyle(container).position === 'static') container.style.position = 'relative';
  let tip = container.querySelector('.pc-marker-tip');
  if (!tip) {
    tip = document.createElement('div');
    tip.className = 'pc-marker-tip';
    tip.style.display = 'none';
    container.appendChild(tip);
  }
  chart.subscribeCrosshairMove(param => {
    const objectId = param?.hoveredInfo?.objectId ?? param?.hoveredObjectId;
    const meta = objectId != null ? getMarkerMeta(String(objectId)) : null;
    if (!meta || !param.point) { tip.style.display = 'none'; return; }
    tip.innerHTML = meta.html;
    tip.style.display = 'block';
    const pad = 12;
    let x = param.point.x + pad, y = param.point.y + pad;
    if (x + tip.offsetWidth > container.clientWidth) x = param.point.x - tip.offsetWidth - pad;
    if (y + tip.offsetHeight > container.clientHeight) y = param.point.y - tip.offsetHeight - pad;
    tip.style.left = Math.max(0, x) + 'px';
    tip.style.top = Math.max(0, y) + 'px';
  });
}

const CHART_RIGHT_SCALE_WIDTH = 64;

function makeChart(container, height, opts={}) {
  const t = getChartTheme();
  return LightweightCharts.createChart(container, {
    width:container.clientWidth, height,
    layout:{ background:{type:'solid',color:t.bg}, textColor:t.text, attributionLogo:false },
    grid:{ vertLines:{color:t.grid}, horzLines:{color:t.grid} },
    crosshair:{ mode:LightweightCharts.CrosshairMode.MagnetOHLC, vertLine:{color:t.crosshair,labelBackgroundColor:t.crosshairLbl}, horzLine:{color:t.crosshair,labelBackgroundColor:t.crosshairLbl} },
    rightPriceScale:{ borderColor:t.border, minimumWidth: CHART_RIGHT_SCALE_WIDTH },
    timeScale:{ borderColor:t.border, timeVisible:true, secondsVisible:false, visible:opts.timeVisible!==false },
    handleScroll:true, handleScale:true,
  });
}

// ── LAZY INIT SUB-CHARTS ──────────────────────────────────────────────────────
function ensureRsiChart(id, r) {
  if (r.rsiChart) return;
  const cont = document.getElementById('sub-rsi-' + id);
  r.rsiChart = makeChart(cont, 80, { timeVisible:false });
  r.rsiLine  = r.rsiChart.addSeries(LightweightCharts.LineSeries, { color:'#f0b030', lineWidth:1, priceScaleId:'right' });
  r.rsiOB    = r.rsiChart.addSeries(LightweightCharts.LineSeries, { color:'#ff456044', lineWidth:1, lineStyle:2, priceScaleId:'right' });
  r.rsiOS    = r.rsiChart.addSeries(LightweightCharts.LineSeries, { color:'#00c99a44', lineWidth:1, lineStyle:2, priceScaleId:'right' });
  r.rsiChart.priceScale('right').applyOptions({ scaleMargins:{top:0.1,bottom:0.1} });
  r.syncFrom(r.mainChart, [r.rsiChart]);
  r.syncFrom(r.rsiChart,  [r.mainChart]);
  if (r.adxChart) { r.syncFrom(r.rsiChart,[r.adxChart]); r.syncFrom(r.adxChart,[r.rsiChart]); }
  if (r.ippChart) { r.syncFrom(r.rsiChart,[r.ippChart]); r.syncFrom(r.ippChart,[r.rsiChart]); }
  if (r.consensusChart) { r.syncFrom(r.rsiChart,[r.consensusChart]); r.syncFrom(r.consensusChart,[r.rsiChart]); }
}
function ensureAdxChart(id, r) {
  if (r.adxChart) return;
  const cont = document.getElementById('sub-adx-' + id);
  r.adxChart = makeChart(cont, 80, { timeVisible:false });
  r.adxLine  = r.adxChart.addSeries(LightweightCharts.LineSeries, { color:'#ff8c42', lineWidth:2, priceScaleId:'right' });
  r.diPLine  = r.adxChart.addSeries(LightweightCharts.LineSeries, { color:'#00c99a', lineWidth:1, lineStyle:2, priceScaleId:'right' });
  r.diMLine  = r.adxChart.addSeries(LightweightCharts.LineSeries, { color:'#ff4560', lineWidth:1, lineStyle:2, priceScaleId:'right' });
  r.adxThr   = r.adxChart.addSeries(LightweightCharts.LineSeries, { color:'#ffffff22', lineWidth:1, lineStyle:2, priceScaleId:'right' });
  r.adxChart.priceScale('right').applyOptions({ scaleMargins:{top:0.1,bottom:0.1} });
  r.syncFrom(r.mainChart, [r.adxChart]);
  r.syncFrom(r.adxChart,  [r.mainChart]);
  if (r.rsiChart) { r.syncFrom(r.rsiChart,[r.adxChart]); r.syncFrom(r.adxChart,[r.rsiChart]); }
  if (r.ippChart) { r.syncFrom(r.adxChart,[r.ippChart]); r.syncFrom(r.ippChart,[r.adxChart]); }
  if (r.consensusChart) { r.syncFrom(r.adxChart,[r.consensusChart]); r.syncFrom(r.consensusChart,[r.adxChart]); }
}

function ensureMacdChart(id, r) {
  if (r.macdChart) return;
  const cont = document.getElementById('sub-macd-' + id);
  r.macdChart     = makeChart(cont, 80, { timeVisible:false });
  r.macdLine      = r.macdChart.addSeries(LightweightCharts.LineSeries, { color:'#00d4d4', lineWidth:1, priceScaleId:'right' });
  r.macdSignal    = r.macdChart.addSeries(LightweightCharts.LineSeries, { color:'#ff8c42', lineWidth:1, priceScaleId:'right' });
  r.macdHist      = r.macdChart.addSeries(LightweightCharts.HistogramSeries, { priceScaleId:'right', color:'#00c99a66' });
  r.macdChart.priceScale('right').applyOptions({ scaleMargins:{top:0.1,bottom:0.1} });
  r.syncFrom(r.mainChart, [r.macdChart]);
  r.syncFrom(r.macdChart,  [r.mainChart]);
  if (r.rsiChart) { r.syncFrom(r.macdChart,[r.rsiChart]); r.syncFrom(r.rsiChart,[r.macdChart]); }
  if (r.adxChart) { r.syncFrom(r.macdChart,[r.adxChart]); r.syncFrom(r.adxChart,[r.macdChart]); }
  if (r.ippChart) { r.syncFrom(r.macdChart,[r.ippChart]); r.syncFrom(r.ippChart,[r.macdChart]); }
  if (r.consensusChart) { r.syncFrom(r.macdChart,[r.consensusChart]); r.syncFrom(r.consensusChart,[r.macdChart]); }
}

function ensureIppChart(id, r) {
  if (r.ippChart) return;
  r.ippChart = makeChart(document.getElementById('sub-ipp-' + id), 80, { timeVisible:false });
  r.ippLine = r.ippChart.addSeries(LightweightCharts.LineSeries, {
    color:'#a070ff', lineWidth:2, priceLineVisible:false,
    autoscaleInfoProvider: () => ({ priceRange:{ minValue:-100, maxValue:100 } }),
  });
  r.ippLine.createPriceLine({ price:0, color:'#88888888', lineWidth:1,
    lineStyle:2, axisLabelVisible:false, title:'' });
  r.ippChart.priceScale('right').applyOptions({ scaleMargins:{top:0.1,bottom:0.1} });
  for (const chart of [r.mainChart, r.rsiChart, r.adxChart, r.macdChart, r.consensusChart]) {
    if (chart) { r.syncFrom(chart, [r.ippChart]); r.syncFrom(r.ippChart, [chart]); }
  }
}

function renderIpp(id, data, r) {
  ensureIppChart(id, r);
  ensureSubChartTimeAnchor(r, r.ippChart, 'ippAnchor', data);
  // Whitespace breaks the line during missing-data periods instead of bridging them.
  r.ippLine.setData(data.map(d => d.ipp == null ? {time:d.time} : {time:d.time, value:d.ipp}));
  const latest = data[data.length - 1];
  const confirmed = latest?.ipp_status === 'unconfirmed_bar'
    ? [...data].reverse().find(d => d.ipp_status && d.ipp_status !== 'unconfirmed_bar') : latest;
  const label = document.getElementById('ipp-label-' + id);
  const messages = {
    daily_only:'Len denný interval 1d', warming_up:'Nedostatok histórie (min. 43 seáns)',
    volume_missing:'Chýba platný objem', insufficient_events:'Nedostatok udalostí (min. 5)',
    unconfirmed_bar:'Čaká na uzavreté denné dáta',
  };
  if (label) {
    const value = confirmed?.ipp;
    const status = confirmed?.ipp_status;
    const retention = confirmed?.ipp_retention;
    label.textContent = `IPP ${value == null ? '—' : value.toFixed(1)} · ${confirmed?.ipp_events ?? 0} udalostí`
      + (retention == null ? '' : ` · zachovanie ${(retention * 100).toFixed(0)} %`)
      + ` · čaká ${confirmed?.ipp_pending ?? 0}`
      + (messages[status] ? ` · ${messages[status]}` : '')
      + (confirmed?.time ? ` · k ${confirmed.time}` : '');
    label.title = label.textContent + '. Index prijatia pohybu: −100 až +100. ATR 20, okno 20 dokončených udalostných seáns, vyhodnotenie po 3 seansách, pohyb ≥ 0,7 ATR. Bežné ceny aj pri HA; dnešná UTC sviečka sa nezapočítava. Experimentálny indikátor.';
  }
  alignSubChartToMain(r, r.ippChart);
}

function ensureConsensusChart(id, r) {
  if (r.consensusChart) return;
  r.consensusChart = makeChart(document.getElementById(`sub-consensus-${id}`), 68, {timeVisible:false});
  // Keep the (empty) right price scale: its fixed width is what aligns the
  // cells horizontally with the candles of the main chart.
  r.consensusChart.applyOptions({grid:{vertLines:{visible:false},horzLines:{visible:false}}, crosshair:{horzLine:{visible:false,labelVisible:false},vertLine:{visible:true,labelVisible:false}}});
  const keys = ['rsi','stoch','macd','ichi'];
  r.consensusBars = keys.map((key, index) => {
    const scale = `cs_${key}`;
    const series = r.consensusChart.addSeries(LightweightCharts.HistogramSeries,{priceScaleId:scale,priceLineVisible:false,lastValueVisible:false,base:0});
    // An overlay scale exists only once a series uses it — options set earlier are lost.
    r.consensusChart.priceScale(scale).applyOptions({scaleMargins:{top:0.27+index*0.18,bottom:(3-index)*0.18+0.02}});
    return series;
  });
  // Full-domain anchor with a VALUE on every candle (LWC ignores whitespace-only
  // series for the bar-index domain, see CLAUDE.md pitfall -4); otherwise the
  // strip would start at the first warmed-up state and sit shifted to the left.
  r.consensusDomain = r.consensusChart.addSeries(LightweightCharts.HistogramSeries,{priceScaleId:'cs_domain',priceLineVisible:false,lastValueVisible:false,color:'rgba(0,0,0,0)'});
  attachConsensusTooltip(r.consensusChart, document.getElementById(`sub-consensus-${id}`), time => r.consensusByTime?.get(time), () => r.consensusParams || consensusSettings);
  for (const chart of [r.mainChart,r.rsiChart,r.adxChart,r.macdChart,r.ippChart]) if(chart){r.syncFrom(chart,[r.consensusChart]);r.syncFrom(r.consensusChart,[chart]);}
}

function renderConsensus(id, data, r) {
  r.consensusParams = r.consensusParams || consensusSettings;
  ensureConsensusChart(id,r);
  ensureSubChartTimeAnchor(r,r.consensusChart,'consensusAnchor',data);
  const style=getComputedStyle(document.documentElement);
  const up=style.getPropertyValue('--up').trim() || '#00c99a';
  const down=style.getPropertyValue('--down').trim() || '#ff4560';
  const colors={1:up,'-1':down,0:'rgba(128,128,128,0.55)'};
  ['rsi','stoch','macd','ichi'].forEach((key,i)=>r.consensusBars[i].setData(data.filter(d=>d[`cs_${key}`]===-1||d[`cs_${key}`]===0||d[`cs_${key}`]===1).map(d=>({time:d.time,value:1,color:colors[d[`cs_${key}`]]}))));
  r.consensusDomain?.setData(data.map(d=>({time:d.time,value:0})));
  r.consensusByTime = new Map(data.map(d=>[d.time,d]));
  const latest=data[data.length-1]||{};
  const summary=consensusSummary(latest,r.consensusParams);
  const label=document.getElementById(`consensus-label-${id}`);
  if(label){label.textContent=summary.text;label.title=summary.title;}
  alignSubChartToMain(r,r.consensusChart);
}

// ── CREATE PANEL ──────────────────────────────────────────────────────────────
function createPanel(cfg) {
  const id = 'pnl' + (++panelSeq);
  const inds = {...(cfg.indicators || {ema:false,ichimoku:false,rsi:false,adx:false,wizard:false,ha:false,macd:false,events:false})};
  delete inds.news; // old saved layouts/presets may still carry this removed key
  const initialViewRange = cleanPanelView(cfg.view);
  // Bez uloženej výšky prevezmi tú, ktorú má mriežka teraz — inak by novo
  // otvorený graf (Top pohyby, klik z watchlistu) vytŕčal z ostatných.
  const gridHeight = parseInt(
    document.querySelector('#grid .panel .p-chart')?.style.flexBasis) || null;
  const initialChartHeight = Number.isFinite(Number(cfg.chartHeight))
    ? Math.min(600, Math.max(120, Number(cfg.chartHeight)))
    : (gridHeight ? Math.min(600, Math.max(120, gridHeight)) : null);
  // Dock má vlastný kontajner a jediný panel — preusporiadanie tam nedáva zmysel.
  const inGrid = !cfg.container || cfg.container === 'grid';
  const haButton = `<button class="p-btn-ha${inds.ha?' active':''}" id="ha-${id}" onclick="event.stopPropagation();toggleHA('${id}')" title="Heikin Ashi">HA</button>`;
  const panel = document.createElement('div');
  panel.className = 'panel'; panel.id = id;
  panel.innerHTML = `
    <div class="p-controls" onclick="setActivePanel('${id}')">
      ${inGrid ? `<span class="p-drag-handle" id="dh-${id}" title="Potiahnite pre zmenu poradia grafov">⠿</span>` : ''}
      <input class="p-sym" value="${cfg.symbol}" placeholder="Hľadaj…"
             oninput="onSymInput(event)"
             onkeydown="onSymKeydown(event,'${id}')"
             onfocus="setActivePanel('${id}');if(this.value.length>1){ddTarget=this;doSearch(this.value);}">
      <select class="p-sel interval-sel" onchange="loadChart('${id}')">${intervalOpts(cfg.interval)}</select>
      <button class="p-btn-load" id="btn-${id}" onclick="event.stopPropagation();loadChart('${id}')">⟳</button>
      ${inGrid ? '' : haButton}
      <button class="p-btn-events" id="trade-history-${id}" onclick="event.stopPropagation();toggleTradeHistory('${id}')" title="História uzavretých obchodov (len weekly)" hidden>○ HISTÓRIA</button>
      <a id="trade-btn-${id}" href="#" target="_blank" rel="noopener"
        onclick="event.stopPropagation()"
        style="font-family:var(--font-mono);font-size:10px;font-weight:700;padding:2px 7px;
          border-radius:3px;border:1px solid var(--border2);background:transparent;
          color:var(--muted);text-decoration:none;display:none;"
        onmouseover="this.style.borderColor='var(--green)';this.style.color='var(--green)'"
        onmouseout="this.style.borderColor='var(--border2)';this.style.color='var(--muted)'">Trade ↗</a>
      ${watchlistButtonHtml(cfg.symbol, 'chart-wl-btn')}
      <button class="p-btn-an" title="Otvoriť v Analytike" onclick="event.stopPropagation();openPanelInAnalytika('${id}')">🔬</button>
      ${inGrid ? `<button class="p-btn-max" id="max-${id}" title="Maximalizovať" onclick="event.stopPropagation();toggleMaximizePanel('${id}')">⛶</button>` : ''}
      <button class="p-btn-rm" onclick="event.stopPropagation();removePanel('${id}')">✕</button>
    </div>
    <div class="p-inds${inGrid ? ' p-inds-compact' : ''}" onclick="setActivePanel('${id}')">
      ${inGrid ? `<select class="p-ind-add ind-btn" aria-label="Pridať indikátor" onchange="togglePanelIndicator('${id}', this.value)"></select>${haButton}` : ''}
      <button id="ind-${id}-events" class="ind-btn${inds.events?' active-events':''}" onclick="toggleIndicator('${id}','events')" title="Finviz: výsledky, ratingy, dividendy a splity">UDALOSTI</button>
      <span class="ema-indicator-wrap">
        <button id="ind-${id}-ema" class="ind-btn${inds.ema ?' active-ema':''}" onclick="toggleIndicator('${id}','ema')">EMA</button>
        <span class="ema-hover-card">
          <span><i style="background:#a070ff"></i>EMA 20</span>
          <span><i style="background:#4a9eff"></i>EMA 50</span>
          <span><i style="background:#ff8c42"></i>EMA 200</span>
        </span>
      </span>
      <button id="ind-${id}-ichimoku" class="ind-btn${inds.ichimoku ?' active-ichimoku':''}" onclick="toggleIndicator('${id}','ichimoku')">ICHIMOKU</button>
      <button id="ind-${id}-rsi"      class="ind-btn${inds.rsi      ?' active-rsi':''}"      onclick="toggleIndicator('${id}','rsi')">RSI</button>
      <button id="ind-${id}-adx"      class="ind-btn${inds.adx      ?' active-adx':''}"      onclick="toggleIndicator('${id}','adx')">ADX</button>
      <button id="ind-${id}-macd"     class="ind-btn${inds.macd     ?' active-macd':''}"     onclick="toggleIndicator('${id}','macd')">MACD</button>
      <button id="ind-${id}-ipp" class="ind-btn${inds.ipp ?' active-ipp':''}" onclick="toggleIndicator('${id}','ipp')" title="Index prijatia pohybu · denný interval · experimentálny">IPP</button>
      <button id="ind-${id}-consensus" class="ind-btn${inds.consensus?' active-consensus':''}" onclick="toggleIndicator('${id}','consensus')" title="Čítacia pomôcka, nie signál">ZHODA</button>
      ${inGrid ? '' : '<div style="width:1px;height:14px;background:var(--border2);margin:0 2px;"></div>'}
      <button id="wiz-btn-${id}" class="ind-btn${inds.wizard?' active-adx':''}" style="${inds.wizard?'border-color:var(--blue);color:var(--blue);background:var(--blue-dim);':''}" onclick="toggleWizard('${id}')">⚡ WIZARD</button>
    </div>
    <div class="p-info" id="info-${id}" onclick="setActivePanel('${id}')"><span class="p-name">—</span></div>
    <div class="p-chart${inds.rsi||inds.adx||inds.macd||inds.ipp||inds.consensus?' with-sub':''}" id="chart-${id}" onclick="setActivePanel('${id}')">
      <div class="p-ov" id="ov-${id}">Načítava sa…</div>
    </div>
    <div class="p-sub consensus-strip${inds.consensus?'':' hidden'}" id="sub-consensus-${id}" style="height:68px;flex-shrink:0;" onclick="setActivePanel('${id}')"><div class="consensus-summary" id="consensus-label-${id}"></div><div class="consensus-captions"><span>RSI</span><span>Stoch</span><span>MACD</span><span>Ichi</span></div></div>
    <div class="p-sub${inds.rsi?'':' hidden'}" id="sub-rsi-${id}" style="height:80px;" onclick="setActivePanel('${id}')">
      <div class="p-sub-label" style="color:var(--yellow)">RSI 14</div>
    </div>
    <div class="p-sub${inds.adx?'':' hidden'}" id="sub-adx-${id}" style="height:80px;" onclick="setActivePanel('${id}')">
      <div class="p-sub-label" style="color:var(--orange)">ADX 14</div>
    </div>
    <div class="p-sub${inds.macd?'':' hidden'}" id="sub-macd-${id}" style="height:80px;" onclick="setActivePanel('${id}')">
      <div class="p-sub-label" style="color:#00d4d4">MACD 12/26/9</div>
    </div>
    <div class="p-sub${inds.ipp?'':' hidden'}" id="sub-ipp-${id}" style="height:80px;flex-shrink:0;" onclick="setActivePanel('${id}')">
      <div class="p-sub-label" id="ipp-label-${id}" style="color:#a070ff">IPP · Načítava sa…</div>
    </div>
    <div class="p-wizard${inds.wizard?'':' hidden'}" id="wizard-${id}">
      <div class="wizard-empty">Načítava…</div>
    </div>
    <div class="p-resize-handle" id="rh-${id}" title="Potiahnite pre zmenu výšky grafu"></div>
  `;
  document.getElementById(cfg.container || 'grid').appendChild(panel);
  // Nespúšťaj vlastné menu nad textovým poľom/selectom — nech ostane natívne
  // kopírovanie/vkladanie funkčné pri hľadaní tickeru.
  panel.addEventListener('contextmenu', (e) => {
    if (e.target.closest('.p-sym, .p-sel, select, input')) return;
    onChartPanelContextMenu(e, id);
  });
  applyChartPortfolioFlag(id);
  ensureHoldingsForChartFlags();

  const mainCont  = document.getElementById('chart-' + id);
  // Výška grafu = flex-basis; graf rastie a vypĺňa všetok voľný priestor panela
  if (initialChartHeight) mainCont.style.flexBasis = initialChartHeight + 'px';
  const mainChart = makeChart(mainCont, initialChartHeight || 240);
  // Panel mohol byť vytvorený so skrytým/neusadeným layoutom (šírka 0) — LWC potom
  // nevykreslí nič, kým nepríde resize. Retry kým sa šírka neusadí.
  if (mainCont.clientWidth === 0) {
    let _tries = 25;
    const _fixW = () => {
      const w = mainCont.clientWidth;
      if (w > 0) mainChart.applyOptions({ width: w });
      else if (--_tries > 0) setTimeout(_fixW, 120);
    };
    setTimeout(_fixW, 120);
  }
  const candleSeries = mainChart.addSeries(LightweightCharts.CandlestickSeries, { upColor:'#00c99a', downColor:'#ff4560', borderVisible:false, wickUpColor:'#00c99a', wickDownColor:'#ff4560' });
  const volSeries    = mainChart.addSeries(LightweightCharts.HistogramSeries, { color:'#00c99a22', priceFormat:{type:'volume'}, priceScaleId:'vol' });
  mainChart.priceScale('vol').applyOptions({ scaleMargins:{top:0.85,bottom:0} });

  // Zdieľaný flag proti spätnej slučke: charty sú prepojené obojsmerne v mesh
  // (main↔rsi↔adx↔macd). Bez neho každé setVisibleLogicalRange refire-ne
  // protistranu a pri určitom zoome sa rozsahy rozkmitajú → graf skáče doprava.
  let _syncingScales = false;
  function syncFrom(sourceChart, targetCharts) {
    sourceChart.timeScale().subscribeVisibleLogicalRangeChange(range => {
      if (_syncingScales || !range) return;
      _syncingScales = true;
      try {
        targetCharts.forEach(tc => { try { tc.timeScale().setVisibleLogicalRange(range); } catch(e){} });
      } finally {
        _syncingScales = false;
      }
    });
  }

  // RO: šírka panela + výška grafu (auto-fill po skrytí subpanelu/wizardu).
  // Drží LWC canvasy (main výška+šírka, subpanely šírka) a kumo canvas v sync.
  let _roRaf = null;
  const ro = new ResizeObserver(() => {
    if (_roRaf) return;
    _roRaf = requestAnimationFrame(() => {
      _roRaf = null;
      const reg = registry[id];
      if (!reg) return;
      const w = mainCont.clientWidth, h = mainCont.clientHeight;
      if (!(w > 0 && h > 0)) return;
      try { reg.mainChart.applyOptions({ width: w, height: h }); } catch (e) {}
      [reg.rsiChart, reg.adxChart, reg.macdChart, reg.ippChart, reg.consensusChart].forEach(c => { try { c?.applyOptions({ width: w }); } catch (e) {} });
      // LWC dokončí interný layout až po aktuálnom frame. Kumo preto kreslíme
      // v nasledujúcom frame, keď už majú time/price súradnice finálne rozmery.
      requestAnimationFrame(() => {
        try { registry[id]?.cloudCanvasRender?.(); } catch (e) {}
      });
    });
  });
  ro.observe(panel);
  ro.observe(mainCont);

  registry[id] = {
    mainChart, candleSeries, volSeries,
    rsiChart:null, rsiLine:null, rsiOB:null, rsiOS:null,
    adxChart:null, adxLine:null, diPLine:null, diMLine:null, adxThr:null,
    macdChart:null, macdLine:null, macdSignal:null, macdHist:null,
    ippChart:null, ippLine:null, ippAnchor:null,
    consensusChart:null, consensusBars:null, consensusAnchor:null, consensusDomain:null,
    syncFrom, overlaySeries:{}, indicators:{...inds, ipp:!!inds.ipp}, ro,
    viewRange: initialViewRange,
    suppressViewSave: false,
    // Prepne sa až na skutočný vstup používateľa (koliesko/ťah v grafe) —
    // dovtedy sa zmeny rozsahu z knižnice do layoutu neukladajú.
    userAdjustedView: false,
    viewSaveTimer: null,
    lastWizardData: null, avgPriceLine: null, entryPriceLines: [], orderPriceLines: [], etoroPct: null,
    abortController: null, panelAbortController: new AbortController(), loadSeq: 0,
    _rawChartData: [], hasMoreHistory: false, historyLoading: false,
    _markerMeta: {},
    _eventMarkersList: [], _chartEventsFetchedFor: null,
    moverChangePct: Number.isFinite(Number(cfg.moverChangePct)) ? Number(cfg.moverChangePct) : null,
    moverLastPrice: Number.isFinite(Number(cfg.moverLastPrice)) ? Number(cfg.moverLastPrice) : null,
    moverPriceSource: cfg.moverPriceSource || null,
  };
  syncPanelIndicatorControls(id);
  attachMarkerTooltip(mainChart, mainCont, objectId => registry[id]?._markerMeta?.[objectId]);

  // Zoom/posun sa ukladá LEN keď ho vyvolal používateľ. Knižnica emituje zmenu
  // viditeľného rozsahu aj pri setData a pri dosadení šírky kontajnera — a ten
  // "default" pohľad (odvodený od šírky a barSpacing) predtým prepísal uložené
  // priblíženie a saveLayout ho o 350 ms zvečnil. Prejavovalo sa to tak, že po
  // reloade mali všetky panely ten istý rozsah namiesto vlastného zoomu.
  // Capture fáza je nutná: knižnica spracuje gesto na canvase a zmenu rozsahu
  // vyšle synchrónne EŠTE PREDTÝM, než by udalosť prebublala sem — v bubble
  // fáze by sa príznak nastavil až po tom evente a prvé priblíženie by sa
  // neuložilo (uložilo by sa až to druhé).
  // On the whole PANEL, not only the main chart: zooming with the wheel over
  // the ZHODA strip or an RSI/MACD sub-chart moves the main chart through the
  // sync, and before 2026-10-23 such a zoom was shown but never saved.
  // The zoom is saved only right after a real gesture: overlay rebuilds, silent
  // refreshes and sub-chart syncs also move the range (asynchronously, after
  // suppressViewSave already expired) and used to overwrite the user's zoom
  // with the full range on every reload.
  const markGesture = () => {
    const reg = registry[id];
    if (reg) { reg.userAdjustedView = true; reg.userGestureAt = Date.now(); }
  };
  ['wheel', 'mousedown', 'touchstart', 'touchmove'].forEach(ev =>
    panel.addEventListener(ev, markGesture, { passive: true, capture: true }));
  panel.addEventListener('mousemove', e => { if (e.buttons) markGesture(); }, { passive: true, capture: true });

  mainChart.timeScale().subscribeVisibleLogicalRangeChange(range => {
    const reg = registry[id];
    if (!reg || reg.suppressViewSave || !range) return;
    const from = Number(range.from), to = Number(range.to);
    if (!Number.isFinite(from) || !Number.isFinite(to)) return;
    if (reg.userAdjustedView && Date.now() - (reg.userGestureAt || 0) < 1500) {
      reg.viewRange = panelViewFromRange(reg, from, to) || reg.viewRange;
      clearTimeout(reg.viewSaveTimer);
      reg.viewSaveTimer = setTimeout(saveLayout, 350);
    }
    if (from < 20 && reg.hasMoreHistory && !reg.historyLoading) {
      loadOlderChartData(id);
    }
  });

  // Aplikuj tag
  const symTag = (cfg.symbol || '').toUpperCase();
  if (symTag) applyTagToPanel(id, getTag(symTag));

  // ── Panel resize ──
  const rhEl = document.getElementById('rh-' + id);
  if (rhEl) {
    let _startY, _startH;
    const MIN_H = 120, MAX_H = 600;
    rhEl.addEventListener('mousedown', function(e) {
      e.preventDefault(); e.stopPropagation();
      _startY = e.clientY;
      _startH = document.getElementById('chart-' + id).offsetHeight;
      document.body.style.cursor = 'row-resize';
      document.body.style.userSelect = 'none';
      function onMove(e) {
        const newH = Math.min(MAX_H, Math.max(MIN_H, _startH + e.clientY - _startY));
        // V mriežke sa výška nastavuje VŠETKÝM grafom naraz — mriežka s rôzne
        // vysokými panelmi pôsobí rozbito a používateľ ju aj tak zakaždým
        // dorovnával ručne. Mimo mriežky (dock pri Portfóliu, `#dock-grid`) je
        // panel sám, takže sa mení len on; zacielenie musí ísť cez jeho vlastný
        // kontajner, inak sa dock nezväčší vôbec.
        const self = document.getElementById(id);
        const parent = self?.parentElement;
        const panels = parent?.id === 'grid'
          ? [...parent.querySelectorAll(':scope > .panel')]
              .filter(p => !p.id.startsWith('port-panel-'))
          : (self ? [self] : []);
        panels.forEach(p => {
          const el = p.querySelector('.p-chart');
          if (el) el.style.flexBasis = newH + 'px';
        });
        requestAnimationFrame(() => requestAnimationFrame(() => {
          panels.forEach(p => registry[p.id]?.cloudCanvasRender?.());
        }));
      }
      function onUp() {
        document.body.style.cursor = ''; document.body.style.userSelect = '';
        const h = document.getElementById('chart-' + id)?.offsetHeight;
        if (h) saveLayout();
        document.removeEventListener('mousemove', onMove);
        document.removeEventListener('mouseup', onUp);
      }
      document.addEventListener('mousemove', onMove);
      document.addEventListener('mouseup', onUp);
    });
  }

  const dhEl = document.getElementById('dh-' + id);
  if (dhEl) attachPanelDrag(dhEl, panel);

  return id;
}

// ── PANEL REORDER (drag & drop) ──────────────────────────────────────────────
// Poradie panelov JE poradie v DOM-e — getCurrentConfig() ich číta cez
// querySelectorAll('.panel'), takže presun uzla stačí doplniť o saveLayout()
// a poradie sa uloží aj do presetov. Presúva sa `insertBefore`, čo uzol
// ZACHOVÁ — canvas grafu aj záznam v registry prežijú, žiadny refetch ani
// prekreslenie. (Prestavba mriežky cez innerHTML by naopak zničila všetky
// grafy, preto sa tu s DOM-om narába takto opatrne.)
function attachPanelDrag(handle, panel) {
  handle.addEventListener('mousedown', function(e) {
    if (e.button !== 0) return;
    const grid = panel.parentElement;
    if (!grid) return;
    e.preventDefault(); e.stopPropagation();

    panel.classList.add('panel-dragging');
    document.body.style.cursor = 'grabbing';
    document.body.style.userSelect = 'none';
    let moved = false;

    function onMove(ev) {
      moved = true;
      // elementFromPoint vracia najvrchnejší prvok — vystúp na jeho panel.
      const over = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('.panel');
      // Cieľ musí byť súrodenec v tej istej mriežke; nad vlastným panelom
      // nerobíme nič, čo zároveň tlmí oscilovanie po presune (po vsunutí
      // ostáva kurzor typicky nad ťahaným panelom).
      if (!over || over === panel || over.parentElement !== grid) return;
      const rect = over.getBoundingClientRect();
      const before = ev.clientX < rect.left + rect.width / 2;
      const ref = before ? over : over.nextSibling;
      if (ref === panel) return;   // už je na tom mieste
      grid.insertBefore(panel, ref);
    }

    function onUp() {
      panel.classList.remove('panel-dragging');
      document.body.style.cursor = ''; document.body.style.userSelect = '';
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
      if (moved) saveLayout();
    }

    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  });
}

// ── CLOUD CANVAS ─────────────────────────────────────────────────────────────
function drawCloudCanvas(id, r) {
  document.getElementById('cloud-canvas-' + id)?.remove();
  // r.mainChart pretrváva medzi reloadmi/indicator togglami — starý render
  // handler (ak existuje z predošlého drawCloudCanvas volania) treba odhlásiť,
  // inak sa pri každom Ichimoku re-toggle hromadí ďalší subscriber na to isté.
  if (r.cloudCanvasRender) {
    try { r.mainChart.timeScale().unsubscribeVisibleTimeRangeChange(r.cloudCanvasRender); } catch(e) {}
    r.cloudCanvasRender = null;
  }
  const chartEl = document.getElementById('chart-' + id);
  if (!chartEl || !r.cloudData?.length) return;

  const canvas = document.createElement('canvas');
  canvas.id = 'cloud-canvas-' + id;
  canvas.style.cssText = 'position:absolute;top:0;left:0;pointer-events:none;z-index:2;';
  chartEl.appendChild(canvas);

  function render() {
    const w = chartEl.clientWidth, h = chartEl.clientHeight;
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, w, h);
    // applyOverlays() nulls cloudData before rebuilding the series; a range
    // change fired in that window (HA toggle) must not crash the whole load.
    if (!r.cloudData?.length) return;

    const pts = r.cloudData.map(d => {
      try {
        const x  = r.mainChart.timeScale().timeToCoordinate(d.time);
        const yA = r.candleSeries.priceToCoordinate(d.span_a);
        const yB = r.candleSeries.priceToCoordinate(d.span_b);
        if (x == null || yA == null || yB == null) return null;
        return { x, yA, yB };
      } catch(e) { return null; }
    }).filter(Boolean);

    if (pts.length < 2) return;

    // Vykresli segmenty — bull kde yA<=yB (spanA>=spanB, os Y invertovaná)
    let i = 0;
    while (i < pts.length) {
      const isBull = pts[i].yA <= pts[i].yB;
      let j = i + 1;
      while (j < pts.length && (pts[j].yA <= pts[j].yB) === isBull) j++;
      const seg = pts.slice(i, j);
      if (seg.length >= 2) {
        ctx.beginPath();
        ctx.moveTo(seg[0].x, seg[0].yA);
        for (let k = 1; k < seg.length; k++) ctx.lineTo(seg[k].x, seg[k].yA);
        for (let k = seg.length - 1; k >= 0; k--) ctx.lineTo(seg[k].x, seg[k].yB);
        ctx.closePath();
        ctx.fillStyle = isBull ? 'rgba(45,158,107,0.3)' : 'rgba(192,57,43,0.3)';
        ctx.fill();
      }
      i = j;
    }
  }

  render();
  r.mainChart.timeScale().subscribeVisibleTimeRangeChange(render);
  r.cloudCanvasRender = render;
}

// ── APPLY INDICATORS ──────────────────────────────────────────────────────────
function toLineData(dataArr, field) {
  return dataArr.filter(d => d[field] != null).map(d => ({ time:d.time, value:d[field] }));
}

function ensureSubChartTimeAnchor(r, chart, key, dataArr) {
  if (!chart || !Array.isArray(dataArr)) return;
  if (!r[key]) {
    r[key] = chart.addSeries(LightweightCharts.LineSeries, {
      color: 'rgba(0,0,0,0)',
      lineWidth: 0,
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false,
    });
  }
  // Whitespace points force the subchart to share the same logical time index
  // as the main candle chart even when the indicator starts after its warmup.
  r[key].setData(dataArr.map(d => ({ time: d.time })));
}

function alignSubChartToMain(r, chart) {
  if (!r?.mainChart || !chart) return;
  const range = r.mainChart.timeScale().getVisibleLogicalRange();
  if (range) {
    try { chart.timeScale().setVisibleLogicalRange(range); } catch(e) {}
  }
}

function applyOverlays(id, data, r) {
  const mc = r.mainChart;

  // EMA
  const emaActive = r.indicators.ema;
  ['ema20','ema50','ema200'].forEach(key => {
    if (r.overlaySeries[key]) { try { mc.removeSeries(r.overlaySeries[key]); } catch(e){} delete r.overlaySeries[key]; }
  });
  if (emaActive) {
    const EMA_STYLES = { ema20:{color:'#a070ff',lineWidth:1}, ema50:{color:'#4a9eff',lineWidth:1}, ema200:{color:'#ff8c42',lineWidth:1} };
    ['ema20','ema50','ema200'].forEach(key => {
      const s = mc.addSeries(LightweightCharts.LineSeries, {...EMA_STYLES[key], lastValueVisible:false, priceLineVisible:false});
      s.setData(toLineData(data, key));
      r.overlaySeries[key] = s;
    });
  }



  // Ichimoku
  const ichiKeys = ['tenkan','kijun','chikou','cloud0','cloud1','cloud2','cloud3']; // chikou=null, skip
  ichiKeys.forEach(key => {
    if (r.overlaySeries[key]) { try { mc.removeSeries(r.overlaySeries[key]); } catch(e){} delete r.overlaySeries[key]; }
  });
  // Odstráň cloud canvas
  document.getElementById('cloud-canvas-' + id)?.remove();
  if (r.cloudCanvasRender) {
    try { mc.timeScale().unsubscribeVisibleTimeRangeChange(r.cloudCanvasRender); } catch(e) {}
    r.cloudCanvasRender = null;
  }
  r.cloudData = null;
  if (r.indicators.ichimoku) {
    const OPT = { lastValueVisible:false, priceLineVisible:false };
    // Tenkan — oranžová, Kijun — šedá
    const tenS = mc.addSeries(LightweightCharts.LineSeries, {color:'#ff8c4299', lineWidth:1, ...OPT});
    tenS.setData(toLineData(data,'tenkan')); r.overlaySeries['tenkan']=tenS;
    const kijS = mc.addSeries(LightweightCharts.LineSeries, {color:'#ffffff55', lineWidth:1, ...OPT});
    kijS.setData(toLineData(data,'kijun')); r.overlaySeries['kijun']=kijS;
    r.overlaySeries['chikou'] = null;

    // Span A (zelená prerušovaná) + Span B (červená prerušovaná) + canvas výplň medzi nimi
    const allCloud = mergeChartRows(
      data.filter(d => d.span_a != null && d.span_b != null),
      (r.ichimokuFuture || []).filter(d => d.span_a != null && d.span_b != null),
    );
    const sAB  = mc.addSeries(LightweightCharts.LineSeries, {color:'#2d9e6b', lineWidth:1, lineStyle:LightweightCharts.LineStyle.Dashed, ...OPT});
    const sBB  = mc.addSeries(LightweightCharts.LineSeries, {color:'#c0392b', lineWidth:1, lineStyle:LightweightCharts.LineStyle.Dashed, ...OPT});
    const sABr = mc.addSeries(LightweightCharts.LineSeries, {color:'transparent', lineWidth:0, ...OPT});
    const sBBr = mc.addSeries(LightweightCharts.LineSeries, {color:'transparent', lineWidth:0, ...OPT});
    sAB.setData(allCloud.map(d => ({time:d.time, value:d.span_a})));
    sBB.setData(allCloud.map(d => ({time:d.time, value:d.span_b})));
    sABr.setData([]); sBBr.setData([]);
    r.overlaySeries['cloud0']=sAB; r.overlaySeries['cloud1']=sBB;
    r.overlaySeries['cloud2']=sABr; r.overlaySeries['cloud3']=sBBr;
    r.cloudData = allCloud;
    drawCloudCanvas(id, r);
  }

    // RSI
  if (r.indicators.rsi) {
    ensureRsiChart(id, r);
    ensureSubChartTimeAnchor(r, r.rsiChart, 'rsiAnchor', data);
    const rsiData = toLineData(data, 'rsi');
    r.rsiLine.setData(rsiData);
    if (rsiData.length) {
      const times = rsiData.map(d=>d.time);
      r.rsiOB.setData(times.map(t=>({time:t,value:70})));
      r.rsiOS.setData(times.map(t=>({time:t,value:30})));
    }
    alignSubChartToMain(r, r.rsiChart);
  }

  // ADX
  if (r.indicators.adx) {
    ensureAdxChart(id, r);
    ensureSubChartTimeAnchor(r, r.adxChart, 'adxAnchor', data);
    const adxData = toLineData(data, 'adx');
    r.adxLine.setData(adxData);
    r.diPLine.setData(toLineData(data,'di_plus'));
    r.diMLine.setData(toLineData(data,'di_minus'));
    if (adxData.length) r.adxThr.setData(adxData.map(d=>({time:d.time,value:25})));
    alignSubChartToMain(r, r.adxChart);
  }

  if (r.indicators.ipp) renderIpp(id, data, r);
  if (r.indicators.consensus) renderConsensus(id,data,r);

  // MACD
  if (r.indicators.macd) {
    const macdDiv = document.getElementById('sub-macd-' + id);
    if (macdDiv) macdDiv.classList.remove('hidden');
    ensureMacdChart(id, r);
    const panelEl = document.getElementById(id);
    if (panelEl && r.macdChart) {
      const w = panelEl.clientWidth;
      if (w > 0) r.macdChart.resize(w, 80);
    }
    const macdData   = toLineData(data, 'macd');
    const signalData = toLineData(data, 'macd_signal');
    const histData   = data.filter(d => d.macd_hist != null).map(d => ({
      time: d.time, value: d.macd_hist,
      color: d.macd_hist >= 0 ? '#00c99a66' : '#ff456066',
    }));
    ensureSubChartTimeAnchor(r, r.macdChart, 'macdAnchor', data);
    r.macdLine.setData(macdData);
    r.macdSignal.setData(signalData);
    r.macdHist.setData(histData);
    alignSubChartToMain(r, r.macdChart);
  }
}

// ── WIZARD ───────────────────────────────────────────────────────────────────
// Nastaví Wizard na konkrétny stav. `load:false` použije hromadné nastavenie,
// ktoré potom načíta všetky grafy naraz cez loadAll() — inak by každý panel
// spustil ešte vlastný loadChart navyše.
function setPanelWizard(id, on, { load = true } = {}) {
  const r = registry[id]; if (!r) return;
  r.indicators.wizard = !!on;
  const btn = document.getElementById(`wiz-btn-${id}`);
  const wiz = document.getElementById(`wizard-${id}`);
  if (btn) {
    btn.classList.toggle('active-adx', on);
    btn.style.borderColor = on ? 'var(--blue)' : '';
    btn.style.color = on ? 'var(--blue)' : '';
    btn.style.background = on ? 'var(--blue-dim)' : '';
  }
  wiz?.classList.toggle('hidden', !on);
  syncPanelIndicatorControls(id);
  // Wizard potrebuje širšiu sadu indikátorov, ktorú pri zatvorenom paneli
  // zámerne nepočítame.
  if (on && load) loadChart(id);
}

function toggleWizard(id) {
  const r = registry[id]; if (!r) return;
  setPanelWizard(id, !r.indicators.wizard);
  saveLayout();
}

function computeWizard(data) {
  if (!data || data.length < 3) return [];
  const last  = data[data.length - 1];
  const prev  = data[data.length - 2];
  const prev2 = data[data.length - 3];
  const signals = [];

  // ── RSI ──
  const rsi = last.rsi;
  if (rsi != null) {
    if (rsi < 30)
      signals.push({ type:'bull', icon:'🟢', tag:'RSI', text:`RSI <b>${rsi.toFixed(1)}</b> — prepredané, potenciálny vstup` });
    else if (rsi < 40)
      signals.push({ type:'warn', icon:'🟡', tag:'RSI', text:`RSI <b>${rsi.toFixed(1)}</b> — blíži sa k prepredaniu` });
    else if (rsi > 70)
      signals.push({ type:'bear', icon:'🔴', tag:'RSI', text:`RSI <b>${rsi.toFixed(1)}</b> — prekúpené, pozor na korekciu` });
    else if (rsi > 60)
      signals.push({ type:'warn', icon:'🟡', tag:'RSI', text:`RSI <b>${rsi.toFixed(1)}</b> — blíži sa k prekúpeniu` });
    else
      signals.push({ type:'neutral', icon:'⚪', tag:'RSI', text:`RSI <b>${rsi.toFixed(1)}</b> — neutrálne pásmo` });
  }

  // ── OBV ──
  const obv = last.obv, prevObv = prev.obv, prev2Obv = prev2.obv;
  if (obv != null && prevObv != null) {
    // Divergencia: cena rastie ale OBV klesá (alebo naopak)
    const priceUp  = last.close > prev.close;
    const obvUp    = obv > prevObv;
    const priceUp2 = prev.close > prev2.close;
    const obvUp2   = prevObv > prev2Obv;

    if (priceUp && !obvUp && priceUp2 && !obvUp2)
      signals.push({ type:'bear', icon:'🔴', tag:'OBV', text:`<b>Bearish divergencia OBV</b> — cena rastie ale objem klesá, slabne trend` });
    else if (!priceUp && obvUp && !priceUp2 && obvUp2)
      signals.push({ type:'bull', icon:'🟢', tag:'OBV', text:`<b>Bullish divergencia OBV</b> — cena klesá ale objem rastie, silnie záujem` });
    else if (priceUp && obvUp)
      signals.push({ type:'bull', icon:'🟢', tag:'OBV', text:`OBV potvrdzuje rast — objem podporuje cenový pohyb` });
    else if (!priceUp && !obvUp)
      signals.push({ type:'bear', icon:'🔴', tag:'OBV', text:`OBV potvrdzuje pokles — objem podporuje cenový pohyb` });
    else
      signals.push({ type:'neutral', icon:'⚪', tag:'OBV', text:`OBV neutrálny — žiadna jasná divergencia` });
  }

  // ── STOCHASTIC RSI ──
  const sk = last.stoch_k, sd = last.stoch_d;
  const psk = prev.stoch_k, psd = prev.stoch_d;
  if (sk != null && sd != null) {
    if (sk < 20 && sd < 20)
      signals.push({ type:'bull', icon:'🟢', tag:'StochRSI', text:`StochRSI <b>${sk.toFixed(1)}</b> — hlboko prepredané, potenciálny vstup` });
    else if (sk < 20)
      signals.push({ type:'bull', icon:'🟢', tag:'StochRSI', text:`StochRSI %K <b>${sk.toFixed(1)}</b> — prepredané pásmo` });
    else if (sk > 80 && sd > 80)
      signals.push({ type:'bear', icon:'🔴', tag:'StochRSI', text:`StochRSI <b>${sk.toFixed(1)}</b> — hlboko prekúpené, pozor na korekciu` });
    else if (sk > 80)
      signals.push({ type:'bear', icon:'🔴', tag:'StochRSI', text:`StochRSI %K <b>${sk.toFixed(1)}</b> — prekúpené pásmo` });
    else if (psk != null && psd != null) {
      if (psk < psd && sk > sd)
        signals.push({ type:'bull', icon:'🟢', tag:'StochRSI', text:`StochRSI <b>%K prekrižuje %D nahor</b> — bullish signál` });
      else if (psk > psd && sk < sd)
        signals.push({ type:'bear', icon:'🔴', tag:'StochRSI', text:`StochRSI <b>%K prekrižuje %D nadol</b> — bearish signál` });
      else
        signals.push({ type:'neutral', icon:'⚪', tag:'StochRSI', text:`StochRSI <b>${sk.toFixed(1)}</b> — neutrálne pásmo` });
    }
  }

  // ── BOLLINGER BANDS ── (počítame aj bez vizualizácie)
  const bbU = last.bb_upper, bbM = last.bb_mid, bbL = last.bb_lower;
  if (bbU != null && bbL != null) {
    const bbWidth = ((bbU - bbL) / bbM * 100);
    const close   = last.close;
    if (close <= bbL)
      signals.push({ type:'bull', icon:'🟢', tag:'BB', text:`Cena <b>pod spodným pásmom BB</b> — extrémna odchýlka, potenciálny vstup` });
    else if (close >= bbU)
      signals.push({ type:'bear', icon:'🔴', tag:'BB', text:`Cena <b>nad horným pásmom BB</b> — extrémna odchýlka, pozor na korekciu` });
    else if (close < bbM)
      signals.push({ type:'neutral', icon:'⚪', tag:'BB', text:`Cena v spodnej polovici BB pásma` });
    else
      signals.push({ type:'neutral', icon:'⚪', tag:'BB', text:`Cena v hornej polovici BB pásma` });
    if (bbWidth < 5)
      signals.push({ type:'warn', icon:'🟡', tag:'BB squeeze', text:`<b>BB squeeze</b> — pásma tesne pri sebe, čaká sa na silný pohyb` });
  }

  // ── EMA ──
  const e20 = last.ema20, e50 = last.ema50, e200 = last.ema200;
  const close = last.close, prevClose = prev.close;
  if (e20 != null) {
    // Zoradenie
    if (e20 > e50 && e50 > e200)
      signals.push({ type:'bull', icon:'🟢', tag:'EMA', text:`EMA20 > EMA50 > EMA200 — <b>bullish zoradenie</b>` });
    else if (e20 < e50 && e50 < e200)
      signals.push({ type:'bear', icon:'🔴', tag:'EMA', text:`EMA20 < EMA50 < EMA200 — <b>bearish zoradenie</b>` });
    else
      signals.push({ type:'neutral', icon:'⚪', tag:'EMA', text:`EMA zmiešané zoradenie — bez jasného trendu` });

    // Cross ceny cez EMA20
    const prevE20 = prev.ema20;
    if (prevE20 != null) {
      if (prevClose < prevE20 && close > e20)
        signals.push({ type:'bull', icon:'🟢', tag:'EMA cross', text:`Cena prerazila <b>EMA20 nahor</b> — krátkodobý bullish signál` });
      else if (prevClose > prevE20 && close < e20)
        signals.push({ type:'bear', icon:'🔴', tag:'EMA cross', text:`Cena prerazila <b>EMA20 nadol</b> — krátkodobý bearish signál` });
    }
  }

  // ── ADX ──
  const adx = last.adx, dip = last.di_plus, dim = last.di_minus;
  if (adx != null) {
    if (adx < 20)
      signals.push({ type:'neutral', icon:'⚪', tag:'ADX', text:`ADX <b>${adx.toFixed(1)}</b> — slabý trend, sideways trh` });
    else if (adx >= 20 && adx < 25) {
      const prevAdx = prev.adx;
      if (prevAdx != null && adx > prevAdx)
        signals.push({ type:'warn', icon:'🟡', tag:'ADX', text:`ADX <b>${adx.toFixed(1)}</b> — trend sa začína formovať` });
    } else if (adx >= 25) {
      if (dip != null && dim != null) {
        if (dip > dim)
          signals.push({ type:'bull', icon:'🟢', tag:'ADX', text:`ADX <b>${adx.toFixed(1)}</b>, DI+ > DI- — <b>silný bullish trend</b>` });
        else
          signals.push({ type:'bear', icon:'🔴', tag:'ADX', text:`ADX <b>${adx.toFixed(1)}</b>, DI- > DI+ — <b>silný bearish trend</b>` });
      }
    }
  }

  // ── MACD ──
  const macd = last.macd, macdSig = last.macd_signal, macdH = last.macd_hist;
  if (macd != null && macdSig != null) {
    const prevMacd = prev.macd, prevSig = prev.macd_signal;
    // Cross signály
    if (prevMacd != null && prevSig != null) {
      if (prevMacd < prevSig && macd > macdSig)
        signals.push({ type:'bull', icon:'🟢', tag:'MACD', text:`<b>MACD cross nahor</b> — bullish signál` });
      else if (prevMacd > prevSig && macd < macdSig)
        signals.push({ type:'bear', icon:'🔴', tag:'MACD', text:`<b>MACD cross nadol</b> — bearish signál` });
    }
    // Histogram momentum
    if (macdH != null) {
      const prevH = prev.macd_hist;
      if (macdH > 0 && prevH != null && macdH > prevH)
        signals.push({ type:'bull', icon:'🟢', tag:'MACD hist', text:`Histogram rastie nad nulou — <b>bullish momentum silnie</b>` });
      else if (macdH < 0 && prevH != null && macdH < prevH)
        signals.push({ type:'bear', icon:'🔴', tag:'MACD hist', text:`Histogram klesá pod nulou — <b>bearish momentum silnie</b>` });
      else if (macdH > 0)
        signals.push({ type:'bull', icon:'🟢', tag:'MACD', text:`MACD nad signálnou čiarou — bullish zóna` });
      else
        signals.push({ type:'bear', icon:'🔴', tag:'MACD', text:`MACD pod signálnou čiarou — bearish zóna` });
    }
  }

  // ── ICHIMOKU ──
  const spanA = last.span_a, spanB = last.span_b;
  const tenkan = last.tenkan, kijun = last.kijun;
  if (spanA != null && spanB != null) {
    const cloudTop = Math.max(spanA, spanB);
    const cloudBot = Math.min(spanA, spanB);
    if (close > cloudTop)
      signals.push({ type:'bull', icon:'🟢', tag:'Ichimoku', text:`Cena <b>nad kumo</b> — bullish zóna` });
    else if (close < cloudBot)
      signals.push({ type:'bear', icon:'🔴', tag:'Ichimoku', text:`Cena <b>pod kumo</b> — bearish zóna` });
    else
      signals.push({ type:'warn', icon:'🟡', tag:'Ichimoku', text:`Cena <b>v kumo</b> — neistota, čakaj na prerazenie` });
  }
  if (tenkan != null && kijun != null && prev.tenkan != null && prev.kijun != null) {
    if (prev.tenkan < prev.kijun && tenkan > kijun)
      signals.push({ type:'bull', icon:'🟢', tag:'TK cross', text:`<b>Tenkan prerazil Kijun nahor</b> — bullish TK cross` });
    else if (prev.tenkan > prev.kijun && tenkan < kijun)
      signals.push({ type:'bear', icon:'🔴', tag:'TK cross', text:`<b>Tenkan prerazil Kijun nadol</b> — bearish TK cross` });
  }

  // ── VOLUME ──
  const volumes = data.filter(d => d.volume > 0).map(d => d.volume);
  if (volumes.length >= 10) {
    const lastVol  = last.volume;
    const avg20    = volumes.slice(-21, -1).reduce((s,v) => s+v, 0) / Math.min(20, volumes.slice(-21,-1).length);
    const ratio    = lastVol / avg20;
    const prevVol  = prev.volume;
    const lastUp   = last.close >= last.open;
    const prevUp   = prev.close >= prev.open;

    if (ratio >= 3) {
      if (lastUp)
        signals.push({ type:'bull', icon:'🟢', tag:'Volume', text:`Objem <b>${ratio.toFixed(1)}x</b> priemer — silná bullish sviečka s vysokým objemom` });
      else
        signals.push({ type:'bear', icon:'🔴', tag:'Volume', text:`Objem <b>${ratio.toFixed(1)}x</b> priemer — silná bearish sviečka s vysokým objemom` });
    } else if (ratio >= 1.5) {
      if (lastUp)
        signals.push({ type:'bull', icon:'🟢', tag:'Volume', text:`Objem <b>${ratio.toFixed(1)}x</b> priemer — zvýšený objem potvrdzuje rast` });
      else
        signals.push({ type:'bear', icon:'🔴', tag:'Volume', text:`Objem <b>${ratio.toFixed(1)}x</b> priemer — zvýšený objem potvrdzuje pokles` });
    } else if (ratio < 0.4) {
      signals.push({ type:'neutral', icon:'⚪', tag:'Volume', text:`Objem <b>${ratio.toFixed(1)}x</b> priemer — veľmi nízky objem, pohyb bez presvedčenia` });
    } else {
      signals.push({ type:'neutral', icon:'⚪', tag:'Volume', text:`Objem <b>${ratio.toFixed(1)}x</b> priemer — bežný objem` });
    }

    // Volume potvrdenie iných signálov
    if (ratio >= 1.5) {
      const confirmedBulls = signals.filter(s => s.type === 'bull' && s.tag !== 'Volume').length;
      const confirmedBears = signals.filter(s => s.type === 'bear' && s.tag !== 'Volume').length;
      if (confirmedBulls >= 2)
        signals.push({ type:'combo', icon:'📊', tag:'Vol. potvrdenie', text:`<b>Vysoký objem potvrdzuje ${confirmedBulls} bullish signály</b> — zvýšená spoľahlivosť` });
      else if (confirmedBears >= 2)
        signals.push({ type:'combo', icon:'📊', tag:'Vol. potvrdenie', text:`<b>Vysoký objem potvrdzuje ${confirmedBears} bearish signály</b> — zvýšená spoľahlivosť` });
    }
  }

  // ── KOMBINOVANÉ SIGNÁLY ──
  const bulls = signals.filter(s => s.type === 'bull').length;
  const bears = signals.filter(s => s.type === 'bear').length;
  const total = signals.filter(s => s.type !== 'neutral').length;

  if (bulls >= 3)
    signals.unshift({ type:'combo', icon:'⚡', tag:'KONSENZUS', text:`<b>Silný bullish konsenzus</b> — ${bulls}/${total} indikátorov potvrdzuje rast` });
  else if (bears >= 3)
    signals.unshift({ type:'combo', icon:'⚡', tag:'KONSENZUS', text:`<b>Silný bearish konsenzus</b> — ${bears}/${total} indikátorov potvrdzuje pokles` });
  else if (bulls >= 2 && bulls > bears)
    signals.unshift({ type:'combo', icon:'💡', tag:'KONSENZUS', text:`<b>Mierny bullish konsenzus</b> — ${bulls}/${total} indikátorov naznačuje rast` });
  else if (bears >= 2 && bears > bulls)
    signals.unshift({ type:'combo', icon:'💡', tag:'KONSENZUS', text:`<b>Mierny bearish konsenzus</b> — ${bears}/${total} indikátorov naznačuje pokles` });

  return signals;
}

function renderWizard(id, data) {
  const el = document.getElementById(`wizard-${id}`); if (!el) return;
  const signals = computeWizard(data);
  if (!signals.length) {
    el.innerHTML = '<div class="wizard-empty">Nedostatok dát pre analýzu</div>';
    return;
  }
  el.innerHTML = signals.map(s =>
    `<div class="wizard-row ${s.type}">
      <span class="wizard-icon">${s.icon}</span>
      <span class="wizard-text">${s.text}</span>
      <span class="wizard-tag">${s.tag}</span>
    </div>`
  ).join('');
}

// ── HEIKIN ASHI ──────────────────────────────────────────────────────────────
function toggleHA(id) {
  const r = registry[id]; if (!r) return;
  r.indicators.ha = !r.indicators.ha;
  const btn = document.getElementById('ha-' + id);
  btn?.classList.toggle('active', r.indicators.ha);
  syncPanelIndicatorControls(id);
  saveLayout();
  loadChart(id);
}

// Farby pre oba účty: sýte/žiarivé, zámerne odlišné od tlmených farieb sviečok
// (candle up/down #26a69a/#ef5350), inak sa kolieska obchodov strácajú v grafe.
const ACCT_COLORS = {
  '1': { profit: '#00ffab', loss: '#ff2965', profitDim: '#00ffab55', lossDim: '#ff296555' },
  '2': { profit: '#00e5ff', loss: '#ffaa00', profitDim: '#00e5ff55', lossDim: '#ffaa0055' },
};

function chartTimeToMs(t) {
  if (t == null) return NaN;
  if (typeof t === 'number') return t * 1000;
  if (typeof t === 'string') {
    const iso = t.includes('T') ? t : `${t}T00:00:00`;
    const ms = Date.parse(iso.endsWith('Z') ? iso : `${iso}Z`);
    return Number.isNaN(ms) ? Date.parse(t) : ms;
  }
  if (typeof t === 'object' && t.year) return Date.UTC(t.year, (t.month || 1) - 1, t.day || 1);
  return NaN;
}

function timeToDateKey(t) {
  const ms = chartTimeToMs(t);
  return Number.isNaN(ms) ? String(t).slice(0, 10) : new Date(ms).toISOString().slice(0, 10);
}

function parseEtoroOpenMs(pos) {
  const raw = pos.openDateTime || pos.openTimestamp || pos.openDate;
  if (!raw) return NaN;
  const iso = String(raw).includes('T') ? String(raw) : `${String(raw).slice(0, 10)}T00:00:00`;
  const ms = Date.parse(iso.endsWith('Z') ? iso : `${iso}Z`);
  return Number.isNaN(ms) ? Date.parse(raw) : ms;
}

function binMarkerTime(openMs, points, interval = '1d') {
  const valid = points.filter(p => Number.isFinite(p.ms)).sort((a, b) => a.ms - b.ms);
  if (!Number.isFinite(openMs)) return null;
  const index = valid.findLastIndex(p => p.ms <= openMs);
  if (index < 0) return null;
  const point = valid[index];
  let endMs;
  if (interval === '1mo') {
    const start = new Date(point.ms);
    endMs = Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1);
  } else {
    const spans = { '1m': 60000, '5m': 300000, '15m': 900000, '30m': 1800000,
      '1h': 3600000, '4h': 14400000, '12h': 43200000, '1d': 86400000, '1wk': 604800000 };
    if (!spans[interval]) return null;
    endMs = point.ms + spans[interval];
  }
  // Missing bars must not extend the preceding candle across the gap.
  if (valid[index + 1]) endMs = Math.min(endMs, valid[index + 1].ms);
  return openMs < endMs ? point.time : null;
}

function resolveMarkerTime(pos, chartData, interval = '1d') {
  if (!chartData?.length) return null;
  const openMs = parseEtoroOpenMs(pos);
  const openDay = pos.openDate || (Number.isNaN(openMs) ? null : new Date(openMs).toISOString().slice(0, 10));
  const points = chartData.map(d => ({ time: d.time, ms: chartTimeToMs(d.time), day: timeToDateKey(d.time) }));
  // Date-only sources have no intraday instant: anchor to the first loaded bar that day.
  const raw = pos.openDateTime || pos.openTimestamp || pos.openDate;
  if (raw && !String(raw).includes('T') && !['1d', '1wk', '1mo'].includes(interval)) {
    return points.find(p => p.day === openDay)?.time ?? null;
  }
  // Outside loaded history returns null, never an exact-looking guessed marker.
  return Number.isNaN(openMs) ? null : binMarkerTime(openMs, points, interval);
}

// ── EARNINGS MARKERS ──────────────────────────────────────────────────────────
// Rovnaký vzor ako Yahoo Finance chart: bodka na dátume výsledkov, hover ukáže
// EPS actual/estimate + surprise %. Dáta z /api/ticker/insights (Finnhub, 12h
// cache) — už existujúci endpoint pre kartu "Insider & EPS" v Analytike,
// tu len znovupoužitý ako chart overlay.
async function applyEarningsMarkers(id, symbol, r, chartData) {
  if (!r.candleSeries || !chartData?.length) return;
  const isCurrent = () => registry[id] === r && r._earningsFetchedFor === symbol;
  try {
    const resp = await fetch(`${API}/api/ticker/insights/${encodeURIComponent(symbol)}`, { signal: r.panelAbortController?.signal });
    if (!isCurrent()) return;
    if (!resp.ok) { r._earningsMarkers = []; return; }
    const data = await resp.json();
    if (!isCurrent()) return;
    // h.date je skutočný dátum zverejnenia výsledkov (Finnhub /calendar/earnings);
    // h.quarter je len popisný label ("Q2 2026") pre tooltip, nie pozícia na grafe —
    // predtým sa omylom použil quarter/period (koniec fiškálneho kvartálu), čo
    // sedelo na iný stĺpec než kedy sa výsledky reálne zverejnili.
    const hist = (data?.eps_history || []).filter(h => h?.date);
    r._markerMeta ||= {};
    r._earningsMarkers = hist.map((h, index) => {
      const time = resolveMarkerTime({ openDate: h.date }, chartData,
        document.getElementById(id)?.querySelector('.interval-sel')?.value);
      if (!time) return null;
      const markerId = `earnings:${id}:${index}:${h.date}`;
      // beat === null znamená "nevieme posúdiť" (backend zneplatnil porovnanie,
      // typicky GAAP actual vs non-GAAP konsenzus) — vtedy neutrálna farba,
      // nie červená, lebo o miss nejde.
      const col = h.beat == null ? CHART_COLORS.neutral
                : (h.beat ? CHART_COLORS.up : CHART_COLORS.down);
      const sp = h.surprise_pct;
      const fmtEps = v => Number.isFinite(Number(v)) ? Number(v).toFixed(2) : '?';
      r._markerMeta[markerId] = { html:
        `<b>Earnings</b> · ${escHtml(h.quarter || h.date)}` +
        `<div style="display:flex;gap:10px;margin-top:2px;">` +
          `<span class="tip-muted">Actual</span><b>${fmtEps(h.actual)}</b>` +
          `<span class="tip-muted">Odhad</span><b>${fmtEps(h.estimate)}</b>` +
        `</div>` +
        (sp != null
          ? `<div style="color:${col};margin-top:2px;">${sp >= 0 ? '+' : ''}${sp.toFixed(1)}% ${h.beat ? 'beat' : 'miss'}</div>`
          : (h.comparison_untrusted
             ? `<div class="tip-muted" style="margin-top:2px;">porovnanie neporovnateľné (GAAP vs konsenzus)</div>`
             : '')) };
      // Textový marker (písmeno namiesto bodky) — kruh je zmenšený na 0, aby
      // ostal viditeľný len "E"; farba textu kopíruje beat/miss/neznáme.
      return { id: markerId, time, position: 'aboveBar', color: col, shape: 'circle', size: 0, text: 'E' };
    }).filter(Boolean);
    setSeriesMarkers(r.candleSeries, combinedChartMarkers(r));
  } catch (e) {
    if (isCurrent() && e.name !== 'AbortError') console.warn('earnings markers failed:', e);
  }
}

// ── PATTERN MARKERS ───────────────────────────────────────────────────────────
const _PC = {bull: CHART_COLORS.up, bear: CHART_COLORS.down, neut: CHART_COLORS.neutral};
function applyPatternMarkers(id, r, patterns) {
  if (!r.candleSeries || !patterns?.length) return;
  r._markerMeta ||= {};
  r._patternMarkers = patterns.map((p, index) => {
    const markerId = `pattern:${id}:${index}:${String(p.time)}`;
    const col = _PC[p.dir];
    const dir = p.dir === 'bull' ? '▲ Bullish' : p.dir === 'bear' ? '▼ Bearish' : '— Neutral';
    r._markerMeta[markerId] = { html:
      `<b style="color:${col}">${p.name}</b>` +
      `<br>${dir}` +
      `<br><span class="tip-muted">${timeToDateKey(p.time)}</span>` };
    return {
      id: markerId,
      time: p.time, position: p.rel==='Low'?'belowBar':'aboveBar',
      color: col, shape: 'circle', size: 0.65, text: '', _p: p,
    };
  });
  try { setSeriesMarkers(r.candleSeries, combinedChartMarkers(r)); } catch(e) {}
}

// priceScale:false vynechá všetko, čo je ukotvené na REÁLNU cenu (vstupné čiary,
// čiary objednávok, priemerná cena pre badge) a nechá len markery. Heikin Ashi
// prepočítava os, takže čiara na `pos.openRate` by sedela na zlej výške — ale
// markery sú ukotvené na čas a sviečku (`{time, position:'belowBar'}`), takže na
// HA fungujú bez zmeny. Kým to bolo v jednej vetve, s čiarami padli aj kolieska.
// Cieľ analytikov v chart docku. Beží mimo hlavného toku (nie await), aby sa
// markery nezdržiavali kvôli insights fetchu — čiara doskočí, keď dorazí.
// `getPortfolioAnalystInfo` je z portfolio.js: má Map cache aj dedupláciu
// súbežných požiadaviek, takže opakované otvorenie toho istého tickera je zadarmo.
function applyDockAnalystTarget(id, symbol, r) {
  if (typeof getPortfolioAnalystInfo !== 'function') return;
  const seq = r.loadSeq;
  getPortfolioAnalystInfo(symbol).then(info => {
    const target = Number(info?.target);
    // Panel sa mohol medzitým prekresliť alebo prepnúť na iný ticker.
    if (!Number.isFinite(target) || target <= 0) return;
    if (registry[id] !== r || !r.candleSeries || r.loadSeq !== seq) return;
    try {
      const pl = r.candleSeries.createPriceLine({
        price:            target,
        color:            CHART_COLORS.analystTarget,
        lineWidth:        1,
        lineStyle:        LightweightCharts.LineStyle.Dashed,
        axisLabelVisible: true,
        title:            'Cieľ',
      });
      (r.targetPriceLines ||= []).push(pl);
    } catch (e) {}
  }).catch(() => {});
}

const ENTRY_LINE_LABEL_MAX = 12;

// "Long +$0.38 (+1.61%)" — rovnaký tvar ako eToro. P/L je live odhad
// (`_livePnl`, patchovaný WS tickmi), snapshot `pnl` je záloha.
function entryLineTitle(pos, acct, withLabel = true) {
  const mark = acct === '2' ? '● ' : '';
  if (!withLabel) return mark.trim();
  const pnl = Number(pos?._livePnl ?? pos?.pnl);
  if (!Number.isFinite(pnl)) return mark.trim();
  const side = pos?.isBuy === false ? 'Short' : 'Long';
  const amount = Number(pos?.amount);
  const sign = pnl >= 0 ? '+' : '−';
  let text = `${mark}${side} ${sign}$${Math.abs(pnl).toFixed(2)}`;
  if (Number.isFinite(amount) && amount > 0) {
    const pct = pnl / amount * 100;
    text += ` (${pct >= 0 ? '+' : '−'}${Math.abs(pct).toFixed(2)}%)`;
  }
  return text;
}

// Štítky vstupov kreslí vlastný primitive v ploche grafu. LWC `title` cenovej
// čiary sa zobrazí LEN spolu so štítkom na cenovej osi (axisLabelVisible), ktorý
// by prekryl hodnoty osi — overené naživo, text bol nastavený, ale neviditeľný.
class EntryLabelsPrimitive {
  constructor() { this._items = []; this._series = null; this._request = null; }
  attached({ series, requestUpdate }) { this._series = series; this._request = requestUpdate; }
  detached() { this._series = null; this._request = null; }
  setItems(items) {
    const key = JSON.stringify(items);
    if (key === this._key) return;
    this._key = key;
    this._items = items;
    try { this._request?.(); } catch (e) {}   // séria mohla zaniknúť s grafom
  }
  updateAllViews() {}
  paneViews() {
    const self = this;
    return [{ zOrder: () => 'top', renderer: () => ({ draw(target) {
      const series = self._series;
      if (!series || !self._items.length) return;
      target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
        const rows = [];
        for (const it of self._items) {
          const y = series.priceToCoordinate(it.price);
          if (y == null || !Number.isFinite(y) || y < 0 || y > mediaSize.height) continue;
          rows.push({ ...it, y });
        }
        rows.sort((a, b) => a.y - b.y);
        // Štítky na blízkych cenách sa odsunú pod seba, nech sa neprekrývajú.
        const h = 15;
        for (let i = 1; i < rows.length; i++) {
          if (rows[i].y - rows[i - 1].y < h) rows[i].y = rows[i - 1].y + h;
        }
        ctx.save();
        ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
        ctx.textBaseline = 'middle';
        for (const row of rows) {
          const w = Math.ceil(ctx.measureText(row.text).width) + 10;
          // rightOffset: v Analytike sú pri pravom okraji štítky EMA, cieľa
          // analytikov a priemerného vstupu — naše štítky idú vľavo od nich.
          const x = mediaSize.width - w - 4 - (self.rightOffset || 0);
          const top = row.y - h / 2 - (h / 2) - 1;   // nad čiarou, nie cez ňu
          ctx.fillStyle = row.bg;
          ctx.fillRect(x, top, w, h - 2);
          ctx.fillStyle = '#ffffff';
          ctx.fillText(row.text, x + 5, top + (h - 2) / 2);
        }
        ctx.restore();
      });
    } }) }];
  }
}

function entryLabelsPrimitive(r) {
  if (!r?.candleSeries) return null;
  if (r._entryLabelPrim && r._entryLabelPrimSeries === r.candleSeries) return r._entryLabelPrim;
  const prim = new EntryLabelsPrimitive();
  prim.rightOffset = r.labelRightOffset || 0;
  try { r.candleSeries.attachPrimitive(prim); } catch (e) { return null; }
  r._entryLabelPrim = prim;
  r._entryLabelPrimSeries = r.candleSeries;
  return prim;
}

// Vypínač štítkov (lišta Grafov). Vypína len text, čiary vstupov ostávajú.
function entryLabelsEnabled() {
  try { return localStorage.getItem('td_entry_labels') !== '0'; } catch (e) { return true; }
}
function toggleEntryLabels(el) {
  try { localStorage.setItem('td_entry_labels', el.checked ? '1' : '0'); } catch (e) {}
  for (const r of Object.values(registry)) refreshEntryLineTitles(r);
}

function refreshEntryLineTitles(r) {
  const items = [];
  // Analytika má vlastné tlačidlo a globálny vypínač Grafov ju neovplyvňuje.
  const showLabels = r?.ignoreGlobalLabelToggle ? true : entryLabelsEnabled();
  for (const pl of (r?.entryPriceLines || [])) {
    if (!pl?._etoroPos) continue;
    const pos = pl._etoroPos;
    const pnl = Number(pos._livePnl ?? pos.pnl);
    const colors = ACCT_COLORS[pl._etoroAcct] || ACCT_COLORS['1'];
    if (Number.isFinite(pnl)) {
      const color = pnl >= 0 ? colors.profitDim : colors.lossDim;
      if (color !== pl._lastColor) { try { pl.applyOptions({ color }); } catch (e) {} pl._lastColor = color; }
    }
    if (!pl._etoroLabel || !showLabels) continue;
    const text = entryLineTitle(pos, pl._etoroAcct, true);
    if (!text) continue;
    items.push({
      price: Number(pos.openRate),
      text,
      // Tmavšie odtiene než čiary: biely text musí byť čitateľný. Účet 2 nesie ● v texte.
      bg: Number.isFinite(pnl) && pnl < 0 ? '#b3263fdd' : '#13804fdd',
    });
  }
  const prim = items.length || r?._entryLabelPrim ? entryLabelsPrimitive(r) : null;
  if (prim) prim.rightOffset = r.labelRightOffset || 0;
  prim?.setItems(items);
}

async function applyEtoroMarkers(id, symbol, r, chartData, opts = {}) {
  const loadSeq = r.loadSeq;
  const priceScale = opts.priceScale !== false;
  // Vymaž staré price lines
  if (r.avgPriceLine) {
    try { r.candleSeries.removePriceLine(r.avgPriceLine); } catch(e) {}
    r.avgPriceLine = null;
  }
  if (r.entryPriceLines) {
    r.entryPriceLines.forEach(pl => { try { r.candleSeries.removePriceLine(pl); } catch(e){} });
  }
  r.entryPriceLines = [];
  if (r.orderPriceLines) {
    r.orderPriceLines.forEach(pl => { try { r.candleSeries.removePriceLine(pl); } catch(e){} });
  }
  r.orderPriceLines = [];
  if (r.targetPriceLines) {
    r.targetPriceLines.forEach(pl => { try { r.candleSeries.removePriceLine(pl); } catch(e){} });
  }
  r.targetPriceLines = [];
  r._etoroMarkersList = [];
  // Cieľ analytikov len v chart docku (Portfólio). Do štandardných panelov
  // Grafov zámerne NEJDE — tam je informácií dosť a panelov býva otvorených
  // veľa naraz, takže by to znamenalo insights fetch pre každý z nich.
  if (id === dockPanelId && priceScale) applyDockAnalystTarget(id, symbol, r);
  // V docku je pri pravom okraji štítok „Cieľ“ — štítky pozícií idú vľavo od neho.
  r.labelRightOffset = id === dockPanelId ? 60 : 0;

  // Načítaj pozície pre oba účty ak ešte nie sú, alebo ak je cache staršia než ETORO_POSITIONS_TTL_MS
  // (rovnaký fetch dopĺňa aj etoroOrdersAll — žiadne extra volanie)
  const accts = ['1', '2'];
  for (const acct of accts) {
    if (positionsStale(acct)) {
      await loadPositionsForAccount(acct);
      if (registry[id] !== r || r.loadSeq !== loadSeq) return;
    }
  }

  // Čakajúce objednávky pre tento ticker (oba účty) — jemná žltá čiara na
  // cieľovej cene, nezávislé od toho, či titul aj reálne držíš.
  for (const acct of priceScale ? accts : []) {
    const orders = (etoroOrdersAll[acct] || []).filter(o => o.symbol === symbol && Number(o.rate) > 0);
    for (const o of orders) {
      try {
        const pl = r.candleSeries.createPriceLine({
          price:            Number(o.rate),
          color:            CHART_COLORS.pendingDim,
          lineWidth:        1,
          lineStyle:        LightweightCharts.LineStyle.Dotted,
          axisLabelVisible: true,
          title:            'Order' + (acct === '2' ? ' ·2' : ''),
        });
        r.orderPriceLines.push(pl);
      } catch(e) {}
    }
  }

  // Zisti pozície pre daný symbol z oboch účtov
  const allPositions = [];
  for (const acct of accts) {
    const pos = etoroPositionsAll[acct].filter(p => p.symbol === symbol);
    pos.forEach(p => allPositions.push({ ...p, _acct: acct, _src: p }));
  }

  if (!allPositions.length) {
    refreshEntryLineTitles(r);
    setSeriesMarkers(r.candleSeries, combinedChartMarkers(r));
    r._etoroPositions = [];
    return;
  }

  const lastClose = chartData.length ? chartData[chartData.length - 1].close : null;

  // Price lines per pozícia (farebne odlíšené podľa účtu). Štítok so stavom
  // pozície sa kreslí v ploche grafu pri pravom okraji (`title`), nie na osi
  // (`axisLabelVisible:false`), aby neprekrýval aktuálne hodnoty na cenovej osi.
  // Pri veľkom počte tranží (napr. 78× TRX) by sa štítky zliali do nečitateľnej
  // kopy, preto sa vtedy kreslia len čiary a súhrn ostáva v badge panela.
  const labelEntries = allPositions.length <= ENTRY_LINE_LABEL_MAX;
  for (const pos of priceScale ? allPositions : []) {
    if (!pos.openRate) continue;
    const colors = ACCT_COLORS[pos._acct];
    const inProfit = Number.isFinite(pos.pnl) ? pos.pnl >= 0
      : (lastClose != null ? (pos.isBuy === false ? lastClose <= pos.openRate : pos.openRate <= lastClose) : true);
    try {
      const pl = r.candleSeries.createPriceLine({
        price:            pos.openRate,
        color:            inProfit ? colors.profitDim : colors.lossDim,
        lineWidth:        1,
        lineStyle:        LightweightCharts.LineStyle.Dashed,
        axisLabelVisible: false,
        title:            pos._acct === '2' ? '●' : '',
      });
      r.entryPriceLines.push(pl);
      pl._etoroPos = pos._src || pos;
      pl._etoroAcct = pos._acct;
      pl._etoroLabel = labelEntries;
    } catch(e) {}
  }

  refreshEntryLineTitles(r);

  // Priemerná cena — len pre aktívny účet (pre info badge). Na HA sa preskočí:
  // `lastClose` je HA close, takže percento voči reálnej vstupnej cene by bolo
  // nepravdivé. Badge si vystačí s $ hodnotami z live agregátu.
  const mainPositions = priceScale
    ? etoroPositionsAll[activeAccount || '1'].filter(p => p.symbol === symbol)
    : [];
  if (mainPositions.length) {
    const totalUnits = mainPositions.reduce((s, p) => s + (p.units || 0), 0);
    const avgPrice = totalUnits > 0
      ? mainPositions.reduce((s, p) => s + (p.openRate || 0) * (p.units || 0), 0) / totalUnits
      : mainPositions.reduce((s, p) => s + (p.openRate || 0), 0) / mainPositions.length;
    const etoroPct = lastClose != null ? ((lastClose - avgPrice) / avgPrice * 100) : null;
    r.etoroPct = etoroPct;
  }

  // LWC markery — malé body bez textu, farebne podľa účtu
  const markers = [];
  r._markerMeta ||= {};
  for (const [index, pos] of allPositions.entries()) {
    const markerTime = resolveMarkerTime(pos, chartData,
      document.getElementById(id)?.querySelector('.interval-sel')?.value);
    if (!markerTime) continue;
    pos._markerTime = markerTime;
    const colors = ACCT_COLORS[pos._acct];
    const inProfit = Number.isFinite(pos.pnl) ? pos.pnl >= 0
      : (lastClose != null ? (pos.isBuy === false ? lastClose <= pos.openRate : pos.openRate <= lastClose) : true);
    const col = inProfit ? colors.profit : colors.loss;
    const markerId = `position:${id}:${pos._acct}:${index}:${String(markerTime)}`;
    const yearTest = typeof tradePassedYearTest === 'function' && tradePassedYearTest(pos);
    const pnlTxt = Number.isFinite(pos.pnl)
      ? `${pos.pnl >= 0 ? '+' : ''}${pos.pnl.toFixed(2)} $` +
        (Number.isFinite(pos.amount) && pos.amount ? ` (${(pos.pnl / pos.amount * 100).toFixed(1)} %)` : '')
      : 'n/a';
    r._markerMeta[markerId] = { html:
      `<b>Účet ${pos._acct}</b> · ${pos.isBuy === false ? 'SELL' : 'BUY'}${pos.leverage > 1 ? ` ×${pos.leverage}` : ''}` +
      `<br>Vstup ${pos.openRate}${pos.openTimestamp ? ` · ${new Date(pos.openTimestamp).toLocaleDateString('sk-SK')}` : ''}` +
      `<br>P/L <span style="color:${inProfit ? 'var(--up)' : 'var(--down)'}">${pnlTxt}</span>` +
      (yearTest ? '<br>★ Časový test splnený (viac než rok)' : '') };
    markers.push({
      id:       markerId,
      time:     markerTime,
      position: 'belowBar',
      color:    col,
      shape:    'circle',
      size:     0.5,
      text:     '',
      ...(yearTest ? { _ring: YEAR_TEST_RING_COLOR } : {}),
    });
  }
  markers.sort((a,b) => a.time < b.time ? -1 : 1);
  r._etoroMarkersList = markers;
  setSeriesMarkers(r.candleSeries, combinedChartMarkers(r));

  // Ulož pozície pre live prepočet a ďalšie panelové funkcie.
  r._etoroPositions = allPositions;
}

// ── LOAD CHART ────────────────────────────────────────────────────────────────
function mergeChartRows(older, current) {
  const rows = new Map();
  [...(older || []), ...(current || [])].forEach(row => {
    if (row?.time != null) rows.set(String(row.time), row);
  });
  return [...rows.values()].sort((a, b) => {
    const av = typeof a.time === 'number' ? a.time : Date.parse(a.time);
    const bv = typeof b.time === 'number' ? b.time : Date.parse(b.time);
    return av - bv;
  });
}

function applyPanelSeriesData(r, data) {
  const candleData = data.map(d => ({ time:d.time, open:d.open, high:d.high, low:d.low, close:d.close }));
  const volumeData = data.map(d => ({
    time:d.time,
    value:d.volume,
    color:d.close >= d.open ? '#00c99a22' : '#ff456022',
  }));
  r._chartData = candleData;
  r._liveCandle = null;
  r.candleSeries.setData(candleData);
  r.volSeries.setData(volumeData);
}

// Obnov uložený zoom/posun panelu (logický rozsah je indexový, takže sedí aj na
// snapshot s iným počtom sviečok). Bez tohto by graf skočil na fitContent —
// teda "odzoomovaný" pohľad, ktorý si používateľ nenastavil.
function restorePanelView(id, r) {
  const bars = r._chartData?.length || 0;
  // Right-anchored view (see panelViewFromRange): the same number of bars and
  // the same gap to the last candle, whatever the length of the loaded data.
  const saved = panelRangeFromView(r.viewRange, bars);
  if (!saved) { r.mainChart.timeScale().fitContent(); return; }
  try {
    r.suppressViewSave = true;
    r.mainChart.timeScale().setVisibleLogicalRange(saved);
  } catch (e) {
    r.mainChart.timeScale().fitContent();
  } finally {
    setTimeout(() => { if (registry[id]) registry[id].suppressViewSave = false; }, 0);
  }
}

// Okamžité vykreslenie posledného známeho stavu grafu, kým beží načítanie.
// Vracia true, keď sa niečo vykreslilo. Zámerne NEnastavuje r._rawChartData —
// ten ostáva prázdny, takže normálne načítanie prebehne nedotknuté a zároveň
// slúži ako podmienka "panel ešte nič nezobrazuje".
function paintPanelSnapshot(id) {
  const r = registry[id];
  const panel = document.getElementById(id);
  if (!r?.candleSeries || !panel) return false;
  if (r._rawChartData?.length) return false;
  const sym = panel.querySelector('.p-sym')?.value?.trim()?.toUpperCase();
  const interval = panel.querySelector('.interval-sel')?.value;
  if (!sym || !interval) return false;
  const snap = r._bypassSnapshot ? null : ohlcvCacheRead(sym, interval, r.indicators?.ha);
  if (!snap) return false;
  try {
    applyPanelSeriesData(r, snap.d);
    restorePanelView(id, r);
    document.getElementById('ov-' + id)?.classList.add('hidden');
    panel.classList.remove('loading-state');
    panel.classList.add('panel-stale');
    const infoEl = document.getElementById('info-' + id);
    if (infoEl) {
      const ts = new Date(snap.t);
      const hhmm = String(ts.getHours()).padStart(2, '0') + ':' +
                   String(ts.getMinutes()).padStart(2, '0');
      const nm = snap.n && snap.n !== sym ? snap.n : '';
      infoEl.innerHTML =
        (nm ? `<span class="p-name">${escHtml(nm)}</span>` : '') +
        `<span class="p-stale" title="Posledný známy stav z pamäte prehliadača — čerstvé dáta sa načítavajú">` +
        `z ${hhmm} · aktualizujem…</span>`;
    }
    return true;
  } catch (e) {
    console.warn('snapshot paint failed:', sym, e);
    return false;
  }
}

function applyMoverLiveClose(r, data, interval) {
  const livePrice = Number(r?.moverLastPrice);
  if (!Array.isArray(data) || !data.length || interval !== '1d' || !Number.isFinite(livePrice) || livePrice <= 0) {
    return data;
  }
  const patched = data.map(d => ({ ...d }));
  const last = patched[patched.length - 1];
  last.close = livePrice;
  last.high = Math.max(Number(last.high) || livePrice, livePrice);
  last.low = Math.min(Number(last.low) || livePrice, livePrice);
  return patched;
}

async function loadOlderChartData(id) {
  const panel = document.getElementById(id);
  const r = registry[id];
  if (!panel || !r || r.historyLoading || !r.hasMoreHistory || !r._rawChartData?.length) return;

  const sym = panel.querySelector('.p-sym')?.value.trim().toUpperCase();
  const interval = panel.querySelector('.interval-sel')?.value;
  const firstTime = r._rawChartData[0]?.time;
  if (!sym || !interval || firstTime == null) return;

  r.historyLoading = true;
  const loadSeq = r.loadSeq;
  const isCurrent = () => registry[id] === r && r.loadSeq === loadSeq &&
    panel.querySelector('.p-sym')?.value.trim().toUpperCase() === sym;
  try {
    const indParam = getActiveIndicators(id);
    const wizardInds = r.indicators.wizard ? 'ema,ichimoku,rsi,adx,macd,bb,obv,stochrsi' : '';
    const allInds = [...new Set([...indParam.split(',').filter(Boolean), ...wizardInds.split(',').filter(Boolean)])].join(',');
    const params = new URLSearchParams({
      symbol: sym,
      period: 'auto',
      interval,
      indicators: allInds,
      ha: r.indicators.ha ? '1' : '0',
      account: activeAccount || '1',
      refresh: '0',
      limit: String(CHART_HISTORY_PAGE),
      before: String(firstTime),
    });
    const resp = await fetch(`${API}/api/ohlcv?${params}`, { signal: r.panelAbortController?.signal });
    if (!isCurrent()) return;
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const payload = await resp.json();
    if (!isCurrent()) return;
    const older = Array.isArray(payload.data) ? payload.data : [];
    if (!older.length) {
      r.hasMoreHistory = false;
      return;
    }

    const visible = r.mainChart.timeScale().getVisibleRange();
    r._rawChartData = mergeChartRows(older, r._rawChartData);
    applyPanelSeriesData(r, r._rawChartData);
    applyOverlays(id, r._rawChartData, r);
    r.lastWizardData = r._rawChartData;
    r.hasMoreHistory = !!payload.hasMore;
    applyEtoroMarkers(id, sym, r, r._rawChartData, { priceScale: !r.indicators.ha })
      .then(() => { if (isCurrent()) updateChartLiveBadges(id); })
      .catch(e => console.warn('eToro markers after history load failed:', e));
    if (visible) {
      try { r.mainChart.timeScale().setVisibleRange(visible); } catch(e) {}
    }
  } catch(e) {
    if (isCurrent() && e.name !== 'AbortError') console.warn(`Staršia história ${sym} zlyhala:`, e);
  } finally {
    r.historyLoading = false;
  }
}

async function loadChart(id, opts = {}) {
  const panel = document.getElementById(id); if (!panel) return;
  const sym      = panel.querySelector('.p-sym').value.trim().toUpperCase();
  const period   = 'auto';
  const interval = panel.querySelector('.interval-sel').value;
  scheduleWsReconciliation();
  if (!sym) return;
  applyChartPortfolioFlag(id);
  ensureHoldingsForChartFlags();

  const r = registry[id];
  if (!r) return;
  r._bypassSnapshot = !!opts.bypassDataCache;
  const chartKey = `${sym}|${period}|${interval}`;
  if (r.loadedChartKey && r.loadedChartKey !== chartKey) {
    // A new ticker keeps the zoom (bars visible); a new interval does not,
    // 120 daily bars and 120 weekly bars are different views.
    if (r.loadedChartKey.split('|')[2] !== interval && !r._keepViewOnReload) r.viewRange = null;
    r._rawChartData = [];
    r._chartData = [];
    r.hasMoreHistory = false;
    // Mover live-patch (Top pohyby) platí len pre ticker, ktorým bol panel
    // vytvorený — inak reused panel (watchlist klik/zmena symbolu) prilepí
    // starú mover cenu iného tickera na poslednú sviečku nového (viditeľný spike).
    r.moverChangePct = null;
    r.moverLastPrice = null;
    r.moverPriceSource = null;
    // Earnings marker times sú vyriešené voči konkrétnym sviečkam — po zmene
    // symbolu ALEBO intervalu už neplatia (1d časy neexistujú v 1wk sérii).
    // Memo je len na symbole, takže bez tohto resetu by sa pri zmene intervalu
    // vôbec nerefetchlo a ostali by staré, nesediace pozície.
    r._earningsMarkers = [];
    r._earningsFetchedFor = null;
    r._chartEvents = [];
    r._eventMarkersList = [];
    r._chartEventsFetchedFor = null;
  }
  r._keepViewOnReload = false;
  if (r.abortController) r.abortController.abort();
  r.abortController = new AbortController();
  const loadSeq = ++r.loadSeq;
  const isCurrent = () => registry[id] === r && r.loadSeq === loadSeq &&
    panel.querySelector('.p-sym').value.trim().toUpperCase() === sym;
  const btn = document.getElementById('btn-'+id), infoEl = document.getElementById('info-'+id), ovEl = document.getElementById('ov-'+id);
  if (!opts.silent) {
    panel.classList.remove('error-state'); panel.classList.add('loading-state');
    btn.disabled = true;
    ovEl.textContent = 'Načítava sa…'; ovEl.classList.remove('hidden');
    infoEl.innerHTML = '<span class="p-name">Načítava sa…</span>';
    // ...a hneď to prepíš posledným známym stavom, ak nejaký máme.
    paintPanelSnapshot(id);
  }

  try {
    // Zabezpeč že všetky indicators existujú
    if (r.indicators.macd === undefined) r.indicators.macd = false;
    if (r.indicators.ha   === undefined) r.indicators.ha   = false;
    const indParam = getActiveIndicators(id);
    // Náročnejšie indikátory pre Wizard žiadaj iba keď je Wizard otvorený.
    const wizardInds = 'ema,ichimoku,rsi,adx,macd,bb,obv,stochrsi';
    const allInds = [...new Set([
      ...indParam.split(',').filter(Boolean),
      ...(r.indicators.wizard ? wizardInds.split(',') : []),
    ])].join(',');
    const haParam = r.indicators.ha ? 1 : 0;
    const acct  = activeAccount || '1';

    // ── Skontroluj batch cache (naplnený z loadAll) ──
    const batchKey = ohlcvBatchKey({
      symbol: sym, period, interval, ha: haParam, indicators: allInds,
      account: acct, limit: CHART_INITIAL_BARS, before: '',
    });
    let name, data, instrumentId, ichimokuFuture, responseConsensusParams;
    const cached = opts.refresh !== 1 && !opts.bypassDataCache ? ohlcvBatchTake(batchKey) : null;
    if (cached) {
      name = cached.name || sym;
      data = cached.data;
      instrumentId = cached.instrumentId;
      ichimokuFuture = cached.ichimoku_future;
      responseConsensusParams = cached.consensus_params;
      r.hasMoreHistory = !!cached.hasMore;
    } else {
      const refreshParam = opts.refresh === 1 ? 1 : 0;
      const cacheBust = opts.bypassDataCache ? `&_=${Date.now()}` : '';
      const url = `${API}/api/ohlcv?symbol=${encodeURIComponent(sym)}&period=${period}&interval=${interval}&indicators=${allInds}&ha=${haParam}&account=${acct}&refresh=${refreshParam}&limit=${CHART_INITIAL_BARS}${cacheBust}`;
      const resp = await fetch(url, { signal: r.abortController.signal, cache: opts.bypassDataCache ? 'no-store' : 'default' });
      if (!isCurrent()) return;
      if (!resp.ok) {
        const e = await resp.json().catch(() => ({detail: resp.statusText}));
        if (!isCurrent()) return;
        throw new Error(e.detail);
      }
      const payload = await resp.json();
      if (!isCurrent()) return;
      ({ name, data, instrumentId } = payload);
      ichimokuFuture = payload.ichimoku_future;
      responseConsensusParams = payload.consensus_params;
      r.hasMoreHistory = !!payload.hasMore;
    }
    if (instrumentId) {
      cacheInstrumentId(sym, instrumentId);
      wsSubscribe(instrumentId);
    } else {
      getInstrumentId(sym, r.panelAbortController?.signal).then(iid => {
        if (isCurrent()) wsSubscribe(iid);
      });
    }
    if (!data?.length) throw new Error('Žiadne dáta');
    r.ichimokuFuture = Array.isArray(ichimokuFuture) ? ichimokuFuture : [];
    if (responseConsensusParams) r.consensusParams = responseConsensusParams;

    // Tichý tail refresh nesmie znovu posielať celú sériu do chart enginu.
    // Aktualizuj iba poslednú sviečku; plný setData patrí prvému loadu,
    // zmene tickeru/timeframe a lazy doplneniu histórie.
    if (opts.liveTailOnly && r.loadedChartKey === chartKey && r._rawChartData?.length) {
      const latest = data[data.length - 1];
      const previous = r._rawChartData[r._rawChartData.length - 1];
      if (latest?.time != null) {
        if (String(previous?.time) === String(latest.time)) {
          r._rawChartData[r._rawChartData.length - 1] = { ...previous, ...latest };
        } else {
          r._rawChartData.push(latest);
        }
        const candle = { time:latest.time, open:latest.open, high:latest.high, low:latest.low, close:latest.close };
        const volume = {
          time:latest.time,
          value:latest.volume,
          color:latest.close >= latest.open ? '#00c99a22' : '#ff456022',
        };
        r.candleSeries.update(candle);
        r.volSeries.update(volume);
        r._chartData = r._rawChartData.map(d => ({
          time:d.time, open:d.open, high:d.high, low:d.low, close:d.close,
        }));
        r.lastWizardData = r._rawChartData;
        if (!opts.skipEtoro) {
          applyEtoroMarkers(id, sym, r, r._rawChartData, { priceScale: !r.indicators.ha })
            .then(() => { if (isCurrent()) updateChartLiveBadges(id); })
            .catch(e => console.warn('eToro markers failed:', e));
        }
      }
      return;
    }

    // Ulož ešte pred mover live-patchom, nech je v cache čistý trhový stav.
    ohlcvCacheWrite(sym, interval, haParam, name, data);
    r._bypassSnapshot = false;
    data = applyMoverLiveClose(r, data, interval);
    r._rawChartData = data;
    panel.classList.remove('panel-stale');
    applyPanelSeriesData(r, data);
    restorePanelView(id, r);
    r.loadedChartKey = chartKey;
    applyOverlays(id, data, r);
    // Overlays and indicator sub-charts are (re)built above and their own data
    // resets the shared time scale to the whole series, which silently undid
    // the saved zoom on every reload. Apply it once more after them.
    restorePanelView(id, r);
    try { thOnChartLoaded(id); } catch(e) { console.warn('Trade history overlay:', e); }
    r.etoroPct = null;
    if (r.indicators.ha) {
      // Pri HA sú ceny syntetické, takže cenové čiary sa zahodia — markery ale
      // ostávajú: sú ukotvené na čas a sviečku, nie na cenu, takže na HA sedia.
      // (Kým sa tu mazali aj markery, kolieska pozícií na HA nikdy nevznikli.)
      if (r.avgPriceLine) { try { r.candleSeries.removePriceLine(r.avgPriceLine); } catch(e){} r.avgPriceLine = null; }
    }
    applyTagToPanel(id, getTag(sym));
    r.lastWizardData = data;
    if (r.indicators.wizard) renderWizard(id, data);

    const last = data[data.length-1], prev = data.length>1?data[data.length-2]:null;
    const pct  = prev ? (last.close-prev.close)/prev.close*100 : 0;
    const displayChange = getPanelChangeForSymbol(sym, r, pct);
    const displayPct = displayChange.pct;
    const displayPctTitle = displayChange.title;
    // eToro P&L badge — vypočítame po applyEtoroMarkers
    const ePct = r.etoroPct;
    const haBadge = r.indicators.ha
      ? `<span style="font-family:var(--font-mono);font-size:10px;font-weight:700;padding:1px 5px;border-radius:3px;background:#f0b03022;color:var(--yellow);border:1px solid #f0b03044;">HA</span>`
      : '';
    const etoroUrl = `https://www.etoro.com/markets/${sym.toLowerCase()}`;
    // Zozbieraj pozície pre oba účty pre daný symbol
    const _portfolioLive = typeof getPortfolioLiveAggregateForSymbol === 'function'
      ? getPortfolioLiveAggregateForSymbol(sym)
      : null;

    const eBadge = ePct != null
      ? `<a href="${etoroUrl}" target="_blank" rel="noopener"
           style="font-family:var(--font-mono);font-size:11px;font-weight:700;padding:2px 7px;border-radius:3px;background:${ePct>=0?'#00c99a22':'#ff456022'};color:${ePct>=0?'var(--green)':'var(--red)'};border:1px solid ${ePct>=0?'#00c99a44':'#ff456044'};text-decoration:none;"
           title="Otvoriť na eToro">${ePct>=0?'+':''}${ePct.toFixed(2)}% eToro ↗</a>`
      : '';
    const ePosBadge = _portfolioLive?.count ? renderChartPositionBadge(sym) : '';
    const eOrderBadge = renderChartOrderBadge(sym);
    infoEl.innerHTML = `
      ${(name&&name!==sym)?`<span class="p-name">${name}</span>`:''}
      <span class="p-price">${fmtPrice(last.close)}</span>
      <span class="p-chg ${displayPct>=0?'up':'down'}" title="${displayPctTitle}">${displayPct>=0?'▲':'▼'} ${Math.abs(displayPct).toFixed(2)}%</span>
      ${haBadge}
      ${eBadge}
      ${ePosBadge}
      ${eOrderBadge}
      <span class="p-cnts">${data.length} sviečok</span>
    `;
    // Aktualizuj Trade tlačidlo v panel headeri
    const tradeBtnEl = document.getElementById('trade-btn-' + id);
    if (tradeBtnEl && sym) {
      tradeBtnEl.href = etoroTradeUrl(sym);
      tradeBtnEl.style.display = 'inline';
    }
    const wlBtnEl = panel.querySelector('.chart-wl-btn');
    if (wlBtnEl && sym) {
      wlBtnEl.setAttribute('data-wl-symbol', sym);
      wlBtnEl.setAttribute('onclick', `addCurrentToWatchlist('${sym}', event)`);
      refreshWatchlistButtons(sym);
    }
    ovEl.classList.add('hidden');
    panel.classList.remove('loading-state','error-state');

    // Aktualizuj sidebar cenu ak máme čerstvé dáta
    const wItem = watchlist.find(w => w.symbol === sym);
    if (wItem) { wItem.price = last.close; wItem.chg = pct; saveWatchlist(); }

    if (!opts.skipEtoro) {
      applyEtoroMarkers(id, sym, r, data, { priceScale: !r.indicators.ha })
        .then(() => { if (isCurrent()) updateChartLiveBadges(id); })
        .catch(e => console.warn('eToro markers failed:', e));
    }
    // Earnings NIE JE viazané na skipEtoro — ide z /api/ticker/insights, nie
    // z eToro proxy. Kým to tu bolo spolu, loadAll() (skipEtoro:true, potom
    // liveTailOnly vetva s early returnom) markery nikdy nevykreslil a "E" sa
    // objavilo len pri manuálnom reloade jedného panelu.
    // História sa medzi refresh=1 dobehmi toho istého symbolu nemení (backend
    // má aj tak 12h cache) — fetchni len raz na symbol/panel.
    if (!r.indicators.ha && r._earningsFetchedFor !== sym) {
      r._earningsFetchedFor = sym;
      applyEarningsMarkers(id, sym, r, data).catch(e => console.warn('earnings markers failed:', e));
    }
    if (r.indicators.events && r._chartEventsFetchedFor !== sym) loadChartEvents(id, sym, r, data);
    else if (r.indicators.events) applyChartEventMarkers(id, sym, r, data);
    if (data.patterns?.length) applyPatternMarkers(id, r, data.patterns);
    if (opts.refresh !== 1 && !opts.noLiveAfter) {
      setTimeout(() => {
        if (isCurrent()) loadChart(id, { refresh: 1, silent: true, noLiveAfter: true });
      }, 0);
    }

  } catch(e) {
    if (!isCurrent() || e.name === 'AbortError') return;
    if (opts.silent) {
      console.warn('Silent chart refresh failed:', sym, e);
      return;
    }
    infoEl.innerHTML = `<span class="p-err">⚠ ${e.message}</span>`;
    ovEl.textContent = e.message;
    panel.classList.remove('loading-state'); panel.classList.add('error-state');
  } finally {
    if (registry[id] === r && loadSeq === r.loadSeq) {
      if (!opts.silent) btn.disabled = false;
      r.abortController = null;
    }
  }

  saveLayout();
  scheduleSidebarRender();
}

function removePortPanel(pid) {
  document.getElementById(pid)?.remove();
  delete portState[pid];
  scheduleWsReconciliation();
  saveLayout();
}

let maximizedPanelId = null;

// Dočasne prekryje ostatné panely v #grid jedným maximalizovaným — dock a
// Verdikt panel nemajú tlačidlo vôbec (vlastný kontajner, viď createPanel
// `inGrid`), takže sem sa nikdy nedostane ich id. Panely ostávajú v DOM aj s
// LWC inštanciami nedotknuté; existujúci ResizeObserver na `.panel`/`.p-chart`
// (viď `ro` v createPanel) sám dorovná rozmery grafu po (de)maximalizácii —
// netreba volať applyOptions ručne.
function toggleMaximizePanel(id) {
  const grid = document.getElementById('grid');
  const panel = document.getElementById(id);
  if (!grid || !panel) return;
  if (maximizedPanelId === id) {
    panel.classList.remove('maximized');
    grid.classList.remove('has-maximized');
    maximizedPanelId = null;
  } else {
    if (maximizedPanelId) document.getElementById(maximizedPanelId)?.classList.remove('maximized');
    panel.classList.add('maximized');
    grid.classList.add('has-maximized');
    maximizedPanelId = id;
    setActivePanel(id);
  }
  document.querySelectorAll('.p-btn-max').forEach(btn => {
    const isMax = btn.id === `max-${maximizedPanelId}`;
    btn.classList.toggle('active', isMax);
    btn.textContent = isMax ? '⤡' : '⛶';
    btn.title = isMax ? 'Zrušiť maximalizáciu' : 'Maximalizovať';
  });
  refreshVisibleLiveCharts();
}

function removePanel(id) {
  const wasMaximized = maximizedPanelId === id;
  if (wasMaximized) {
    document.getElementById('grid')?.classList.remove('has-maximized');
    maximizedPanelId = null;
  }
  const r = registry[id];
  if (r) {
    r.abortController?.abort();
    r.panelAbortController?.abort();
    try { thRemove(id); } catch(e) {}
    clearTimeout(r.viewSaveTimer);
    r.ro.disconnect();
    // Series cleanup must precede chart disposal; otherwise LWC queues a
    // repaint against an already disposed canvas.
    if (r.entryPriceLines) r.entryPriceLines.forEach(pl => { try { r.candleSeries.removePriceLine(pl); } catch(e){} });
    r.mainChart.remove();
    if (r.rsiChart)  r.rsiChart.remove();
    if (r.adxChart)  r.adxChart.remove();
    if (r.macdChart) r.macdChart.remove();
    if (r.ippChart) r.ippChart.remove();
    if (r.consensusChart) r.consensusChart.remove();
    delete registry[id];
    scheduleWsReconciliation();
  }
  document.getElementById(id)?.remove();
  if (wasMaximized) refreshVisibleLiveCharts();
  if (activePanelId === id) setActivePanel(null);
  saveLayout(); scheduleSidebarRender();
}

function clearAllPanels() {
  if (!confirm('Vymazať všetky grafy?')) return;
  [...document.querySelectorAll('.panel')].forEach(p => { if (p.id !== dockPanelId && p.id !== verdictPanelId) removePanel(p.id); });
  setActivePanel(null);
  saveLayout();
  setStatus('Grafy vymazané', '');
}

function parseTickerClipboardText(text) {
  const seen = new Set();
  return String(text || '')
    .split(/[\s,;]+/)
    .map(s => s.trim().toUpperCase())
    .map(s => s.replace(/^[^A-Z0-9]+|[^A-Z0-9.\-]+$/g, ''))
    .filter(s => /^[A-Z0-9][A-Z0-9.\-]{0,14}$/.test(s))
    .filter(s => {
      if (seen.has(s)) return false;
      seen.add(s);
      return true;
    });
}

function clearChartPanelsForImport() {
  [...document.querySelectorAll('.panel')]
    .filter(panel => !panel.id.startsWith('port-panel-') && panel.id !== dockPanelId && panel.id !== verdictPanelId && panel.querySelector('.p-sym'))
    .forEach(panel => removePanel(panel.id));
}

async function readTickerClipboard(signal) {
  let text = '';
  try {
    if (navigator.clipboard?.readText) text = await navigator.clipboard.readText();
  } catch(e) {}
  signal?.throwIfAborted();
  return parseTickerClipboardText(text || prompt('Vlož tickery oddelené čiarkou alebo novým riadkom.') || '');
}

// Spoločné otvorenie zoznamu tickerov ako 1d grafov. Používa import zo schránky
// aj košík grafov — bez tejto extrakcie by dva povrchy robili to isté dvoma
// mierne odlišnými spôsobmi (a jeden by zabudol napr. applyAllChartPortfolioFlags).
function openChartsForSymbols(symbols) {
  const tickers = [...new Set((symbols || [])
    .map(s => String(s || '').trim().toUpperCase()).filter(Boolean))].slice(0, 20);
  if (!tickers.length) return;
  switchMainTab('charts');
  const geometry = gridPanelGeometry();
  clearChartPanelsForImport();
  setActivePanel(null);
  const ids = tickers.map((symbol, i) => createPanel(chartDefaultPanelCfg(symbol, geometryForSlot(geometry, i))));
  saveLayout();
  applyAllChartPortfolioFlags();
  ids.forEach(id => loadChart(id));
  return ids;
}
async function fetchTickerSet(set, account, {limit = 20, signal} = {}) {
  const controller = new AbortController();
  const cancel = () => controller.abort(signal.reason);
  if (signal?.aborted) cancel();
  else signal?.addEventListener('abort', cancel, {once: true});
  const timeout = setTimeout(() => controller.abort(new Error('Vypršal čas načítania (25 s).')), 25000);
  try {
    controller.signal.throwIfAborted();
    // Clipboard and shared portfolio data may not support aborting the underlying work.
    const aborted = new Promise((_, reject) => {
      controller.signal.addEventListener('abort', () => reject(controller.signal.reason), {once: true});
    });
    return await Promise.race([requestTickerSet(set, account, limit, controller.signal), aborted]);
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', cancel);
  }
}

async function requestTickerSet(set, account, limit, signal) {
  if (set === 'clipboard') return (await readTickerClipboard(signal)).map(symbol => ({symbol}));
  if (set === 'earnings-week') {
    const data = await scannerCachedJson('earningsWidget:14', `${API}/api/earnings/calendar?days=14`, SCANNER_CLIENT_CACHE_MS.earningsWidget, false, signal);
    const sunday = new Date();
    sunday.setDate(sunday.getDate() + (7 - sunday.getDay()) % 7);
    const end = `${sunday.getFullYear()}-${String(sunday.getMonth() + 1).padStart(2, '0')}-${String(sunday.getDate()).padStart(2, '0')}`;
    return (data.items || []).filter(item => item.date && item.date <= end).map(item => ({symbol: item.ticker}));
  }
  if (set === 'attention') {
    const response = await fetch(`${API}/api/etoro/portfolio?account=${encodeURIComponent(account)}`, {signal});
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const {positions} = await response.json();
    await loadPortfolioAttention(false);
    return Object.values(groupPortRowsByTicker(positions || []))
      .filter(row => portfolioAttentionReasonsForRow(row).length);
  }
  if (set === 'earnings-recent') {
    const response = await fetch(`${API}/api/earnings/recent?days=14`, {signal});
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return ((await response.json()).items || []).map(item => ({symbol: item.ticker}));
  }
  const direction = set.endsWith('-up') ? 'up' : 'down';
  const portfolioOnly = set.startsWith('portfolio-');
  const response = await fetch(`${API}/api/movers?account=${encodeURIComponent(account)}&n=${limit}&direction=${direction}&portfolio_only=${portfolioOnly ? 1 : 0}`, {signal});
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return (await response.json()).movers || [];
}

// Kryptomeny pre filter „bez krypto“: typ z pozícií oboch účtov a z watchlistu,
// plus najbežnejšie coiny pre tituly, ktoré typ nemajú.
const CRYPTO_FALLBACK = new Set(['BTC','ETH','TRX','SOL','XRP','ADA','DOGE','BNB','LTC','DOT','AVAX','LINK','SHIB','XLM','BCH','ETC','MATIC','POL','UNI','ATOM','NEAR','APT','ALGO','HBAR','SUI','PEPE','TON']);
function isCryptoTicker(symbol) {
  const sym = String(symbol || '').toUpperCase();
  const typed = [...Object.values(etoroPositionsAll || {}).flat(), ...(watchlist || [])]
    .find(item => item && typeof item === 'object' && String(item.symbol || '').toUpperCase() === sym);
  const type = String(typed?.type || typed?.assetType || typed?.instrumentType || '').toLowerCase();
  return type ? type.includes('crypto') : CRYPTO_FALLBACK.has(sym.replace(/(-USD|USD)$/, ''));
}
function chartSetNoCrypto() {
  return document.getElementById('chart-set-no-crypto')?.checked !== false;
}
function saveChartSetNoCrypto(el) {
  try { localStorage.setItem('td_set_no_crypto', el.checked ? '1' : '0'); } catch (e) {}
}
// „z portfólia“: Top pohyby idú cez portfolio-* varianty (server filtruje
// pozície účtu), výsledky sa orežú na držané tituly oboch účtov.
function chartSetPortfolioOnly() {
  return document.getElementById('chart-set-portfolio')?.checked === true;
}
function saveChartSetPortfolio(el) {
  try { localStorage.setItem('td_set_portfolio', el.checked ? '1' : '0'); } catch (e) {}
}

let chartSetRequest = null;
// Šírka okienka podľa zobrazeného názvu sady — select sa inak naťahuje podľa
// najdlhšej položky, resp. ho orezáva max-width z HTML.
function fitChartSetSelect(select, label) {
  if (!label) { select.style.width = ''; select.style.maxWidth = '155px'; return; }
  const cs = getComputedStyle(select);
  const ctx = (fitChartSetSelect._c ||= document.createElement('canvas')).getContext('2d');
  ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
  const pad = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight) + 28;  // + šípka
  select.style.maxWidth = 'none';
  select.style.width = `${Math.ceil(ctx.measureText(label).width + pad)}px`;
}

async function openChartTickerSet(select) {
  const portfolioOnly = chartSetPortfolioOnly() && /^(movers|earnings)-/.test(select.value);
  const set = portfolioOnly ? select.value.replace(/^movers-/, 'portfolio-') : select.value;
  const label = (select.selectedOptions[0]?.textContent || '') + (portfolioOnly ? ' · z portfólia' : '');
  // Názov otvorenej sady ostáva v okienku cez prvú (prázdnu) položku — hodnota
  // sa vracia na '', aby šlo tú istú sadu vybrať znova (change by inak nevznikol).
  const placeholder = select.options[0];
  select.value = '';
  if (!set) return;
  placeholder.textContent = label;
  fitChartSetSelect(select, label);
  const resetSelect = () => {
    placeholder.textContent = 'Otvoriť sadu';
    fitChartSetSelect(select, null);
  };
  chartSetRequest?.abort();
  const request = new AbortController();
  chartSetRequest = request;
  const status = document.getElementById('chart-set-status');
  status.textContent = `Načítavam: ${label}…`;
  const account = activeAccount || '1';
  try {
    const movers = /^(movers|portfolio)-/.test(set);
    const cols = parseInt(document.getElementById('col-sel')?.value) || 2;
    const want = movers ? Math.max(2, cols * 2) : 20;
    const noCrypto = chartSetNoCrypto();
    let items = await fetchTickerSet(set, account, {limit: movers && noCrypto ? 20 : want, signal: request.signal});
    if (chartSetRequest !== request) return;
    if (activeMainTab !== 'charts' || (activeAccount || '1') !== account) {
      status.textContent = 'Sada sa neotvorila po zmene zobrazenia alebo účtu.';
      resetSelect();
      return;
    }
    if (noCrypto) items = items.filter(item => !isCryptoTicker(item.symbol));
    if (portfolioOnly && set.startsWith('earnings-')) {
      if (!_holdings) await loadHoldings();
      const held = new Set(Object.keys(_holdings || {}).map(normalizePortSymbol));
      items = items.filter(item => held.has(normalizePortSymbol(item.symbol)));
      if (chartSetRequest !== request) return;
    }
    if (movers) items = items.slice(0, want);
    if (!items.length) {
      status.textContent = set === 'clipboard' ? 'Schránka neobsahuje žiadne tickery.' : 'Sada neobsahuje žiadne tickery.';
      resetSelect();
      return;
    }
    if (movers) {
      const geometry = gridPanelGeometry();
      clearChartPanelsForImport();
      setActivePanel(null);
      items.forEach((m, i) => createPanel({
        ...chartDefaultPanelCfg(m.symbol),
        ...geometryForSlot(geometry, i),
        interval: '1d',
        moverChangePct: Number(m.change_pct),
        moverLastPrice: Number(m.last_close),
        moverPriceSource: m.price_source || null
      }));
      saveLayout();
      applyAllChartPortfolioFlags();
      loadAll();
    } else {
      openChartsForSymbols(items.map(item => item.symbol));
    }
    status.textContent = `Otváram grafy: ${Math.min(items.length, 20)}`;
  } catch (error) {
    if (chartSetRequest === request) {
      status.textContent = `Sadu sa nepodarilo načítať. ${error.message}`;
      resetSelect();
    }
  } finally {
    if (chartSetRequest === request) chartSetRequest = null;
  }
}

function openChartDisplaySettings(select) {
  const setting = select.value;
  select.value = '';
  if (setting === 'defaults') openChartDefaultsModal();
  if (setting === 'consensus') openConsensusSettingsModal();
}

// Jednorázový cache naplnený z batch fetchu — loadChart ho spotrebuje a zmaže
const _ohlcvBatchCache = new Map();
const OHLCV_BATCH_TTL_MS = 60_000;   // po minúte sú dáta na graf aj tak zastarané
const OHLCV_BATCH_MAX = 64;

// Kanonický kľúč batch odpovede. MUSÍ sa zhodovať s ohlcv_batch_key()
// v trading_backend.py — je to protokol, nie len lokálna cache.
// Indikátory sa zoraďujú, aby 'ema,rsi' a 'rsi,ema' dali ten istý kľúč.
function ohlcvBatchKey({ symbol, period, interval, ha, indicators, account, limit, before }) {
  const inds = String(indicators || '').split(',').filter(Boolean).sort().join(',');
  return `${symbol}|${period}|${interval}|${ha ? 1 : 0}|${inds}|${account}|${limit || 0}|${before || ''}`;
}

// Nekonzumované záznamy (zavretý panel, chyba pri renderi) tu inak zostanú
// navždy a neskôr ich prevezme iný panel s rovnakým kľúčom — hodiny staré dáta,
// prípadne z iného eToro účtu. Preto TTL aj strop veľkosti.
function ohlcvBatchSet(key, data) {
  _ohlcvBatchCache.set(key, { data, ts: Date.now() });
  if (_ohlcvBatchCache.size > OHLCV_BATCH_MAX) {
    for (const k of _ohlcvBatchCache.keys()) {
      _ohlcvBatchCache.delete(k);            // Map drží poradie vloženia → FIFO
      if (_ohlcvBatchCache.size <= OHLCV_BATCH_MAX) break;
    }
  }
}

function ohlcvBatchTake(key) {
  const hit = _ohlcvBatchCache.get(key);
  if (!hit) return null;
  _ohlcvBatchCache.delete(key);              // jednorázové použitie
  if (Date.now() - hit.ts > OHLCV_BATCH_TTL_MS) return null;
  return hit.data;
}

async function loadAll() {
  const panels = [...document.querySelectorAll('.panel')]
    .filter(p => !p.id.startsWith('port-panel-'))
    .filter(p => p.querySelector('.p-sym')?.value?.trim());

  if (!panels.length) return;
  // Vykresli posledný známy stav VŠETKÝCH panelov ešte pred batch fetchom —
  // inak by sa čakalo na sieť s prázdnymi panelmi (to je tá stena
  // "Načítava sa…" pri štarte). Panely, ktoré už dáta majú, sa nedotknú.
  panels.forEach(p => paintPanelSnapshot(p.id));
  setStatus(`Načítava ${panels.length} grafov…`, '');

  const acct = activeAccount || '1';
  const wizardInds = 'ema,ichimoku,rsi,adx,macd,bb,obv,stochrsi';

  // Zostav batch požiadavky
  const requests = panels.map(panel => {
    const sym      = panel.querySelector('.p-sym').value.trim().toUpperCase();
    const period   = 'auto';
    const interval = panel.querySelector('.interval-sel').value;
    const r        = registry[panel.id];
    const indParam = r ? getActiveIndicators(panel.id) : '';
    const allInds  = [...new Set([
      ...indParam.split(',').filter(Boolean),
      ...(r?.indicators?.wizard ? wizardInds.split(',') : []),
    ])].join(',');
    const ha       = r?.indicators?.ha ? 1 : 0;
    return {
      symbol: sym, period, interval, indicators: allInds, ha,
      account: acct, refresh: 0, limit: CHART_INITIAL_BARS, _id: panel.id,
    };
  });

  try {
    const resp = await fetch(`${API}/api/ohlcv/batch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ requests: requests.map(({ _id, ...r }) => r) }),
    });
    if (!resp.ok) throw new Error(`batch HTTP ${resp.status}`);
    const batchResult = await resp.json();

    // Naplň cache — loadChart si data vyzdvihne
    requests.forEach(req => {
      const key  = ohlcvBatchKey(req);
      const data = batchResult[key];
      if (data && !data.error) ohlcvBatchSet(key, data);
    });
  } catch(e) {
    console.warn('OHLCV batch zlyhalo, fallback na jednotlivé fetchy:', e);
    // cache zostane prázdna → loadChart fetchne normálne
  }

  // Vykresli všetky panely najprv z lokálnej cache, bez čakania na eToro markery.
  let done = 0;
  const ids = panels.map(p => p.id);
  const concurrency = Math.min(4, ids.length);
  let next = 0;
  async function worker() {
    while (next < ids.length) {
      const id = ids[next++];
      await loadChart(id, { refresh: 0, skipEtoro: true, noLiveAfter: true });
      setStatus(`Načítava grafy ${++done}/${ids.length}…`, '');
    }
  }
  await Promise.all(Array.from({ length: concurrency }, worker));
  setStatus(`OK cache  ${new Date().toLocaleTimeString('sk')}`, 'ok');

  // Potom ticho dotiahni aktuálne sviečky a eToro hodnoty/markery.
  (async () => {
    let liveDone = 0, liveNext = 0;
    async function liveWorker() {
      while (liveNext < ids.length) {
        const id = ids[liveNext++];
        await loadChart(id, { refresh: 1, silent: true, liveTailOnly: true });
        setStatus(`Live refresh ${++liveDone}/${ids.length}…`, '');
      }
    }
    await Promise.all(Array.from({ length: Math.min(3, ids.length) }, liveWorker));
    setStatus(`OK live  ${new Date().toLocaleTimeString('sk')}`, 'ok');
  })();
}

function setCols(n) {
  document.getElementById('grid').style.setProperty('--cols',n);
  localStorage.setItem('td_cols', n);
}
function setAutoRefresh(sec) {
  clearInterval(autoTimer); autoTimer = null;
  if (+sec>0) autoTimer = setInterval(loadAll, +sec*1000);
}

// ── História uzavretých obchodov (weekly overlay) ──
// Optional weekly closed-trade overlay. Does not alter OHLCV, orders or portfolio state.
const tradeHistoryOverlayCache = new Map();
const TRADE_HISTORY_TTL = 15 * 60 * 1000;
const TH_NS = 'http://www.w3.org/2000/svg';

function thWeeklyDate(raw) {
  const d = new Date(String(raw || ''));
  if (!Number.isFinite(d.getTime())) return null;
  const day = d.getUTCDay();
  d.setUTCDate(d.getUTCDate() - ((day + 6) % 7)); // Monday, UTC
  return d.toISOString().slice(0, 10);
}
function thChartDate(t) {
  if (typeof t === 'string') return t.slice(0, 10);
  if (typeof t === 'number') return new Date(t * 1000).toISOString().slice(0, 10);
  if (t && typeof t === 'object') return [t.year, String(t.month).padStart(2,'0'), String(t.day).padStart(2,'0')].join('-');
  return null;
}
function thNumber(v) { const n = Number(v); return Number.isFinite(n) ? n : null; }
function thSvg(tag, attrs) {
  const el = document.createElementNS(TH_NS, tag);
  Object.entries(attrs || {}).forEach(([k,v]) => el.setAttribute(k, String(v)));
  return el;
}
async function thFetch(account) {
  const key = String(account || '1');
  const cached = tradeHistoryOverlayCache.get(key);
  if (cached && Date.now() - cached.time < TRADE_HISTORY_TTL) return cached.promise;
  const today = new Date().toISOString().slice(0,10);
  const min = new Date();
  min.setUTCFullYear(min.getUTCFullYear() - 10);
  const url = `${API}/api/etoro/trade-history?account=${encodeURIComponent(key)}&minDate=${min.toISOString().slice(0,10)}&maxDate=${today}`;
  const promise = fetch(url).then(async response => {
    if (!response.ok) throw new Error(`História: HTTP ${response.status}`);
    return response.json();
  });
  tradeHistoryOverlayCache.set(key, {time:Date.now(), promise});
  try { return await promise; }
  catch(e) { tradeHistoryOverlayCache.delete(key); throw e; }
}
function thRemove(id) {
  const r = registry[id];
  if (!r) return;
  if (r.thRaf) cancelAnimationFrame(r.thRaf);
  if (r.thRangeHandler) {
    try { r.mainChart.timeScale().unsubscribeVisibleLogicalRangeChange(r.thRangeHandler); } catch(e) {}
  }
  if (r.thResize) r.thResize.disconnect();
  r.thRangeHandler = null; r.thResize = null; r.thRaf = null;
  r.thSvg?.remove(); r.thTooltip?.remove();
  r.thSvg = null; r.thTooltip = null;
}
function thSyncButton(id) {
  const r = registry[id], panel = document.getElementById(id);
  const button = document.getElementById('trade-history-' + id);
  if (!r || !panel || !button) return;
  const weekly = panel.querySelector('.interval-sel')?.value === '1wk';
  button.hidden = !weekly;
  button.classList.toggle('active', weekly && !!r.thEnabled);
  button.textContent = r.thEnabled ? '● HISTÓRIA' : '○ HISTÓRIA';
  button.title = weekly ? 'Zobraziť/skryť uzavreté obchody eToro' : 'Len weekly graf';
  if (!weekly) thRemove(id);
}
function thTooltip(event, trade, account, incomplete) {
  const pnl = thNumber(trade.netProfit), invested = thNumber(trade.investment);
  const pct = thNumber(trade.profitPct) ?? (invested ? pnl / invested * 100 : null);
  const fmt = n => n == null ? '—' : n.toLocaleString('sk-SK',{minimumFractionDigits:2,maximumFractionDigits:2});
  const tip = document.getElementById('th-floating-tooltip') || document.createElement('div');
  tip.id = 'th-floating-tooltip';
  tip.style.cssText = 'position:fixed;z-index:99999;pointer-events:none;background:#101b2d;color:#e5edf7;border:1px solid #42546b;border-radius:8px;padding:10px 13px;font:12px Inter,Arial,sans-serif;box-shadow:0 6px 24px #0009;max-width:300px;white-space:pre-line;';
  const signed = n => n == null ? '—' : (n>0?'+':'') + fmt(n);
  tip.textContent = [
    `${trade.symbol || ''} · účet ${account} · uzavretý obchod`,
    `Nákup: ${String(trade.openTimestamp||'').slice(0,10)} · ${fmt(thNumber(trade.openRate))} USD`,
    `Predaj: ${String(trade.closeTimestamp||'').slice(0,10)} · ${fmt(thNumber(trade.closeRate))} USD`,
    `Vklad: ${fmt(invested)} USD`,
    `Výsledok: ${signed(pnl)} USD (${signed(pct)} %)`,
    `Držanie: ${trade.daysHeld ?? '—'} dní`,
    incomplete ? 'Pozor: história eToro je neúplná.' : ''
  ].filter(Boolean).join('\n');
  document.body.appendChild(tip);
  tip.style.left = Math.max(8, Math.min(window.innerWidth - tip.offsetWidth - 8, event.clientX + 14)) + 'px';
  tip.style.top = Math.max(8, Math.min(window.innerHeight - tip.offsetHeight - 8, event.clientY + 14)) + 'px';
}
function thDraw(id) {
  const r = registry[id], panel = document.getElementById(id);
  if (!r || !panel || !r.thEnabled || panel.querySelector('.interval-sel')?.value !== '1wk') return;
  const svg = r.thSvg, candles = r._rawChartData || [];
  if (!svg || !candles.length) return;
  const host = document.getElementById('chart-' + id);
  const width = host.clientWidth, height = host.clientHeight;
  if (!width || !height) return;
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.replaceChildren();
  const candleTimes = candles.map(c => ({day:thChartDate(c.time), time:c.time})).filter(x => x.day);
  const findTime = date => {
    const day = thWeeklyDate(date);
    if (!day || !candleTimes.length) return null;
    // Match transaction to the corresponding weekly bar; never invent a price.
    let best = null, delta = Infinity;
    const target = Date.parse(day);
    for (const c of candleTimes) {
      const diff = Math.abs(Date.parse(c.day) - target);
      if (diff < delta) { delta = diff; best = c.time; }
    }
    return delta <= 7 * 86400000 ? best : null;
  };
  for (const trade of (r.thTrades || [])) {
    const entryPrice = thNumber(trade.openRate), exitPrice = thNumber(trade.closeRate);
    if (!(entryPrice > 0 && exitPrice > 0)) continue;
    const entryTime = findTime(trade.openTimestamp), exitTime = findTime(trade.closeTimestamp);
    if (entryTime == null || exitTime == null) continue;
    const x1 = r.mainChart.timeScale().timeToCoordinate(entryTime);
    const x2 = r.mainChart.timeScale().timeToCoordinate(exitTime);
    const y1 = r.candleSeries.priceToCoordinate(entryPrice);
    const y2 = r.candleSeries.priceToCoordinate(exitPrice);
    if (![x1,x2,y1,y2].every(Number.isFinite)) continue;
    if (Math.max(x1,x2) < -20 || Math.min(x1,x2) > width+20) continue;
    const color = thNumber(trade.netProfit) >= 0 ? '#20c997' : '#ff6479';
    const line = thSvg('line',{x1,y1,x2,y2,stroke:color,'stroke-width':2,'stroke-dasharray':'5 3',opacity:.9});
    svg.appendChild(line);
    const hit = thSvg('line',{x1,y1,x2,y2,stroke:'transparent','stroke-width':14,'pointer-events':'stroke'});
    const show = ev => thTooltip(ev,trade,r.thAccount,r.thIncomplete);
    hit.addEventListener('pointerenter',show);
    hit.addEventListener('pointermove',show);
    hit.addEventListener('pointerleave',()=>document.getElementById('th-floating-tooltip')?.remove());
    svg.appendChild(hit);
    for (const [x,y,c] of [[x1,y1,'#20c997'],[x2,y2,'#ff6479']]) {
      const dot = thSvg('circle',{cx:x,cy:y,r:5,fill:c,stroke:'#fff','stroke-width':1.3,'pointer-events':'all'});
      dot.addEventListener('pointerenter',show);
      dot.addEventListener('pointermove',show);
      dot.addEventListener('pointerleave',()=>document.getElementById('th-floating-tooltip')?.remove());
      svg.appendChild(dot);
    }
  }
}
function thSchedule(id) {
  const r = registry[id];
  if (!r || !r.thEnabled || r.thRaf) return;
  r.thRaf = requestAnimationFrame(() => { r.thRaf = null; thDraw(id); });
}
async function thRefresh(id) {
  const r = registry[id], panel = document.getElementById(id);
  if (!r || !r.thEnabled || !panel) return;
  thSyncButton(id);
  if (panel.querySelector('.interval-sel')?.value !== '1wk') return;
  const symbol = panel.querySelector('.p-sym')?.value.trim().toUpperCase();
  const account = String(activeAccount || '1');
  const seq = (r.thSeq || 0) + 1; r.thSeq = seq;
  const host = document.getElementById('chart-' + id);
  if (!host) return;
  if (!r.thSvg) {
    host.style.position = 'relative';
    const svg = thSvg('svg',{});
    svg.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;z-index:4;pointer-events:none;overflow:hidden;';
    host.appendChild(svg);
    r.thSvg = svg;
    r.thRangeHandler = () => thSchedule(id);
    r.mainChart.timeScale().subscribeVisibleLogicalRangeChange(r.thRangeHandler);
    r.thResize = new ResizeObserver(() => thSchedule(id));
    r.thResize.observe(host);
  }
  try {
    const response = await thFetch(account);
    if (!registry[id] || r.thSeq !== seq || !r.thEnabled) return;
    r.thAccount = account;
    r.thIncomplete = !!response.truncated;
    r.thTrades = (response.trades || []).filter(t => String(t.symbol||'').toUpperCase() === symbol);
    thSchedule(id);
  } catch (e) {
    console.warn('Trade history overlay:',e);
    if (r.thSeq === seq) {
      r.thTrades = [];
      thSchedule(id);
      if (typeof setStatus === 'function') setStatus('História obchodov: ' + e.message,'err');
    }
  }
}
function toggleTradeHistory(id) {
  const r = registry[id];
  if (!r) return;
  r.thEnabled = !r.thEnabled;
  r.thSeq = (r.thSeq || 0) + 1;
  if (!r.thEnabled) {
    thRemove(id);
    document.getElementById('th-floating-tooltip')?.remove();
  }
  thSyncButton(id);
  if (r.thEnabled) thRefresh(id);
}
function thOnChartLoaded(id) {
  thSyncButton(id);
  const r = registry[id];
  if (r?.thEnabled) thRefresh(id);
}
