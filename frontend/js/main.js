// ── MAIN (INIT) ──────────────────────────────────────────────────────────────
// Jediný modul s top-level exec kódom: init IIFE, window.* exposures pre HTML
// onclick, globálne document listenery, WS watchdog, sidebar resize. Načítava sa
// POSLEDNÝ — všetky deklarácie z ostatných modulov už existujú. Súčasť splitu
// dashboard.js (pôvodný monolit týmto zaniká).

window.toggleSidebar = toggleSidebar;
window.toggleUiMode = toggleUiMode;

// Prepíš loadPortData aby použil port-inner-{pid} aj pre 'main'
// renderPortPanel už to robí správne

// ── PORTFOLIO PANEL ──────────────────────────────────────────────────────────

// Watchdog: ak 60s nepríde žiadny tick na otvorenom WS, ceny sú podozrivo stale
setInterval(() => {
  if (etoroWs && etoroWs.readyState === 1 && wsAuthenticated) {
    if (wsSubscribed.size > 0 && _wsLastTickMs && Date.now() - _wsLastTickMs > 60000) setWsStatus('connecting');
  }
}, 15000);

document.addEventListener('mousedown', e => {
  if (!ddEl.contains(e.target) && !e.target.classList.contains('p-sym')) { closeDropdown(); ddHovered = false; }
  if (!sbDdEl.contains(e.target) && e.target.id !== 'sb-input') closeSbDd();
});
ddEl.addEventListener('mouseenter', () => ddHovered = true);
ddEl.addEventListener('mouseleave', () => ddHovered = false);

document.addEventListener('keydown', e => {
  if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && e.code === 'KeyK') {
    e.preventDefault();
    openTickerPalette();
    return;
  }
  if (document.getElementById('ticker-palette').open) return;
  if (e.key === 'Escape' && maximizedPanelId) toggleMaximizePanel(maximizedPanelId);
});

function openTickerPalette() {
  const palette = document.getElementById('ticker-palette');
  const input = document.getElementById('ticker-palette-input');
  const options = new Set([currentContextTicker(), ...watchlist.map(item => item.symbol)]);
  for (const data of Object.values(portfolioAccountData)) {
    for (const row of data?.positions || []) options.add(row.symbol);
  }
  document.getElementById('ticker-palette-symbols').replaceChildren(...[...options]
    .map(normalizeTickerDestination).filter(Boolean).sort().map(ticker => new Option(ticker)));
  if (!palette.open) {
    input.value = normalizeTickerDestination(currentContextTicker());
    updateTickerPalette();
    palette.showModal();
  }
  input.focus();
  input.select();
}

function updateTickerPalette() {
  const input = document.getElementById('ticker-palette-input');
  const ticker = normalizeTickerDestination(input.value);
  input.setCustomValidity(input.value.trim() && !ticker ? 'Zadaj platný ticker.' : '');
}

function submitTickerPalette(event) {
  event.preventDefault();
  const input = document.getElementById('ticker-palette-input');
  const ticker = normalizeTickerDestination(input.value);
  if (!ticker) return;
  const action = event.submitter?.value || 'predictive';
  document.getElementById('ticker-palette').close();
  openTickerDestination(ticker, action);
}

// ── ETORO MARKERY ────────────────────────────────────────────────────────────

