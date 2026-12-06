let _newsTabLastGood = null;
let _newsTabRequest = null;
let _homeNewsSummaryRequest = null;
let _newsTranslationTimer = null;
let _newsTranslationRetries = 0;

function newsfeedAge(hours) {
  const value = Math.max(0, Number(hours) || 0);
  if (value < 1) return `${Math.max(1, Math.round(value * 60))} min`;
  if (value < 24) return `${Math.floor(value)} h`;
  return `${Math.floor(value / 24)} d`;
}

async function fetchPortfolioNews(force = false) {
  if (!force && _newsTabRequest) return _newsTabRequest;
  _newsTabRequest = (async () => {
    const response = await fetch(`${API}/api/news/portfolio`);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    _newsTabLastGood = data;
    return data;
  })();
  try { return await _newsTabRequest; }
  finally { _newsTabRequest = null; }
}

function newsfeedSafeUrl(value) {
  try {
    const parsed = new URL(String(value || ''));
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') return parsed.href;
    return '';
  } catch (e) { return ''; }
}

function newsfeedItemHtml(item, ticker = '') {
  const title = escHtml(item.title || '');
  const displayTitle = escHtml(item.title_sk || item.title || '');
  const tooltip = item.title_sk ? ` title="${title}"` : '';
  const url = newsfeedSafeUrl(item.url);
  const headline = url
    ? `<a class="newsfeed-title" href="${escHtml(url)}" target="_blank" rel="noopener noreferrer"${tooltip}>${displayTitle}</a>`
    : `<span class="newsfeed-title"${tooltip}>${displayTitle}</span>`;
  const key = item.url || ('title:' + String(item.title || '').trim().toLowerCase());
  const attrs = `data-news-key="${escHtml(key)}" data-news-ticker="${escHtml(ticker)}" data-news-title="${title}" data-news-url="${escHtml(item.url || '')}" data-news-kind="${escHtml(item.kind || 'wire')}"`;
  const isNew = _newsNewKeys.has(key);
  const dot = isNew ? '<span class="news-new-dot" title="Nov\u00e1 od tvojej poslednej n\u00e1v\u0161tevy Spr\u00e1v"></span>' : '';
  return `<div class="newsfeed-item${isNew ? ' is-new' : ''}" ${attrs}>${dot}<span class="news-sent"></span>${headline}<span class="newsfeed-meta">${escHtml(item.source || '')} \u00b7 ${escHtml(newsfeedAge(item.age_hours))}</span></div>`;
}

// Výsledky sentimentu sa držia v pamäti, aby prežili prekreslenie (zmena
// zoradenia, hľadanie) — inak by po prepnutí poradia farby zmizli.
const _newsSentimentResults = {};

function newsSentimentApply(root) {
  if (!root) return 0;
  let shown = 0;
  const counts = { bull: 0, bear: 0, neutral: 0 };
  for (const n of root.querySelectorAll('.newsfeed-item[data-news-kind="wire"]')) {
    const v = _newsSentimentResults[n.dataset.newsKey];
    const slot = n.querySelector('.news-sent');
    if (!v || !slot) continue;
    shown++;
    counts[v.label] = (counts[v.label] || 0) + 1;
    n.classList.remove('sent-bull', 'sent-bear', 'sent-neutral');
    n.classList.add(`sent-${v.label}`);
    slot.className = `news-sent ${v.label}`;
    slot.textContent = v.label === 'bull' ? '▲' : v.label === 'bear' ? '▼' : '·';
    slot.title = `bullish ${Math.round(v.bull * 100)} % · bearish ${Math.round(v.bear * 100)} % (Gemini Decision 1, len z titulku)`;
    newsDecisionFlagsApply(n, v);
  }
  if (shown) {
    const host = root.querySelector('.newsfeed-wrap') || root;
    let bar = host.querySelector(':scope > .news-sent-summary');
    if (!bar) { bar = document.createElement('div'); bar.className = 'news-sent-summary'; host.prepend(bar); }
    bar.innerHTML = `<span class="bull">▲ ${counts.bull} bullish</span><span class="bear">▼ ${counts.bear} bearish</span><span class="neutral">· ${counts.neutral} neisté</span>`;
    bar.title = 'Sentiment titulkov správ (Gemini Decision 1), komentáre sa nerátajú';
  }
  return shown;
}