(async function init() {
  setWsStatus('connecting'); // okamžite — WS sa spustí po async inicializácii
  const cols = localStorage.getItem('td_cols') || '2';
  document.getElementById('grid').style.setProperty('--cols', cols);
  document.getElementById('col-sel').value = cols;
  loadLogoMap();
  watchlist = loadWatchlist();
  renderSidebar();
  // Preset dropdown, watchlist sync a nastavenia prahov sú nezávislé — paralelne
  await Promise.all([refreshPresetDropdown(''), syncWatchlistFromServer(), loadDashSettings(), loadPortfolioTickerTags(), loadChartDefaults(), loadConsensusSettings()]);

  // Načítaj layout — spracuj grafy aj portfolio panely
  for (const cfg of loadLayout()) {
    if (cfg.type === 'portfolio') addPortfolioPanel();
    else if (cfg.symbol) createPanel(cfg);
  }

  // Aplikuj tému a tint podľa aktívneho účtu hneď pri štarte
  isLightMode = localStorage.getItem('td_theme') === 'light';
  applyTheme();
  applyUiMode();
  // Graphite vzhľad: CSS visí na html[data-graphite="1"], ktorý nastaví už
  // inline skript v <head> (bez bliknutia). Checkbox len zrkadlí a ukladá stav.
  const graphiteToggle = document.getElementById('graphite-charts-toggle');
  if (graphiteToggle) {
    graphiteToggle.checked = document.documentElement.dataset.graphite === '1';
    graphiteToggle.addEventListener('change', () => {
      if (graphiteToggle.checked) document.documentElement.dataset.graphite = '1';
      else delete document.documentElement.dataset.graphite;
      localStorage.setItem('td_graphite', graphiteToggle.checked ? '1' : '0');
    });
  }
  // Košík grafov prežíva reload — lišta sa musí obnoviť pri štarte, inak by
  // vyklikané tickery ostali v localStorage bez viditeľného spôsobu, ako ich
  // otvoriť alebo vyčistiť.
  renderBasketBar();
  try {
    const noCrypto = document.getElementById('chart-set-no-crypto');
    if (noCrypto) noCrypto.checked = localStorage.getItem('td_set_no_crypto') !== '0';
    const portfolioOnly = document.getElementById('chart-set-portfolio');
    if (portfolioOnly) portfolioOnly.checked = localStorage.getItem('td_set_portfolio') === '1';
    const entryLabels = document.getElementById('chart-entry-labels');
    if (entryLabels) entryLabels.checked = entryLabelsEnabled();
  } catch (e) {}
  // Snapshot portfólia sa periodicky obnoví, aby sa živý odhad nemohol
  // rozísť s eToro (nameraný drift +$37 pri extrapolácii bez resyncu).
  startPortfolioResync();
  const requestedParams = new URLSearchParams(window.location.search);
  const requestedTab = requestedParams.get('tab');
  const requestedTicker = requestedParams.get('ticker');
  if (['predictive', 'charts', 'verdict'].includes(requestedTab) && normalizeTickerDestination(requestedTicker)) {
    openTickerDestination(requestedTicker, requestedTab);
  } else if (requestedTab === 'risk') {
    switchMainTab('portfolio');
  } else if (requestedTab === 'history' && typeof isAdvancedUiMode === 'function' && !isAdvancedUiMode()) {
    switchMainTab('portfolio');
  } else if (['home','charts','portfolio','history','predictive','scanner','verdict','news'].includes(requestedTab)) {
    switchMainTab(requestedTab);
  } else {
    // Bez ?tab= parametra je Home defaultný pristávací tab — treba ho reálne
    // vyrenderovať (na rozdiel od Grafov nemá vlastný obsah naplnený inde).
    switchMainTab('home');
  }

  loadMemProfileChip();   // fire-and-forget — viditeľnosť vypnutých vrstiev
  setTimeout(async () => {
    startBackgroundPrefetch();   // fire-and-forget, nezávislé
    // Jediná reálna závislosť: header portfóliá potrebujú zoznam účtov.
    const etoroInit = (async () => {
      await loadEtoroAccounts();
      await loadHeaderPortfolioAccounts();
    })();
    // Týchto 5 úloh je navzájom nezávislých —
    // pôvodný sekvenčný vodopád zdržiaval štart o súčet všetkých latencií.
    await Promise.all([
      loadAll(),
      loadHoldings(),
      refreshWatchlistPrices(),
      loadEtoroWatchlistId(),
      etoroInit,
    ]);
    const mainPortState = getPortState('main');
    if (!mainPortState.data) {
      if (portfolioAccountData[mainPortState.account]) {
        mainPortState.data = portfolioAccountData[mainPortState.account];
      } else {
        loadPortData('main');
      }
    }
    // Predhrej Scanner sekvenčne cez cache nezávislú od DOM, až po kritickom štarte.
    setTimeout(async () => {
      try { await loadDipStatus(); } catch(e) { /* non-critical */ }
      try { await loadInvestorInbox(); } catch(e) { /* non-critical */ }
      try { await loadEarningsCalendarWidget(); } catch(e) { /* non-critical */ }
      try {
        await scannerCachedJson(
          'weeklyPlan',
          `${API}/api/investor/plan`,
          SCANNER_CLIENT_CACHE_MS.weeklyPlan,
        );
      } catch(e) { /* non-critical */ }
      try {
        await scannerCachedJson(
          'scannerResults',
          '/api/scanner/nasdaq/results',
          SCANNER_CLIENT_CACHE_MS.scannerResults,
        );
      } catch(e) { /* non-critical */ }
      // Predhrej aj Históriu a Verdikt, aby sa pri prvom otvorení vykreslili bez čakania.
      try { await renderHistoryView(); } catch(e) { /* non-critical */ }
      try { await initVerdictView(); } catch(e) { /* non-critical */ }
      // Analytika: iba dátový fetch (nie initCharts()/renderCharts() — chart séria
      // vznikne až pri prvom otvorení tabu), loadData() cache pri otvorení nájde sama.
      try { await pc_prefetchChartData(); } catch(e) { /* non-critical */ }
    }, 2000);
    refreshWatchlistNames();   // len dopĺňa chýbajúce názvy — netreba naň čakať
    // Subscribe existujúce watchlist tickery na WS
    for (const item of watchlist) {
      cacheInstrumentId(item.symbol, item.instrumentId);
    }
    initWebSocket();
    // Subscribe na WS po krátkej pauze (WS potrebuje čas na connect)
    setTimeout(async () => {
      for (const item of watchlist) await wsSubscribeSymbol(item.symbol);
    }, 3000);
  }, 200);
})();
// ── SIDEBAR RESIZE ───────────────────────────────────────────────────────────
(function() {
  const resizer  = document.getElementById('sb-resizer');
  const sidebar  = document.getElementById('sidebar');
  const MIN_W = 150, MAX_W = 400;
  let startX, startW;

  // Obnov uloženú šírku
  const saved = localStorage.getItem('td_sb_width');
  if (saved) {
    const w = parseInt(saved);
    sidebar.style.width = w + 'px';
    document.documentElement.style.setProperty('--sb-width', w + 'px');
  }
  applySidebarCollapsed(localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === '1');

  resizer.addEventListener('mousedown', e => {
    if (document.body.classList.contains('sidebar-collapsed')) return;
    startX = e.clientX;
    startW = sidebar.offsetWidth;
    resizer.classList.add('dragging');
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';

    function onMove(e) {
      const w = Math.min(MAX_W, Math.max(MIN_W, startW + e.clientX - startX));
      sidebar.style.width = w + 'px';
      document.documentElement.style.setProperty('--sb-width', w + 'px');
    }
    function onUp() {
      localStorage.setItem('td_sb_width', sidebar.offsetWidth);
      resizer.classList.remove('dragging');
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
    }
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  });
  window.addEventListener('resize', () => {
    if (typeof syncChartDockPosition === 'function') syncChartDockPosition();
  });
})();
// ── CHART DOCK RESIZE ────────────────────────────────────────────────────────
// Dock ostáva pri načítaní vždy zatvorený (žiadny reštart na starý ticker) —
// obnovuje sa len uložená šírka pre prípad, že ho používateľ znova otvorí.
(function() {
  const resizer = document.getElementById('dock-resizer');
  const dock = document.getElementById('chart-dock');
  if (!resizer || !dock) return;
  const MIN_W = 280;
  const maxDockWidth = () => Math.max(MIN_W, window.innerWidth - 80);
  let startX, startW;

  const saved = localStorage.getItem('td_dock_width');
  if (saved) {
    const w = Math.min(maxDockWidth(), Math.max(MIN_W, parseInt(saved)));
    document.documentElement.style.setProperty('--dock-width', w + 'px');
  }

  resizer.addEventListener('mousedown', e => {
    startX = e.clientX;
    startW = dock.offsetWidth;
    resizer.classList.add('dragging');
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';

    function onMove(e) {
      const w = Math.min(maxDockWidth(), Math.max(MIN_W, startW - (e.clientX - startX)));
      document.documentElement.style.setProperty('--dock-width', w + 'px');
    }
    function onUp() {
      localStorage.setItem('td_dock_width', dock.offsetWidth);
      resizer.classList.remove('dragging');
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
    }
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  });
})();