// Strážca tézy a výsledok earnings (v2 hodnotenia): značky za titulkom.
// Rovnaké prahy ako server (flags) — riziko tézy aj slabé výsledky idú aj do Inboxu.
function newsDecisionFlagsApply(node, v) {
  node.querySelector('.news-flags')?.remove();
  const f = v?.flags;
  if (!f) return;
  const pct = x => `${Math.round((Number(x) || 0) * 100)} %`;
  const tags = [];
  if (f.thesis) tags.push(`<span class="news-flag risk" title="Možné riziko trvalej straty kapitálu (podvod, účtovníctvo, riedenie, súd, odchod vedenia…), pravdepodobnosť ${pct(v.thesis_risk)}. Over zdroj — nie je to predajný signál.">⚠ riziko tézy</span>`);
  if (f.earnings === 'beat') tags.push(`<span class="news-flag good" title="Výsledky nad očakávaním (${pct(v.beat)})">výsledky ▲</span>`);
  if (f.earnings === 'miss') tags.push(`<span class="news-flag bad" title="Výsledky pod očakávaním (${pct(v.miss)})">výsledky ▼</span>`);
  if (f.guidance === 'up') tags.push(`<span class="news-flag good" title="Zvýšený výhľad (${pct(v.guide_up)})">výhľad ↑</span>`);
  if (f.guidance === 'down') tags.push(`<span class="news-flag bad" title="Znížený výhľad (${pct(v.guide_down)})">výhľad ↓</span>`);
  if (!tags.length) return;
  const meta = node.querySelector('.newsfeed-meta');
  const wrap = document.createElement('span');
  wrap.className = 'news-flags';
  wrap.innerHTML = tags.join('');
  node.insertBefore(wrap, meta);
}

// Sentiment titulkov (Gemini Decision 1) — spúšťa ho len tlačidlo, nikdy samo.
// Komentáre sa nehodnotia. Uložené výsledky server vráti bez volania API.
async function newsSentimentRun(rootId, btn) {
  const root = document.getElementById(rootId);
  if (!root) return;
  const nodes = [...root.querySelectorAll('.newsfeed-item[data-news-kind="wire"]')];
  if (!nodes.length) { setStatus('Žiadne správy na ohodnotenie', 'warn'); return; }
  const label = btn?.textContent;
  if (btn) { btn.disabled = true; btn.textContent = '…'; }
  try {
    // Všetky agentúrne správy po dávkach (server berie najviac 60 naraz) — strážca
    // tézy musí vidieť celé portfólio, nie len prvých 60 titulkov.
    const items = nodes.map(n => ({ ticker: n.dataset.newsTicker, title: n.dataset.newsTitle, url: n.dataset.newsUrl }));
    let error = null;
    for (let i = 0; i < items.length; i += 60) {
      if (btn) btn.textContent = `${Math.min(i + 60, items.length)}/${items.length}…`;
      const r = await fetch(`${API}/api/news/sentiment`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ items: items.slice(i, i + 60) }) });
      if (!r.ok) throw new Error(r.statusText || String(r.status));
      const data = await r.json();
      Object.assign(_newsSentimentResults, data.results || {});
      error = data.error || error;
      newsSentimentApply(root);
    }
    const shown = newsSentimentApply(root);
    const risks = Object.values(_newsSentimentResults).filter(v => v?.flags?.thesis).length;
    setStatus(error ? `Sentiment čiastočne: ${error}` : `Sentiment: ${shown} správ${risks ? ` · riziko tézy: ${risks}` : ''}`, error ? 'warn' : 'ok');
  } catch (e) {
    setStatus(`Sentiment sa nepodarilo načítať: ${e.message}`, 'err');
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = label; }
  }
}

function newsfeedPnlHtml(row) {
  const pnl = Number(row.pnl);
  if (!Number.isFinite(pnl) || pnl === 0) return '';
  const pct = Number.isFinite(Number(row.pnl_pct)) ? ` (${pnl >= 0 ? '+' : ''}${Number(row.pnl_pct).toFixed(1)} %)` : '';
  const usd = `${pnl >= 0 ? '+' : '−'}$${Math.abs(pnl).toLocaleString('sk-SK', { maximumFractionDigits: 0 })}`;
  return `<em class="newsfeed-pnl ${pnl < 0 ? 'loss' : 'profit'}" title="P/L pozície, oba účty spolu">${usd}${pct}</em>`;
}

// ── Zoradenie, hľadanie, nové správy ────────────────────────────────────────
// Všetko len v prehliadači: voľba zoradenia a „videné“ správy v localStorage.
const NEWS_SORTS = {
  newest: 'Najnovšie',
  size:   'Veľkosť pozície',
  loss:   'Strata',
  count:  'Počet správ',
};
const NEWS_SEEN_KEY = 'td_news_seen';
const NEWS_SEEN_MAX = 1500;
let _newsNewKeys = new Set();
let _newsSeenFor = null;   // generated_at, pre ktorý sú _newsNewKeys spočítané
let _newsSearch = '';

function newsNewLabel(n) {
  return n === 1 ? '1 nová' : n >= 2 && n <= 4 ? `${n} nové` : `${n} nových`;
}

function newsSortMode() {
  try { const v = localStorage.getItem('td_news_sort'); if (v && NEWS_SORTS[v]) return v; } catch (e) {}
  return 'newest';
}

function newsItemKey(item) {
  return item.url || ('title:' + String(item.title || '').trim().toLowerCase());
}

// Nové = kľúč, ktorý pri poslednej návšteve nebol. Prvá návšteva vôbec nič
// neoznačí (bez histórie by bolo „nové“ všetko, čo je šum). Kľúče sa uložia
// hneď, takže pri ďalšej návšteve sú bodky len pri tom, čo medzitým pribudlo.
function newsMarkNew(data) {
  if (!data || _newsSeenFor === data.generated_at) return;
  _newsSeenFor = data.generated_at;
  const keys = [];
  for (const row of (data.tickers || [])) for (const item of (row.items || [])) keys.push(newsItemKey(item));
  let seen = null;
  try { seen = JSON.parse(localStorage.getItem(NEWS_SEEN_KEY) || 'null'); } catch (e) {}
  const seenSet = new Set(Array.isArray(seen) ? seen : []);
  _newsNewKeys = Array.isArray(seen) ? new Set(keys.filter(k => !seenSet.has(k))) : new Set();
  const merged = [...new Set([...keys, ...seenSet])].slice(0, NEWS_SEEN_MAX);
  try { localStorage.setItem(NEWS_SEEN_KEY, JSON.stringify(merged)); } catch (e) {}
}

function newsSortedRows(rows, mode) {
  const minAge = row => Math.min(...(row.items || []).map(i => Number(i.age_hours)).filter(Number.isFinite), Infinity);
  const name = row => String(row.name || row.ticker || '').toLowerCase();
  const list = [...rows];
  const cmp = {
    newest: (a, b) => minAge(a) - minAge(b),
    size:   (a, b) => (Number(b.amount) || 0) - (Number(a.amount) || 0),
    loss:   (a, b) => (Number(a.pnl) || 0) - (Number(b.pnl) || 0),
    count:  (a, b) => (b.items || []).length - (a.items || []).length,
  }[mode];
  if (cmp) list.sort((a, b) => cmp(a, b) || name(a).localeCompare(name(b)));
  return list;
}

function newsSetSort(value) {
  try { localStorage.setItem('td_news_sort', value); } catch (e) {}
  if (_newsTabLastGood) newsRerender();
}