// ── SCANNER NOTES RESIZE ─────────────────────────────────────────────────────
(function() {
  const MIN_W = 220, DEFAULT_W = 400;
  const maxNotesWidth = () => Math.max(MIN_W, Math.floor(window.innerWidth * 0.6));

  window.initScannerNotesResize = function() {
    const resizer = document.getElementById('scanner-notes-resizer');
    const panel = document.querySelector('.scanner-notes-panel');
    if (!resizer || !panel) return;

    const saved = parseInt(localStorage.getItem('td_scanner_notes_width'));
    const restored = Number.isFinite(saved) ? saved : DEFAULT_W;
    panel.style.setProperty('--scanner-notes-width', Math.min(maxNotesWidth(), Math.max(MIN_W, restored)) + 'px');
    if (resizer.dataset.bound) return;
    resizer.dataset.bound = '1';

    resizer.addEventListener('mousedown', e => {
      const startX = e.clientX;
      const startW = panel.offsetWidth;
      resizer.classList.add('dragging');
      document.body.style.cursor = 'col-resize';
      document.body.style.userSelect = 'none';

      function onMove(e) {
        const w = Math.min(maxNotesWidth(), Math.max(MIN_W, startW - (e.clientX - startX)));
        panel.style.setProperty('--scanner-notes-width', w + 'px');
      }
      function onUp() {
        localStorage.setItem('td_scanner_notes_width', panel.offsetWidth);
        resizer.classList.remove('dragging');
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
        document.removeEventListener('mousemove', onMove);
        document.removeEventListener('mouseup', onUp);
      }
      document.addEventListener('mousemove', onMove);
      document.addEventListener('mouseup', onUp);
    });
  };
})();