function newsSetSearch(value) {
  _newsSearch = String(value || '').trim().toUpperCase();
  const root = document.getElementById('news-view');
  for (const sec of (root?.querySelectorAll('.newsfeed-row') || [])) {
    const t = sec.dataset.ticker || '', n = sec.dataset.name || '';
    // Názov firmy až od 3 znakov — inak „NV“ nájde aj „ASML Holding NV“.
    const byName = _newsSearch.length >= 3 && n.includes(_newsSearch);
    sec.hidden = Boolean(_newsSearch) && !t.includes(_newsSearch) && !byName;
  }
}

function newsRerender() {
  const root = document.getElementById('news-view');
  if (!root || !_newsTabLastGood) return;
  root.innerHTML = newsfeedRender(_newsTabLastGood, Number(_newsTabLastGood.errors) > 0);
  newsSentimentApply(root);
  newsSetSearch(_newsSearch);
  const input = root.querySelector('.news-search');
  if (input && _newsSearch) input.value = _newsSearch;
}

function newsfeedRender(data, stale = false) {
  const mode = newsSortMode();
  const tickers = newsSortedRows(data.tickers || [], mode);
  const rows = tickers.map(row => {
    const wire = (row.items || []).filter(item => item.kind === 'wire');
    const commentary = (row.items || []).filter(item => item.kind === 'commentary');
    let extra = '';
    if (commentary.length) extra = `<details class="newsfeed-commentary"><summary>\u010fal\u0161ie (${commentary.length})</summary>${commentary.map(i => newsfeedItemHtml(i, row.ticker)).join('')}</details>`;
    const newCount = (row.items || []).filter(i => _newsNewKeys.has(newsItemKey(i))).length;
    const newBadge = newCount ? `<span class="news-new-count" title="Nové od poslednej návštevy">${newsNewLabel(newCount)}</span>` : '';
    const cryptoLabel = row.asset_type === 'crypto' ? ' <span class="newsfeed-crypto-label">Krypto</span>' : '';
    return `<section class="newsfeed-row" data-ticker="${escHtml(String(row.ticker || '').toUpperCase())}" data-name="${escHtml(String(row.name || '').toUpperCase())}">
      <a class="btn mini newsfeed-ticker ticker-link" ${tickerLinkAttrs(row.ticker)} title="${escHtml(row.name || row.ticker)}"><strong>${escHtml(row.ticker)}${cryptoLabel}</strong><span>${escHtml(row.name || row.ticker)}</span>${newsfeedPnlHtml(row)}${newBadge}</a>
      <div>${wire.map(i => newsfeedItemHtml(i, row.ticker)).join('')}${extra}</div>
    </section>`;
  }).join('');
  let without = '';
  if (data.without_news && data.without_news.length) without = `<div class="newsfeed-without">Bez spr\u00e1vy: ${data.without_news.map(ticker => escHtml(ticker)).join(', ')}</div>`;
  let retry = '';
  if (stale) retry = '<button type="button" class="btn mini" onclick="loadNewsTab(true)">Sk\u00fasi\u0165 znova</button>';
  retry += ' <button type="button" class="btn mini" onclick="newsSentimentRun(\'news-view\', this)" title="Ohodnotí titulky správ cez Gemini Decision 1: bullish/bearish, riziko tézy a výsledky earnings (prekonali/nesplnili, výhľad). Riziká sa objavia aj v Investor Inboxe. Spustí sa len týmto tlačidlom; komentáre sa nehodnotia.">Sentiment</button>';
  let staleNote = '';
  if (stale) staleNote = '<span>neaktualizovan\u00e9</span>';
  const count = Number(data.wire_count) || 0;
  const newTotal = _newsNewKeys.size;
  const newNote = newTotal ? ` · <strong class="news-new-total">${newsNewLabel(newTotal)}</strong>` : '';
  const intro = `${count} titulov s významnou správou · posledných 7 dní${newNote}`;
  const sortSel = `<select class="sel news-sort" aria-label="Zoradenie správ" title="Zoradenie" onchange="newsSetSort(this.value)">${
    Object.entries(NEWS_SORTS).map(([k, v]) => `<option value="${k}"${k === mode ? ' selected' : ''}>${v}</option>`).join('')}</select>`;
  const search = `<input type="search" class="news-search" placeholder="Hľadať ticker…" aria-label="Hľadať ticker" oninput="newsSetSearch(this.value)">`;
  let content = rows;
  if (!content) content = '<div class="home-empty">Za posledn\u00fdch 7 dn\u00ed sa nena\u0161la spr\u00e1va k dr\u017ean\u00fdm titulom.</div>';
  return `<div class="newsfeed-wrap"><div class="newsfeed-head"><span>${intro}</span><span class="newsfeed-tools">${search} ${sortSel} ${staleNote} ${retry}</span></div>${content}${without}</div>`;
}