// ── PORTFOLIO SIDE COLUMN RESIZE ─────────────────────────────────────────────
// Main portfolio places insights on the right; embedded panels keep the left.
(function() {
  const MIN_W = 280, DEFAULT_W = 320;
  const maxSideWidth = () => Math.max(MIN_W, Math.floor(window.innerWidth * 0.35));

  window.initPortSideResize = function(pid) {
    const cont = document.getElementById('port-inner-' + pid);
    if (!cont) return;
    const resizer = cont.querySelector('.port-side-resizer');
    const panel = cont.querySelector('.port-side-col');
    if (!resizer || !panel) return;

    const saved = parseInt(localStorage.getItem('td_port_side_width'));
    const restored = Number.isFinite(saved) ? saved : DEFAULT_W;
    panel.style.setProperty('--port-side-width', Math.min(maxSideWidth(), Math.max(MIN_W, restored)) + 'px');
    if (resizer.dataset.bound) return;
    resizer.dataset.bound = '1';

    resizer.addEventListener('mousedown', e => {
      const startX = e.clientX;
      const startW = panel.offsetWidth;
      resizer.classList.add('dragging');
      document.body.style.cursor = 'col-resize';
      document.body.style.userSelect = 'none';

      function onMove(e) {
        const reversed = getComputedStyle(panel.parentElement).flexDirection === 'row-reverse';
        const delta = (e.clientX - startX) * (reversed ? -1 : 1);
        const w = Math.min(maxSideWidth(), Math.max(MIN_W, startW + delta));
        panel.style.setProperty('--port-side-width', w + 'px');
      }
      function onUp() {
        localStorage.setItem('td_port_side_width', panel.offsetWidth);
        resizer.classList.remove('dragging');
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
        document.removeEventListener('mousemove', onMove);
        document.removeEventListener('mouseup', onUp);
      }
      document.addEventListener('mousemove', onMove);
      document.addEventListener('mouseup', onUp);
    });
  };
})();

// ══ Predictive Chart JS ══

// Make pc_ vars accessible cross-script via window
Object.defineProperty(window, 'pc_realChartInst', {get: () => pc_realChartInst, set: v => pc_realChartInst = v});
Object.defineProperty(window, 'pc_predChartInst', {get: () => pc_predChartInst, set: v => pc_predChartInst = v});

// close dropdown on outside click
document.addEventListener('mousedown', e => {
  if (!e.target.closest('#tickerInput') && !e.target.closest('#tickerDropdown')) {
    pc_closeDropdown();
  }
});