function newsApplyTranslations(root, data) {
  const translations = new Map();
  for (const row of data.tickers || []) {
    for (const item of row.items || []) {
      if (item.title_sk) translations.set(item.title, item.title_sk);
    }
  }
  // Update just the title nodes so an automatic refresh keeps the current view.
  for (const headline of root.querySelectorAll('.newsfeed-title')) {
    const original = headline.parentElement.dataset.newsTitle;
    const translated = translations.get(original);
    if (translated && headline.textContent !== translated) {
      headline.textContent = translated;
      headline.title = original;
    }
  }
}

function newsScheduleTranslationRefresh(pending) {
  if (!pending) {
    clearTimeout(_newsTranslationTimer);
    _newsTranslationTimer = null;
    return;
  }
  if (activeMainTab !== 'news' || _newsTranslationTimer !== null || _newsTranslationRetries >= 3) return;
  _newsTranslationTimer = setTimeout(() => {
    _newsTranslationTimer = null;
    if (activeMainTab !== 'news') return;
    _newsTranslationRetries++;
    loadNewsTab(false, true);
  }, 20000);
}

async function loadNewsTab(retry = false, silent = false) {
  const root = document.getElementById('news-view');
  if (!root) return;
  if (!silent) {
    if (_newsTabLastGood) root.innerHTML = newsfeedRender(_newsTabLastGood, Number(_newsTabLastGood.errors) > 0);
    else root.innerHTML = '<div class="newsfeed-wrap"><div class="home-empty">Na\u010d\u00edtavam spr\u00e1vy...</div></div>';
  }
  try {
    const data = await fetchPortfolioNews(retry);
    if (!root.isConnected || (silent && activeMainTab !== 'news')) return;
    if (silent) newsApplyTranslations(root, data);
    else {
      newsMarkNew(data);
      newsRerender();
    }
    newsScheduleTranslationRefresh(data.title_sk_pending);
  } catch (error) {
    if (!root.isConnected) return;
    if (silent) {
      newsScheduleTranslationRefresh(_newsTabLastGood?.title_sk_pending);
      return;
    }
    if (_newsTabLastGood) root.innerHTML = newsfeedRender(_newsTabLastGood, true);
    else root.innerHTML = `<div class="newsfeed-wrap"><div class="home-empty">Spr\u00e1vy sa nepodarilo na\u010d\u00edta\u0165. <button type="button" class="btn mini" onclick="loadNewsTab(true)">Sk\u00fasi\u0165 znova</button></div></div>`;
  }
}

async function loadHomeNewsSummary() {
  const button = document.getElementById('news-summary-link');
  if (!button) return;
  try {
    if (!_homeNewsSummaryRequest) _homeNewsSummaryRequest = fetchPortfolioNews();
    const data = await _homeNewsSummaryRequest;
    _homeNewsSummaryRequest = null;
    if (!button.isConnected) return;
    const count = Number(data.wire_count) || 0;
    button.textContent = `Spr\u00e1vy: ${count} titulov s v\u00fdznamnou spr\u00e1vou \u2192 otvori\u0165`;
    button.hidden = count === 0;
  } catch (error) {
    _homeNewsSummaryRequest = null;
    if (button.isConnected) button.hidden = true;
  }
}