// ── Overlay indicators ───────────────────────────────────────────────────────

// ── Subpanel oscillator ───────────────────────────────────────────────────────

// ── View switcher ────────────────────────────────────────────────────────────

// ── Earnings warnings + Analytika context ──────────────────────

// enter key handled in onTickerKeydown

// Daily panel resize
(function() {
  const resizer = document.getElementById('dailyResizer');
  const col     = document.getElementById('dailyCol');
  if (!resizer || !col) return;
  const widthKey = 'td_predictive_daily_col_width';
  const savedWidth = Number(localStorage.getItem(widthKey));
  if (Number.isFinite(savedWidth) && savedWidth > 0) {
    col.style.width = Math.max(120, Math.min(600, savedWidth)) + 'px';
  }
  let startX, startW;
  resizer.addEventListener('mousedown', e => {
    startX = e.clientX;
    startW = col.offsetWidth;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    function onMove(e) {
      const w = Math.max(120, Math.min(600, startW + e.clientX - startX));
      col.style.width = w + 'px';
      if (pc_dailyChartInst) pc_dailyChartInst.applyOptions({ width: document.getElementById('dailyChart').offsetWidth });
      if (pc_dailyMainInst) pc_dailyMainInst.applyOptions({ width: Math.max(1, document.getElementById('dailyMainChart').offsetWidth) });
    }
    function onUp() {
      localStorage.setItem(widthKey, String(col.offsetWidth));
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
    }
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  });
})();

// Expose predictive functions globally for HTML onclick
window.pc_applyOverlays = pc_applyOverlays;
window.pc_toggleIndicator = pc_toggleIndicator;
window.setSignalSegmentHorizon = setSignalSegmentHorizon;
window.pc_closeDropdown = pc_closeDropdown;
window.pc_renderDropdown = pc_renderDropdown;
window.pc_renderSidebar = pc_renderSidebar;
document.addEventListener('visibilitychange', () => {
  syncMarketBreadthRetry();
  if (!document.hidden) refreshVisibleLiveCharts();
});
window.pc_selectTicker = pc_selectTicker;
window.loadData = loadData;
window.toggleBacktest = toggleBacktest;
window.togglePredictiveModelChart = togglePredictiveModelChart;
window.exportSnapshot = exportSnapshot;
window.switchView = switchView;
window.pc_applyOverlays = pc_applyOverlays;
window.onTickerInput = onTickerInput;
window.onTickerKeydown = onTickerKeydown;
window.pc_selectTicker = pc_selectTicker;
window.pc_closeDropdown = pc_closeDropdown;
window.wlSelect = wlSelect;
window.wlAddCurrent = wlAddCurrent;
window.wlRemove = wlRemove;
window.openChecklist = openChecklist;
window.closeChecklist = closeChecklist;
window.runChecklist = runChecklist;
window.refreshOpportunities = refreshOpportunities;
window.runNasdaqScanner = runNasdaqScanner;
window.loadNasdaqScannerResults = loadNasdaqScannerResults;
window.importDipExcel = importDipExcel;
window.renderScannerView = renderScannerView;
window.openScannerTicker = openScannerTicker;
window.importChecklistCSV = importChecklistCSV;
window.addToChecklist = addToChecklist;
window.removeFromChecklist = removeFromChecklist;
window.loadTickerFromChecklist = loadTickerFromChecklist;
restorePredictiveTicker();
// init
// initCharts(); // deferred until tab switch
// wlRender() called on tab switch
// loadData(); // deferred until tab switch

(function() {
  const box = document.getElementById('ttBox');
  document.addEventListener('mouseover', e => {
    const el = e.target.closest('[data-tip]');
    if (!el) { box.style.display = 'none'; return; }
    box.textContent = el.getAttribute('data-tip');
    box.style.display = 'block';
  });
  document.addEventListener('mousemove', e => {
    if (box.style.display === 'none') return;
    const x = e.clientX + 12;
    const y = e.clientY - box.offsetHeight - 8;
    box.style.left = Math.min(x, window.innerWidth - 240) + 'px';
    box.style.top  = Math.max(y, 8) + 'px';
  });
  document.addEventListener('mouseout', e => {
    if (!e.target.closest('[data-tip]')) box.style.display = 'none';
  });
})();
