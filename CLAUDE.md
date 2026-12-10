# Trading Dashboard — Claude Code Context

Local trading dashboard for eToro account monitoring + technical analysis. Single-user, deployed on Render.com with a persistent `/data` disk. UI is Slovak, code/identifiers English.

**User trading profile (premisa pre feature decisions):** obchody na 12+ mesiacov, pozície sa prioritne zatvárajú až po ročnom časovom teste (SR daňové oslobodenie), niektoré bežia 3+ roky. 90D validácia signálov je analytický checkpoint, nie obchodný horizont. Týždenný smer modelovej sviečky je pri tomto horizonte šum — UI ho má prezentovať ako kontext, nie ako signál.

## DIP scoring on the server (Finviz Elite), 2026-10-23

`refresh_dip_from_finviz_elite(trigger)` requests `https://elite.finviz.com/export.ashx`
with env-only `auth=FINVIZ_API_KEY`. One scoring-template request per screener from
`DATA_ROOT/finviz_screeners.json`; only v/f/ft/o are kept, pagination r is dropped.
Defaults: `v=151&f=idx_ndx&o=ticker` and
`v=150&f=cap_midover,fa_peg_u2,sh_insidertrans_pos&ft=4&o=peg`.
The user verified production template CSV availability on 2026-10-23 and the
154-column export on 2026-10-24. The old cookie/HTML fetch below is a legacy local fallback.

`DIP_EXPORT_COLUMNS` maps LONG headers by name, never position:
Forward P/E -> Fwd P/E; P/Free Cash Flow -> P/FCF; EPS Growth This Year -> EPS This Y;
EPS Growth Next Year -> EPS Next Y; Sales Growth Quarter Over Quarter -> Sales Q/Q;
Current Ratio -> Curr R; Total Debt/Equity -> Debt/Eq; Performance (Half Year) -> Perf Half;
50-Day Simple Moving Average -> SMA50; 200-Day Simple Moving Average -> SMA200;
52-Week High -> 52W High; Relative Strength Index (14) -> RSI; Relative Volume -> Rel Volume;
Return on Invested Capital -> ROIC; Operating Margin -> Oper M;
Sales Year Over Year TTM -> Sales YoY TTM; EPS Year Over Year TTM -> EPS YoY TTM;
LT Debt/Equity -> LTDebt/Eq. Other field names stay unchanged. Either missing LONG
TTM header aborts before saving scores. Percentage columns become fractions: signed
percent strings and plain CSV percent points are divided by 100 once. RSI, relative
volume, beta, prices and ratios stay numeric. No magnitude-based guessing.

`compute_dip_scores_v3` and `DIP_RULES_VERSION = 3` reproduce build_v3.py rules;
`DipServerScoringRegressionTests` embeds 14 workbook rows. Missing values deliberately
score as zero (missing Fwd P/E earns 6 points); components.missing_inputs exposes this
known flaw. All rule awards are retained for future measured tuning; Beta adds only to TA.

Workbook bug found 2026-10-23: 198/200 TA rows referenced another ticker's Data row
(HONA used F, BKNG used KDP). Median TOTAL error 10 points; 45 tickers crossed DIP 95.
The old backlog -12 claim checked arithmetic sums, not ticker references. Server FA
and TA take one ticker row, guarded by golden and cross-row independence tests.
Ranking is stable TOTAL-descending; first occurrence wins, all screeners are recorded.

Atomic snapshots: DATA_ROOT/dip_history/YYYY-MM-DD.json.gz, retained indefinitely,
same-day overwrite. Includes normalized raw inputs (null for missing), components,
scores, rules_version and screener provenance. Snapshot succeeds before score save;
existing daily-cache preparation and ROIC enrichment follow. Consumer thresholds stay unchanged.

**Full columns and held symbols (2026-10-24):** scoring keeps the saved v=151/v=150
template requests: only these contain both TTM fields. Separate sequential v=152,
`c=0,1,...,199` requests read all columns for every screener plus cached Stock/ETF
holdings from both accounts through `t=` chunks of at most 50. No eToro fetch.
History adds `full_columns` to scored rows, `_held` for unscored held symbols,
and `_unscored` for any other rows appearing between exports. All original column
names are kept; obvious numbers are normalized, explicit `%` becomes a fraction,
empty/`-` becomes null, dates/text stay strings. `dip_scores.json` stays unchanged.
`_finviz_elite_get` shares the manual HTTPS finviz.com-only redirect handling;
the key is scrubbed from errors. A full-export or lookup-write failure is logged
and recorded in `state.full_columns`, but does not block score publication.

Atomic `DATA_ROOT/finviz_elite_quotes.json` is the compact current lookup for all
fetched symbols. Lookup normalization strips `.US`, maps US class `.A`/`.B` to
`-A`/`-B`, skips foreign dotted suffixes, and maps returned rows back to original
held symbols (so BRK.B and ADI.US remain those keys). Scored aliases also remain.
Partial failures retain previous lookup entries with their original `fetched_at`;
readers ignore records older than 72 hours. Requests and snapshots are sequential,
under the existing refresh single-flight lock; no new background workers.

Existing scanner scheduler refreshes weekdays five minutes before scanner time
(currently 23:25 UTC before 23:30). Late weekday starts catch up. dip_elite_state.json
records the scheduled date atomically before network I/O. Completed attempts, including
failures, are not repeated automatically. Interrupted attempts before publication retry
after restart; scores metadata scheduled_day recovers publication without a second save.
Manual refresh can retry a failed attempt.
No key means no scheduled refresh. A single-flight lock covers both triggers.
POST /api/scanner/dip/elite-refresh refreshes manually; GET /api/scanner/dip/elite-status
reports configuration, last attempt, counts, current source and next schedule.
Errors are scrubbed; the key is never persisted or returned. Scanner shows source and
age; the button appears only with a configured key. XLSX import remains a fallback.

## Stack

- **Backend:** FastAPI (Python 3.14), Uvicorn, pandas/numpy, scikit-learn, yfinance, hmmlearn
- **eToro proxy:** stdlib HTTPServer on `localhost:8765`, started as background thread from `trading_backend.py` (do NOT run as separate process in prod)
- **Frontend:** vanilla HTML/CSS/JS, Lightweight Charts 5.2.0, SheetJS for XLSX import — no build step
- **Storage:** `/data` (Render disk) holds `presets.json`, `predictive_signals_log.json`, `predictive_weights_log.json`, `scanner_notes.json`, `news_cache/`, `cache/{ohlcv,portfolio,instruments}`
- **Auth:** HTTP Basic via `DASH_USER` / `DASH_PASS` env. `/api/public/*` uses token-based auth (`PUBLIC_API_TOKEN`), header-only: `Authorization: Bearer` or `X-API-Token`. Query-string tokens were removed entirely (they leak into logs/history).

## Layout

```
backend/
  trading_backend.py   # FastAPI app, all routes, indicators, predictive engine (~4100 LOC)
  etoro_proxy.py       # eToro REST proxy (port 8765), in-process thread
frontend/
  trading_dashboard.html
  dashboard.css
  js/                  # frontend split — klasické <script> tagy, zdieľaný globálny
    core.js            #   scope (žiadne ES moduly/bundler). Load order = poradie v HTML:
    live.js            #   core → live → portfolio → watchlist → scanner → predictive
    portfolio.js       #   → verdict → charts → main. main.js je JEDINÝ s top-level
    watchlist.js       #   exec kódom (init IIFE, window.* exposures) a ide posledný;
    scanner.js         #   ostatné súbory obsahujú len deklarácie, takže na ich
    predictive.js      #   vzájomnom poradí nezáleží (runtime lookup cez globálny scope).
    verdict.js         #   Servuje ich GET /js/{fname} s whitelistom _JS_MODULES.
    charts.js
    main.js
docs/
  MANUAL.md            # Markdown user manual
trading_backend.py     # thin entrypoint shim for Render (imports backend/.)
render.yaml            # web service + 1GB persistent disk at /data
requirements.txt
.python-version        # pinned Python 3.14.3 (runtime.txt nefunguje — Render ho ignoruje; PYTHON_VERSION env var tiež nastavená)
```

## Commands

```bash
# Local dev (proxy starts as a thread)
python backend/trading_backend.py
# → http://127.0.0.1:8766

# Local without basic auth: leave DASH_USER unset
# Production fails-closed: requires DASH_USER + DASH_PASS when RENDER=1

# Render redeploy: push to main, Render auto-deploys

# ?v= cache-bust token: bumpne všetky tagy naraz (voliteľný vlastný token ako arg)
scripts/bump_cache_token.sh [token]

# Pre-commit hook (auto-bump tokenu pri zmene frontend JS/CSS) — aktivácia raz na klon:
git config core.hooksPath .githooks
```

There are three test layers. `python frontend_smoke.py` drives a real browser
(Playwright via system Edge, dev-only, deliberately NOT in `requirements.txt`)
and is the ONLY thing that exercises frontend code at runtime — it opens all 7
tabs, loads a ticker in Analytika and Verdikt, and fails on an uncaught
exception or a rendered error string. It exists because two real regressions on
2026-09-03 passed `node --check` AND the whole Python suite and only showed up
on a click. **Opening a tab is not enough** — the decision bar and the Verdikt
cards only render once a ticker is loaded, and a version of this test without
that step was green against a deliberately planted regression. `scripts/check_global_refs.py`
(wired into `.githooks/pre-commit`) is the cheap static half: it blocks a commit
that deletes a global another module still calls. It cannot see stale bindings
INSIDE a function — that class needs the browser test.
`python test_regressions.py` contains focused unit/regression checks for cache isolation, atomic disk writes and public API auth/snapshot behavior. `python smoke_test.py` boots the app in-process and hits the core endpoints (200 + response shape). Run both after backend changes; eToro-dependent smoke endpoints are a tolerated tier because they need proxy credentials. For remote: `BASE_URL=https://... SMOKE_AUTH=user:pass python smoke_test.py`. Beyond that, verify by driving the UI.

## Working conventions

- **GitHub is the first source of truth.** Before reading implementation state or making any change, run `git status`, fetch the remote, and compare the current checkout with `origin/main`. The user regularly changes the repository outside Codex threads, so never assume the local checkout or an earlier session handoff is current. Preserve unrelated local changes while synchronizing.
- **Push completed work.** When a requested change is finished and its relevant checks pass, commit and push the task-owned changes to GitHub instead of leaving them only in the local checkout. Stage explicit task files only; never include unrelated local edits, notes, generated files, or backups. If a safe push is blocked by remote changes, synchronize first and resolve the task-owned branch without overwriting user work.
- **Partial edits over rewrites.** I read the file, change the relevant block, leave the rest alone unless asked.
- **Test between changes.** I report the specific symptom or error rather than describing what I think should happen.
- **Decisions on me when trade-offs are unclear.** Architecture / UX choices: propose options + a default, don't ask a stream of clarifying questions.
- **Pragmatic stopping.** If the working solution covers 80% of cases and the remaining 20% needs major rework, stop and ask.
- **No new files unless asked.** Edit existing modules. Output goes to `/mnt/user-data/outputs/` only when I explicitly request a deliverable.
- **Slovak for UI strings**, English for everything else (identifiers, comments, errors). Both are fine in commit messages.

## Critical pitfalls (don't reintroduce)

These were already in the codebase and need to stay fixed:

- **Bump `?v=` after every `frontend/js/*.js` or CSS change.** `trading_dashboard.html` loads every module with a cache-busting query param (one shared token, e.g. `?v=20260702-split8`) and the responses are `Cache-Control: immutable`. Forgetting to bump means browsers keep the old JS while serving new HTML — features silently missing. Bump ALL tags at once via `scripts/bump_cache_token.sh` (never just the changed file). The `.githooks/pre-commit` hook does this automatically when a commit touches frontend JS/CSS — but only on clones where `git config core.hooksPath .githooks` was run, so don't RELY on it; check the token before push. The lizard icon token is intentionally separate.
- **New frontend module = 3 places.** A new file under `frontend/js/` must be added to `_JS_MODULES` whitelist in `trading_backend.py` AND as a `<script>` tag in `trading_dashboard.html` (before `main.js`). The smoke test fetches every script tag from the index, so a missing route fails fast.
- **`main.js` is the only module with top-level exec code** (init IIFE, `window.*` exposures, document listeners, WS watchdog) and must stay the LAST script tag. All other modules contain only declarations — cross-file calls resolve at runtime through the shared global scope of classic scripts, so their relative order is irrelevant; a top-level statement referencing another module's `let/const` is the only ordering hazard (TDZ).
- **eToro sidebar list v `core.js` je legacy no-op.** Duplicitný `renderEtoroList` + mŕtvy `updateEtoroSort` boli odstránené (2026-07-07; pôvodná poznámka tu mala prehodené definície — prvá/mŕtva bola tá SO sort controls). `#etoro-list-inner` v HTML neexistuje, takže `loadEtoroPositions`/`renderEtoroList` sú fail-soft no-op; ostávajú kvôli call-sites pri prepínaní účtov. Ak by sa sidebar list niekedy vracal, treba dorobiť markup aj sort UI.
- **Chrome má 3 vrstvy (2026-07-07): `#hdr` (kontrastná hlavná lišta s tabmi) → `#toolbar` (workspace skupiny) → sub-lišty tabov.** `#main-tabs` žije priamo v `#hdr` (nie v `#main`); workspace ovládanie (preset/LOAD ALL/movers/stĺpce) je v samostatnom `#toolbar` pod headerom. Segmentované skupiny = `.tb-group` (mikro `.tb-label` + `.tb-items`) + `.tb-sep` oddeľovač — ten istý vzor používajú sub-lišty: Analytika `.controls`, Scanner `.scanner-actions`, Portfólio `.port-toolbar`, História `.tool-toolbar`, Verdikt `.verdict-toolbar`. Nové ovládacie prvky v lištách vkladaj do existujúcej `.tb-group` (alebo pridaj novú skupinu s labelom), nie voľne vedľa skupín. `#hdr-status` + `mem-profile-chip` sú v `.tb-right` workspace lišty. Current look is `glass` (Glass Terminal, 2026-07 handoff): token set in `html[data-variant="glass"]` + component overrides at the END of `dashboard.css`, all scoped `:where(html[data-variant="glass"] body)` — zero extra specificity (state classes like `.panel.error-state`, `.portfolio-held.profit/loss`, `.tag-panel-*` must keep winning). Rollback of the whole redesign = switch the attribute back to `odvazna`. Chart canvas colors live in JS (`getChartTheme()` in charts.js), not CSS — keep them in sync with `--bg` when changing the variant.
- **CSS custom property aliases must be re-declared per override scope.** Aliases such as `--green` and `--border2` resolve their `var()` references on the element where they are declared. Graphite overrides variables on `body` and re-declares those aliases there.
- **Bump verzie schémy cache je pri nespoľahlivých zdrojoch DEŠTRUKTÍVNA operácia.** `INSIGHTS_SCHEMA_VERSION` 16→17 (2026-08-04) zneplatnil všetky uložené insights payloady, aby sa prejavila nová FMP vetva pri `price_target`. Lenže časť tickerov nový fetch nedokázala obnoviť — Finnhub free tier cieľ pre veľa titulov nedá, Yahoo z Render IP prejde len občas, FMP má vlastné limity. GOOG mal hodinu predtým platných 421,79 zo zdroja `yahoo+av` a po bumpe ostal prázdny; zmizol z karty, z čiary na grafe aj zo stĺpca `Cieľ` v Portfóliu. **Správne poradie je: najprv doplniť prenos poľa zo starého záznamu, až potom bumpnúť verziu.** Insights write path teraz cieľ prenáša (`carried_from` drží pôvodný čas), takže jedna neúspešná obnova ho už nezmaže — rovnaký vzor treba použiť pre každé pole z fail-soft zdroja, ktoré sa nedá spoľahlivo zopakovať. Platí všeobecne: „teraz sa nepodarilo" NIE JE „neexistuje".
- **Každý indikátor MUSÍ mať `min_periods` — bez neho pandas vráti číslo aj z troch sviečok a nikto sa nedozvie, že to nie je ten indikátor.** Najdrahší nález 2026-08-19: `ewm(span=200, adjust=False)` bez `min_periods` dával „EMA200" z 52 týždňov, a keďže `adjust=False` nasadzuje priemer PRVOU hodnotou, výsledok kopíroval cenu. MSFT ukazoval EMA200 481,87 pri cene 481,63 v scanneri, 432 v Analytike a 393 v Grafoch — tri čísla pre ten istý ticker v ten istý deň, žiadne z nich EMA200. Váha úvodnej sviečky: pri 52 sviečkach 59,5 %, pri 104 35,3 %, pri 300 5,0 % — presne to poradie tých troch čísel. **EMA sa neustáli pri svojej perióde, ale okolo 3× periódy** (EMA10 potrebuje 35 sviečok, EMA20 70, EMA50 173, EMA200 691, aby seed klesol pod 0,1 %). Preto sa viditeľne rozišla len EMA200. `calc_ema` teraz `min_periods=period`; rovnaká diera bola v `calc_atr` a `calc_macd` (opravené), RSI/ADX/Ichimoku/StochRSI/Bollinger ju nikdy nemali. `IndicatorWarmupRegressionTests` stráži CELÚ triedu — nový indikátor bez `min_periods` tam spadne. Vedomá výnimka: `pos_52w` má `min_periods=20` zámerne (dokumentované pri ňom).
- **Indikátory sa počítajú z CELEJ histórie, orezáva sa až POTOM.** `get_ohlcv` kedysi orezal sviečky na viditeľné okno pred výpočtom, hoci cache drží až 1000 a vlastný komentár tvrdil opak. Analytika si ich prepočítavala z ~104 zobrazených sviečok a jej denná vetva pýtala `"6mo"` = 130 sviečok, takže sľubovaný 300-sviečkový warm-up nikdy neexistoval. **EMA s `adjust=False` je závislá od toho, KDE séria začína, takže dve rôzne dĺžky dajú dve rôzne čísla z tých istých dát** — zhoda naprieč pohľadmi preto vyžaduje rovnaký zdroj AJ rovnaké okno (`_FULL_HISTORY_CANDLES`). Indikátorové série sa pred odoslaním orežú na rozsah zobrazených sviečok (`_trim_indicators_to_candles`), inak sa rozšíri doména hlavného grafu a rozsynchronizujú sa subpanely (viď pitfall -4 nižšie). Ichimoku `ichi_sa`/`ichi_sb` sa orezáva len zľava — 26 periód dopredu je zámer.
- **NaN kdekoľvek v payloade zabije CELÝ endpoint — Starlette serializuje s `allow_nan=False`.** Prejaví sa to na frontende ako `JSON.parse: unexpected character at line 1 column 1` (prišla 500 HTML stránka, nie JSON), čo vôbec nevyzerá ako problém s číslami. Stalo sa hneď po zavedení `min_periods`: backtest prechádza rezy histórie, tie najstaršie nemali nahriate ATR a `predict_next_candle` vrátil NaN. **Druhá, tichšia časť tej istej chyby: `NaN >= prev_close` je vždy `False`, takže sa každá nepoužiteľná predikcia počítala ako „dole" a ťahala `direction_accuracy` nadol** — chýbajúca predikcia nie je nesprávna predikcia, patrí preskočiť. `_json_safe()` na výstupe `/api/chart` prevedie zvyšné NaN na `null` a cesty k nim VYPÍŠE do logu; je to poistka proti výpadku celej záložky, nie náhrada opravy pri zdroji. `/api/ohlcv` mal ochranu vždy (`safe()` → `None`), preto vtedy padla len Analytika a nie Grafy.
- **eToro a yfinance NIE SÚ zameniteľné zdroje — rozdiel je 7,5 % a nevysvetlený.** Zmerané 2026-08-19 cez `GET /api/diagnostics/ema200/{symbol}` (endpoint existuje presne na toto — postaví obe cesty vedľa seba a prepočíta ich aj na spoločnom okne, takže odlíši vplyv ZDROJA od vplyvu DĹŽKY histórie): NFLX na rovnakom 522-týždňovom okne dal z yfinance EMA200 77,44 a z eToro 83,72. Aktuálne ceny pritom sedia na 0,5 %, takže rozdiel je v staršej histórii — pravdepodobne iná úprava o splity/dividendy alebo CFD kótovanie, **overené to nie je**. Referenciou je eToro (tam sú pozície, ten graf používateľ číta), takže z neho počítajú Grafy, Analytika aj EMA200 scan. Tickery mimo eToro univerza padnú v EMA200 scane späť na yfinance a riadok to prizná značkou `yf` — miešať zdroje v jednom rebríčku sa smie len viditeľne.
- **Nový eToro endpoint `/api/v1/data/instruments/{id}/candles` NIE JE náhrada za `/market-data/.../history/candles` — overené 2026-10-07.** eToro ho ohlásilo ako „price candles are live on the public API" a vyzerá ako oficiálna, čistejšia cesta. Nie je. Na NFLX (`instrumentId` 1127) ten istý týždeň 2020-01-26: starý endpoint (ten, ktorý appka používa cez proxy) close **34,49**, nový **344,91** — presne 10×, NFLX mal split 10:1. **Nový endpoint históriu o splity NEUPRAVUJE.** Prepnutie by vyrobilo falošný 90 % prepad v deň splitu — rovnaký mechanizmus ako MNST nižšie, len desaťnásobný: rozbije EMA200, RSI aj C1–C4 (c2 aj c4 by triviálne prešli → falošný BUY). Ďalšie rozdiely zo živej schémy: `volume: null` v celej vzorke (c3 by nefungovalo vôbec), `side: "bid"` (bid, nie posledný obchod) a je to **dávkový archív, nie živý feed** — 2026-10-07 bola posledná weekly sviečka z 2026-09-20, `loadedAt` 2026-09-29. **Užitočný je naopak `/candles/coverage`**: vráti `firstCandle`/`lastCandle`/počet per interval. NFLX: `1w` od 2002 (1252 sviečok), `1d` len od 2018 (2005) — denná história je PLYTŠIA než týždenná, čo by bez coverage nikto nepredpokladal. Uzatvára to aj časť otázky z 2026-08-19: weekly EMA200 (ustálenie ~691 sviečok) má v eToro dosť histórie, takže 7,5 % rozdiel voči yfinance nespôsobila plytká história. Coverage sa hodí na diagnostiku hĺbky pred akýmkoľvek novým výpočtom; zdroj sviečok NEMENIŤ, kým nový endpoint nebude upravený o splity a nebude mať objem — a vtedy to overiť znova na tom istom týždni, nie podľa ohlásenia.
- **C1–C4 zostávajú na yfinance — ZMERANÉ rozhodnutie, neprepínať bez nového podnetu (2026-08-19).** Všetky štyri podmienky sú pomery alebo normalizované veličiny (c1 `|close−ema20|/close` s ATR-škálovanou toleranciou, c2 RSI, c3 smer sviečky + `vol/vol_ma`, c4 z-score), takže **cenová hladina na skóre nemá vplyv: posun cien o 7,5 % pri rovnakom tvare krivky dal 100 % zhodu skóre**. Jediný citlivý vstup je OBJEM v c3 — a ten sa vykráti len ak je meraný konzistentne (konštantný podiel brokerského objemu na burzovom → tiež 100 % zhoda; ±25 % vlastného šumu → 80 %). Prechod na eToro by teda na cenovej strane nezískal nič, na objemovej by vymenil veličinu za inú (nie lepšiu), **rozdelil by 90D validáciu na dve metodiky** (rovnaký problém ako miešanie `rules_version`) a stratil tickery mimo eToro. Používateľ signál zo scannera aj tak overuje na grafe a v Analytike — scanner je vyhľadávacia vrstva, nie zdroj čísla, podľa ktorého sa obchoduje.
- **Secrets stay in env.** `etoro_proxy.py` previously had `api_key` / `user_key` hard-coded → leaked when repo was public. Read from `os.getenv("ETORO_API_KEY_1")` etc. with no in-source fallback containing real values. `PUBLIC_API_TOKEN` likewise. The public portfolio endpoint reuses the same processed snapshot as the Portfolio tab; do not add a parallel raw-cache calculation path.
- **Cache identity and writes matter.** Backtest cache identity includes an OHLCV fingerprint, not only the last date/row count. Disk JSON/gzip cache writes must remain temp-file + `os.replace()` atomic and use the striped file lock shared with reads.
- **AI export is private and read-only.** `GET /api/assistant/export` remains behind normal Basic Auth (never add it under `/api/public/*`). **Exportuje sa VŽDY len jeden účet, default `?account=1`; zlúčenie účtov je zakázané** — účet 2 (Nelkin, ~15 rokov, pasívne ETF) má inú stratégiu a zlúčenie podľa tickeru je stratové (loty sa už nedajú rozlíšiť). Parameter prijíma iba `1`/`2`, inak 400. `analysis_scope.account` + `accounts_merged:false` nesú túto identitu v payloade. Schema `1.7` adds unchanged scanner `entry_zone` to positions and their shared BUILD block; it is a single full weekly diagnostic for Stock/ETF only: keep `open_lots`, but use one normalized `attention_items` list instead of exporting overlapping Plan/Inbox prose. Separate priority candidates from scanner-only watch candidates, retain a reason for highly ranked-but-not-selected tickers, and keep total/exported position counts plus cash reserved for pending buys explicit. Do not expose eToro API keys, account IDs, `positionId`, `orderId`, raw cache payloads, or force a portfolio refresh from this route.
- **Don't duplicate `/api/search`.** There were two routes with the same path returning different shapes (`list` vs `{results: [...]}`). FastAPI keeps the first; the second is dead, and clients expecting the other shape silently break (predictive autocomplete).
- **Don't redefine `calc_adx` / `calc_rsi` / `calc_macd` / `calc_ichimoku` / `calc_stoch_rsi`.** The file had two sets — the second `calc_adx` returns a DataFrame, the first returns a tuple. Anything unpacking `_adx, _di, _di2 = calc_adx(df)` will silently get column-name strings → NaN columns → ADX disabled. Keep one definition each, near the top, used by both predictive and `/api/ohlcv`.
- **Profit/loss colouring uses `pos.pnl >= 0`, not rate comparison.** `pos.openRate <= lastClose` is wrong for short positions, leveraged trades, and ignores fees. The `pos.pnl` field from eToro is the source of truth.
- **Portfólio tabuľka: všetky P/L bunky aj SPOLU riadok renderujú z `_livePnl`, nie zo snapshot `pos.pnl`.** WS live ceny mutujú `currentRate`/`dailyPnl` priamo na pozíciách, ale odhad P/L žije v `pos._livePnl` (snapshot `pos.pnl` ostáva ako baseline pre `estimatePositionLivePnl`). Kedysi per-trade view renderoval snapshot pnl a SPOLU riadok sa po WS tickoch vôbec nepatchol → riadky ukazovali −58 a SPOLU −30 a prepínanie per ticker/per trade "prepočítavalo" čísla. SPOLU bunky majú `data-port-total` a `updatePortfolioTotalsDom(pid,state)` ich prepočítava z `getFilteredPositions` pri každom ticku — nový P/L stĺpec/súčet musí ísť tou istou cestou.
- **Summary computation must be unified.** `get_etoro_positions` and `get_portfolio` previously computed `invested` / `equity` slightly differently (one included `ext_costs`, one didn't), so sidebar and Portfolio tab showed different equity. Extract one helper and call it from both.
- **`get_public_portfolio` computes summary like the others.** It must NOT just return `port.get("equity")` raw — that field is unreliable; equity is computed as `cash + invested + total_pnl`.
- **JS: predictive tab uses `pc_*` functions.** Overlay checkboxes in `trading_dashboard.html` must call `pc_applyOverlays()`, NOT `applyOverlays()` (which is the dashboard panel function and crashes when called without args).
- **JS: chart options come from `getPcChartOpts()`.** Don't spread a non-existent `pc_CHART_OPTS` — it silently becomes default LWC theme (white background in dark mode).
- **LWC v5 marker hover uses IDs, not candle time.** Every interactive marker must
  have a stable `id` and matching metadata. Read it from
  `param.hoveredInfo.objectId` (with `hoveredObjectId` only as a compatibility
  fallback). Time-based matching shows a tooltip anywhere on the same candle
  and must not be reintroduced.
- **Use the shared `attachMarkerTooltip()` helper.** Standard panels keep metadata
  in `registry[id]._markerMeta`; Predictive keeps it in `pc_markerMeta`. The
  shared `.pc-marker-tip` CSS intentionally serves both.
- **Crosshair mode is `LightweightCharts.CrosshairMode.MagnetOHLC`.** Keep the
  named enum in both `makeChart()` / `applyChartTheme()` and
  `getPcChartOpts()`; do not replace it with a numeric enum value. Programmatic
  crosshair synchronization continues to use `setCrosshairPosition()` and is
  independent of the mouse magnet mode.
- **InstrumentTypeID:** eToro uses 5=Stocks, 6=ETF, 10=Crypto, 1=Currencies, 2=Commodities, 4=Indices. `ALLOWED_INSTRUMENT_TYPES` and `type_map` in `get_portfolio` must agree. Verify against live data before changing.
- **Currency conversion — OPRAVENÉ 2026-12-10.** Cena inštrumentu je v jeho mene (NOVO-B.CO v DKK), eToro `pnL` v USD. `_position_price_fx()` odvodí USD za jednotku ceny z čísel samotnej pozície, `(amount × páka ± pnl) / (units × currentRate)`; odchýlka do 3 % sa berie ako presne 1, aby americké tituly ostali nedotknuté. Pozícia ho nesie ako `priceFx`. Backend ním násobí `dailyPnl`, frontend živý odhad P/L (`estimatePositionLivePnl`) aj denné P/L (`positionPriceFx`). Predtým bolo denné P/L NOVO $9,83 namiesto $0,71 z eToro. Fallback `currentRate` (Python, iba keď eToro rate chýba) to stále ignoruje.
- **Portfólio snapshot sa musí obnoviť aj v paneli, nie len v hlavičke (2026-12-10).** `resyncPortfolioSnapshots()` kedysi menil len `portfolioAccountData`. Panel Portfólia má vlastné `portState[pid].data`, takže tabuľka aj cash ostali na snapshote z načítania stránky, ktorý mohol byť z 24 h serverovej cache. Výsledok bol rozdiel ~$100 voči eToro a cash $0,91 namiesto $2,13. Resync teraz prepíše aj panel so zachovaním scrollu a beží 8 s po štarte aj pri návrate na kartu, ak je posledný starší než 5 min. Zmerané po oprave: dashboard $23 520,35, eToro $23 512,93 v tej istej sekunde. Zvyšok tvoria copy-trading mirrors, ktoré nemajú živé ceny.
- **Scanner memory limits.** In the low-memory profile `SCANNER_MAX_WORKERS` defaults to 2 (normal profile 3); 8 concurrent workers caused OOM restarts on Render free tier. `_CACHE_MEM_MAX` is 50. Scanner workers explicitly `del` DataFrames before returning, do not retain their downloaded OHLCV in `_YF_CACHE`, and run `gc.collect()` every `SCANNER_GC_INTERVAL` completions plus after the full scan. Scanner state records RSS start/peak for diagnostics; this is a high-water mark, not a live memory reading.
- **`dailyPnL` does not exist in eToro API.** `/pnl/real` positions schema has no `dailyPnL` field — `pos.get("dailyPnL")` always returns `None`. Portfolio Stock/ETF Daily P/L is computed via `_get_market_prev_close(sym, type, instrument_id)`: current eToro `currentRate` minus previous close, then `× units × direction`. **Od 2026-10-07 je previous close eToro OFICIÁLNA zatváracia cena** (`closingPrices.daily` z `/market-data/instruments/history/closing-price`, viď `_get_etoro_official_closes`) — tá istá, voči ktorej ráta denné percento eToro, takže sa denné P/L a Top pohyby už nemajú rozchádzať s eToro kvôli inej hranici dňa. Route nemá filter a vracia všetky inštrumenty (~650 KB), preto jedno hromadné volanie s 30 min RAM+disk cache, single-flight, negatívna cache 10 min pri výpadku. Chýbajúcu hodnotu eToro značí `-1` / `0001-01-01`, nie null — parser ju preskočí. `instrument_id` posiela volajúci z pozície a ZÁMERNE sa nedohľadáva cez `get_instrument_id` (ten pri nejednoznačnom vyhľadaní vezme prvý nájdený titul). Burzový close z Massive/yfinance ostáva fallbackom pri chýbajúcom oficiálnom; oficiálny sa skúša PRED 6h disk cache burzového, inak by stará burzová hodnota vyhrala. Zhodu overíš cez `GET /api/diagnostics/prev-close?account=1` (oficiálny vs burzový close po pozíciách). **Zmerané 2026-10-07 na 61 tituloch účtu 1:** medián rozdielu 0,0 %; všetkých 14 titulov s rozdielom nad 0,5 % (max FG +6,2 %) malo `date_mismatch` — eToro oficiálny close z 5. 10., burza už zo 6. 10. Skutočný cenový rozdiel pri rovnakom dátume: žiadny. Niektoré tituly eToro jednoducho posúva o deň neskôr. **Vedome ponechané (rozhodnutie používateľa):** pri týchto tituloch dashboard počíta denné percento voči staršiemu oficiálnemu close; neoverené, či rovnako robí aj eToro aplikácia. Ak by to raz prekážalo, oprava je pravidlo „oficiálny close starší než burzový → použi burzový“ — ale len po overení na FG v eToro aplikácii, inak sa dashboard od eToro naopak odchýli. Non-Stock/ETF falls back to `_get_prev_close(sym)` from eToro OHLCV cache. Zvyšný rozdiel voči eToro môže dať už len cena, voči ktorej sa porovnáva (`currentRate` vs bid, viď -5 v backlogu) — hranica dňa už nie. The market-close cache lives under `cache/market_close` with a 6h TTL.

- **`overflow-x:auto; overflow-y:visible` sa NESPRÁVA tak, ako znie — CSS spec núti "visible" os na "auto", keď je druhá os auto/scroll/hidden.** Overené priamo v prehliadači (2026-08-11): takto zapísaný pár sa spočíta ako `overflowY:"auto"`, nie `"visible"`, takže box stále láme `position:sticky` (sticky sa viaže na najbližšieho predka s NEviditeľným overflow — a "auto" nie je viditeľný, hoci vyzerá neškodne). Jediný spoľahlivý spôsob, ako dať elementu horizontálny scroll bez toho, aby blokoval sticky vo vertikálnom smere niektorého potomka, je NEDÁVAŤ mu žiadny vertikálny overflow vôbec (`overflow: visible` ako JEDNU hodnotu) a horizontálny scroll presunúť o úroveň vyššie, na predka, ktorý má aj tak `overflow:auto` na oboch osiach.
- **Sticky hlavička (`.tool-table th{position:sticky;top:0}`) potrebuje OHRANIČENÉHO, skutočne scrollujúceho predka — nie len `overflow:auto`/`hidden` na krabici, ktorá voľne rastie s obsahom.** Ak najbližší predok s neviditeľným overflow nemá vlastnú definitívnu výšku (napr. `.tool-panel{overflow:hidden}` bez `flex:1`+ohraničeného rodiča), box sa nikdy sám neposunie — len sa posúva CELÝ spolu so stránkou, takže sticky vyzerá "rozbité" (hlavička uteká preč), hoci CSS vyzerá správne. `#main-history .tool-panel.fill{height:100%}` (nie `min-height`) je scoped fix presne na toto pre Históriu; Scanner namiesto toho necháva `.scanner-page{overflow:auto}` scrollovať CELÚ voľne rastúcu stránku a všetky vnorené `overflow` na `.scanner-table-wrap`/`.scanner-output` musia byť `visible`, inak preberú sticky containing block bez toho, aby samy scrollovali. Overovanie vyžaduje reálne meranie v prehliadači (viacnásobné scroll pozície + porovnanie `getBoundingClientRect().top`), nie len čítanie CSS — statická analýza dvakrát viedla k nesprávnemu záveru "už to funguje".

## Backlog (priority order)

-13. **BUILD v1.1 — dobudovávanie pozícií v rastúcom trhu. UZAVRETÉ 2026-09-23.**
   **HOTOVO:** jednotka akcie je jedna tranža `build_tranche_usd` (default $100,
   ⚙ rozsah $10–$10 000). Medzera menšia než tranža blokuje readiness, lebo nákup
   by presiahol cieľ; váhový `state` ostáva `build`. Rovnosť je prípustná.
   `suggested_amount` a `next_step.amount` označujú tranžu, nie celú medzeru.
   Týždenný plán používa výhradne `get_build_candidates(account="1")`, ready
   riadky v existujúcom gap poradí, najviac 3; pri výpadku ostáva BUILD prázdny.
   Poradie: Pozri dnes → Možné DCA → Dobudovať → Možný nákup → Riziko / pozor.
   Predtým bol nový nákup pred DCA, opačne než hierarchia kapitálu; dedup teraz
   dáva DCA prednosť pred BUILD a BUILD pred nákupom. Rovnaké poradie má fronta.
   **Poradie DEDUPLIKÁCIE nie je poradie ZOBRAZENIA:** Pozri dnes > DCA > Riziko >
   BUILD > nový nákup. Riziko (earnings/zlý graf) musí vyhrať nad BUILD aj nákupom,
   inak plán odporučí tranžu dva dni pred earnings a varovanie potlačí ako duplicitu.
   Prvá verzia to mala naopak (dedup podľa zobrazenia) — chytené pri review.
   `build_first` (bariéra) je prvý ZOBRAZENÝ riadok Dobudovať, nie prvý pripravený
   pred deduplikáciou. BUILD v pláne volá `get_build_candidates(account="1", refresh=0)`.
   **Pasca pri volaní endpointu ako funkcie:** vynechaný parameter s default
   `Query(0)` nie je 0, ale objekt `Query` — a ten je PRAVDIVÝ, takže `if not refresh`
   ticho obíde cache. Plán by takto volal eToro pri každom zostavení; `/api/movers`
   to mal od začiatku a fungoval len NÁHODOU (backendová cache drží `currentRate`
   až 24 h, takže movers čerstvý snapshot naozaj potrebujú — teraz je tam
   `refresh=1` explicitne). `EndpointQueryDefaultRegressionTests` skenuje AST
   celého backendu a zlyhá pri každom internom volaní, ktoré Query parameter vynechá.
   Pri nových tituloch v pláne aj na Prehľade je informačná bariéra „Pred novým
   titulom…“ s top ready pozíciou a tranžou; kandidátov neskrýva. Účet 2 sa nemieša.
   `frontend_smoke.py` po záložkách skúša JSON POST `/api/settings` s
   `dca_dip_min: -999` a vyžaduje HTTP 400. Validácia odmieta pred zápisom,
   bezpečne aj na produkcii; starý read-only smoke prehliadol POST origin chybu.
   Bez nového skóre a bez zmien C1–C4, DIP, DCA prahov, tieru či Verdiktu.
   **Prečo:** medzi 2026-08-09 a 2026-09-22 nebol ANI JEDEN týždeň s platným DCA
   kandidátom — v rastúcom trhu kvalitné firmy nespadnú o 20 %. Voľná hotovosť
   medzitým klesla z $1 028 na nulu, celá do NOVÝCH tickerov (APP, GILT, ADI,
   AVGO), teda do najnižšej vetvy hierarchie kapitálu. BUILD má byť vetva, ktorá
   v tomto režime pracuje. Pravidlo je zapísané v `CLAUDE_investicna_analyza.md`,
   sekcia „BUILD v1.1".
   **Kľúčová vlastnosť, ktorá určuje dizajn:** DCA je UDALOSTNÉ pravidlo (cena
   padne → reaguješ), BUILD je STAVOVÉ (pozícia je pod cieľom). Stav nikdy
   „nenastane", len trvá. Spúšťačom kontroly je teraz pravidelný Týždenný plán;
   bariéra pri novom titule pripomína existujúcu príležitosť aj mimo tejto rutiny.

   **(a) DONE 2026-09-22: weekly `entry_zone` exposed in scanner, AI export 1.7 and BUILD.**
   Existing ML features: `ema20_dist` * 100 (2dp), `pos_52w` (3dp),
   `atr / Close` * 100 (2dp), `timeframe: weekly`, `bars` always present.
   Separate `_scanner_download_cached(ticker, "5y", "1wk")`: cached daily
   history resampled, no new fetch; indicators on full frame before tail selection.
   EMA20 needs ~70 weekly bars to settle (1y ~52 is insufficient); below 70
   distance is null, below 20 all three fields null. Existing 1y trend/health
   window unchanged. Export and shared `_build_position_rows` pass the scanner
   block unchanged (LEN na urovni pozicie, nie aj v jej `build` bloku — jeden
   payload nesmie niest to iste cislo dvakrat); interpretive only, no scoring/gates. Measured on 10 tickers
   (5y weekly): `pos_52w` vs drawdown-from-52w-high correlation **+0.934**;
   largely redundant, not identical with wide ranges: MU 0.831 vs ASML 0.741
   at drawdowns -14.8% / -13.8%. Weekly EMA20 distance distinguishes trend
   proximity (LMT -3.5%, NU -1.2%) from extension (AMD +21.5%, NET +20.7%).

   **(b) DONE 2026-09-22: relative_strength voči QQQ v scanneri, BUILD a AI exporte.**
   Helper používa iba `_scanner_download_cached(ticker, "1y", "1d")` a rovnakú
   cache pre QQQ, zdieľanú cez ticker lock medzi workermi.
   Formula ako `/api/ticker/rs`: `perf = (close[-1] - close[-days-1]) / close[-days-1] * 100`;
   `RS = ticker_perf - QQQ_perf` v percentuálnych bodoch, okná **63 / 126 obchodných dní**
   (3M / 6M), zaokrúhlenie až výsledku na 2 desatinné miesta. `bars` = počet denných
   barov tickera; nedostatočná história daného okna → null, nikdy odhad.
   Blok obsahuje benchmark, rs_3m_pp, rs_6m_pp, ticker_perf_3m_pct a bars;
   export ho nesie LEN na úrovni pozície, nie duplicitne v build; schema ostáva 1.7.
   ⚙ `build_rs_min_pp`: default **−20.0 pp**, rozsah **−100 až 0**. Iba RS 3M striktne
   pod prahom blokuje, za kontrolou chart health a pred kontrolou entry_zone.
   Fail-soft: chýbajúce RS neblokuje ani nevytvára no_data — „teraz sa nepodarilo“
   nie je „zaostáva“; pokračuje pôvodná logika vstupnej zóny. Binárna brána, nie skóre.
   Meranie na 15 reálnych tituloch (1y daily): QQQ +4.6 % za 3M / +27.1 % za 6M;
   RS 3M medián **−0.5 pp**, rozsah **−45.5 … +59.2 pp**. Pod −15 aj −25 pp sú iba
   **GFS −45.5, ON −42.6, NCLH −33.0**; ON patrí medzi štyri najväčšie gapy.
   LMT: RS 3M **−0.5 pp**, RS 6M **−41.5 pp** — zotavenie po slabom období.
   Preto brána používa kratšie okno: či titul zaostáva teraz, nie či zaostával kedysi.

   **(c) DONE 2026-09-22: štyri readiness stavy v karte „Dobudovanie pozícií“.**
   `_build_position_rows()` je jediný výpočet pre kartu aj AI export (schema 1.7 bez zmeny).
   Prvý splnený krok rozhoduje:
   1. `unclassified` / `no_target` → `no_data` (chýba trieda / cieľová váha).
   2. `over_max` → `blocked` (nad stropom).
   3. `at_target` alebo gap nie je kladný → `blocked` (na cieli); kladná dolárová
      medzera menšia než `build_tranche_usd` tiež blokuje s dôvodom o tranži.
   4. Denný alebo týždenný graf `Bad` → `blocked`, dôvod uvádza timeframe.
   5. RS 3M < `build_rs_min_pp` → `blocked`; null pokračuje ďalej.
   6. Chýba scanner / entry_zone / EMA20 vzdialenosť → `no_data`; chýbajúce ATR tiež fail-soft.
   7. Vzdialenosť ≤ `build_entry_atr_mult × atr_pct` → `ready` (hranica inkluzívna).
   8. Inak → `wait` (vzdialenosť nad týždennou EMA20).
   ⚙ `build_entry_atr_mult`: default **1.0**, rozsah **0.25–5**, široká brána, nie nákupný signál.
   **Kvalita je binárna brána, medzera je poradie; žiadne kompozitné skóre.**
   Default `ready → wait → blocked → no_data`, v skupine `gap_pct` zostupne;
   kliknutie na stĺpec je používateľský override. Pôvodný `state` ostáva zachovaný.
   `next_step` vyberá ready s najväčším gapom, inak null. Rozbalená aj zbalená karta
   ukazujú „ĎALŠÍ KROK: <ticker> · $100 · PRIPRAVENÉ (medzera $392)“
   (s aktuálnou tranžou a medzerou), alebo počty dôvodov nepripravenosti.

   **Poradie prác:** (a) → (c) → (b). Scanner coverage (priorita 1 v
   `CLAUDE_investicna_analyza.md`) je NADRADENÁ všetkému — `ema20_dist` aj
   `pos_52w` sa počítajú zo sviečok, takže budú chýbať pri tých istých 41 zo 60
   pozícií, čo dnes nemajú `daily_state`. A sú to zhodou okolností pozície
   s najväčšou medzerou (LMT +2,45 %, GFS +1,84 %, NU a ON +1,66 %). Nový model
   nad rozbitou rúrou dá ten istý výsledok, len s viac stĺpcami.

   **ZAMIETNUTÉ, NEOTVÁRAŤ ZNOVA:** kompozitné BUILD skóre (návrh 2026-09-22:
   30 % kvalita / 25 % trend / 20 % vstupná kvalita / 15 % medzera / 10 %
   relative strength). Ten istý dôvod ako pri Add Score v položke -7: vážený
   súčet prekrývajúcich sa komponentov s váhami, ktoré sa nedajú obhájiť —
   „trend" a „vstupná kvalita" merajú obe cenové správanie a budú korelovať.
   **Kvalita ostáva binárnou bránou, medzera spojitým poradím.**
   Rovnako zamietnuté: cenové časovanie ako ďalšia tvrdá brána. Benchmark
   z 2026-08-23 ukázal výber titulov +12,3 pb nad QQQ, ale rozdelenie kapitálu
   −20,7 pb ($1 639) — slabina nie je „kedy", ale „koľko a do čoho". Pri tranži
   $100 je rozdiel medzi nákupom na trhu a na EMA $3–5. Vstupná zóna je široká
   BRÁNA, nie signál.
   Pozn.: weekly EMA200 je na toto zlý nástroj (200 týždňov ≈ 4 roky, čiara sa
   pohne raz za rok). Pre pozíciu, do ktorej sa pridáva párkrát ročne, je
   správny nástroj weekly EMA20 alebo daily EMA50.

-12. **UPDATE 2026-10-23:** Server v3 replaces workbook scoring; see the Finviz Elite section above.
   The old arithmetic checks below did not verify TA ticker references: 198/200 were wrong.
   Historical rank issue: **DIP `rank` zo zošita je nepoužiteľný — OPRAVENÉ 2026-09-21 v parseri, zošit NEOPRAVENÝ.**
   **Príznak:** v exporte z 2026-09-21 malo NVDA najvyššie TOTAL (122) a rank 68;
   MU so 116 malo rank 160; GPGI so 44 malo rank 10. Korelácia `rank` ↔ `TOTAL`
   bola **−0,029** (7. 9. ešte −0,985), 51 z 99 susedných dvojíc porušovalo
   zostupné poradie. Rozbilo sa to medzi 7. a 21. septembrom.
   **Príčina (overené priamo v `G:\burza\finviz\dip_strategy_v3.xlsx`):** list
   `Ranking` NIE JE zoradený pohľad. Je to prepis listu `Scoring` cez **natvrdo
   zapísané** referencie — `=IF(Scoring!B119="","",Scoring!B119)`, ďalší riadok
   `Scoring!B76`, potom `B147`, `B110`, `B144`, `B15`, `B4`… A stĺpec `Rank` je
   iba `=ROW()-1`, teda **pozícia riadku, nie poradie podľa skóre**.
   Tie referencie sú zamrznutou snímkou poradia z minulosti. `Scoring` sa ťahá
   z `finviz_output.xlsx` po riadkoch, takže po každom obnovení Finviz dát
   ukazujú na iné tickery. **Preto sa to v Exceli ani nedá zotriediť** — `ROW()-1`
   sa po každom triedení prepočíta na novú pozíciu, a relatívne referencie sa
   navyše posunú s riadkom, čím sa to pokazí ešte viac.
   **Čo NIE JE rozbité (overené, netreba znova):** `Scoring` stĺpce E, F, G sú
   v poriadku — `G=E+F` sedí v 200 z 200 riadkov, `E=SUM(I:W)`, `F=SUM(Y:AD)`,
   žiadne prázdne ani textové hodnoty. Referencie v `Ranking` sú navyše **úplná
   permutácia** (200 referencií, 0 duplicít, 0 vynechaných), takže sa nikdy nič
   nestratilo — zlé bolo výhradne poradie. Scanner universe tiež zasiahnutý
   nebol, lebo `SCANNER_DIP_UNIVERSE_MAX` je 300 a tickerov je 195.
   **Oprava (`parse_dip_ranking_xlsx`, `trading_backend.py`):** `rank` sa zo
   zošita už nečíta, ale odvodzuje z `TOTAL` zostupne. Pôvodná hodnota sa
   zachováva ako `sheet_rank` na diagnostiku. Zoradenie je stabilné (pri zhode
   TOTAL rozhoduje poradie zo zošita) a chýbajúce TOTAL idú na koniec.
   **Zoradenie patrí do parsera, nie ku konzumentom** — poradie riadkov je
   vstupom aj pre `_dip_universe` (spolieha sa na insertion order dictu) aj pre
   `top_ranked_not_selected` (berie prvých 25); keby si každý triedil sám,
   povrchy sa rozídu.
   **Overené po oprave:** korelácia **−0,983** (zvyšok do −1,0 sú zhody v TOTAL,
   to je správne), **0 porušení** zostupného poradia zo 194, 195 tickerov, žiadne
   duplicity. Nové top 5: NVDA 122, SNDK 117, ONON 117, MU 116, ISRG 114.
   157 regresných testov prechádza.
   **Zošit ostáva rozbitý a to je vedomé rozhodnutie** — backend mu už neverí,
   takže to nič nekazí. Ak ho niekto bude chcieť opraviť aj pre ručné
   prezeranie: pomocný stĺpec v `Scoring` do prvého voľného stĺpca (`AE`, nie
   `H` — ten je zámerný oddeľovač) `=IF(G2="","",G2*10000-ROW())` na rozbitie
   zhôd, a v `Ranking` potom `INDEX`+`MATCH`+`LARGE` nad ním namiesto natvrdo
   zapísaných referencií.

-11. **Solvency filter kričí vlka + `dca_trigger_pct` sa stále rozchádza — NÁLEZY Z TÝŽDENNEJ ANALÝZY 2026-08-15.**
   Prvý týždeň, čo sú `solvency` polia v exporte (pribudli s -6). Fungujú, dáta
   sú pri 41 z 56 pozícií, `data_age_days: 1`. Ale naivný prah na JEDNU metriku
   je nepoužiteľný: `interest_coverage < 3` vyhodí 13 pozícií, z toho väčšinu
   falošne.
   **Prečo falošne:** NET (−5,52), PLTR (−1,78), WDAY (−2,54), MOH (0,97) sú
   rastové firmy s účtovnou stratou alebo bez dlhu — PLTR má pritom
   `debt_to_equity: 0.0` a `current_ratio: 7.11`, čiže súvaha bez jediného
   problému. NU je BANKA, kde `debt_to_equity: 4.17` a `current_ratio: 0.20`
   nemajú vypovedaciu hodnotu; rovnaká pasca čaká pri akejkoľvek finančnej
   inštitúcii (FG je poisťovňa, `quick_ratio: 0`).
   **Čo dá zmysluplný signál:** až KOMBINÁCIA nízkeho krytia úrokov A vysokej
   páky A slabej likvidity. Na dátach 2026-08-15 to vyberie presne tri:
   NCLH (2,25 / 6,61 / 0,21), CHTR (2,40 / 6,05 / 0,39), FOUR (1,69 / 3,15 / 1,66).
   To sú vierohodné nálezy — a ani jeden z nich nespĺňa kritérium na zatvorenie,
   lebo napätá súvaha nie je to isté čo riziko TRVALEJ straty kapitálu; NCLH aj
   CHTR sú odvetvia, kde je páka normou.
   **VYRIEŠENÉ 2026-09-04.** `_assistant_solvency_verdict()` — flag padne len pri
   splnení VŠETKÝCH troch: krytie úrokov < `solvency_coverage_max` (3),
   dlh/vlastné imanie > `solvency_debt_equity_min` (3), current ratio <
   `solvency_current_ratio_max` (2). Všetky tri prahy sú v ⚙. Sektor `XLF`
   (banky/poisťovne) je natvrdo vyňatý, neznámy sektor flag NESPUSTÍ (chýbajúca
   cache nesmie vyrobiť falošný poplach), chýbajúca metrika dáva `unknown` a
   vymenuje, ktorá chýba. `conditions` používa `null`, nie `false`, pre
   nevyhodnotiteľné — „nevieme" a „nesplnené" sa nesmú zlievať. Payload nesie aj
   použité prahy, takže analýza vie, podľa čoho sa rozhodovalo. Regresný test
   beží na REÁLNYCH číslach z 2026-08-15 a drží presne {NCLH, CHTR, FOUR};
   PLTR (D/E 0,0) ani ostatné rastové false positives nepadnú. Sektor sa číta
   `_ticker_sector_etf_cached_only()` — len disk, žiadny nový fetch. Schéma 1.6.
   Ostáva interpretačné: NEVSTUPUJE do C1–C4, DCA, BUILD ani Verdiktu, a flag je
   výslovne pozornosť, nie signál na predaj.
   **Druhý nález — VYRIEŠENÉ 2026-09-04.** Rozhoduje `dca_last_tranche_pct`
   (default 20) na POSLEDNEJ tranži, cez jediný helper `_dca_trigger_state()`,
   ktorý volá `/api/portfolio/dca` aj AI export. Agregát (`dca_loss_pct`, 15)
   ostáva informatívny. Chýbajúce P/L poslednej tranže dáva explicitný stav
   `unknown`, nie tiché `not_eligible`. Do helpera ide chart health na OBOCH
   povrchoch — karta predtým posielala prázdny stav, takže pri `daily_bad`
   hlásila `eligible`, kým export `conditional`; regresný test to drží
   zamknuté. Váhy sa všade porovnávajú voči Stock/ETF knihe (`_position_weight`),
   nie voči equity — 10 % equity bolo pri krypte ~30 % akciovej knihy, takže
   brzda `dca_max_weight` na DCA karte prakticky nikdy nezabrala. Export si
   PONECHAL pôvodné equity polia (číta ich týždenná analýza) a book-based
   pridal vedľa nich; schéma 1.5. Pôvodný popis:
   **`strategy.dca_trigger_pct` bol v exporte `-15`**, hoci
   dohodnuté (2026-08-09) a v `CLAUDE_investicna_analyza.md` zapísané je
   **−20 % na POSLEDNEJ TRANŽI**, nie −15 % na celej pozícii. Sú to dve rôzne
   definície, nie iné číslo tej istej — na dátach 2026-08-09 by stará pustila
   FOUR a TTD, ktoré mali poslednú tranžu v ZISKU. Analýza počíta podľa dohody,
   dashboard podľa poľa, takže sa povrchy môžu rozísť. Zjednotiť.
   **Tretí nález — koncentrácia je tesne pri brzde.** Prvé čisté meranie po -6:
   AMD **9,99 %** a NET **8,19 %** Stock/ETF knihy účtu 1 (spolu 18,2 %), pri
   `dca_max_weight` 10 %. AMD je teda prakticky NA brzde. Nie je to problém —
   obe sú víťazi nechaní bežať, čo je v súlade s filozofiou, a `max_weight` je
   správne postavený ako zákaz DOKUPOVANIA, nie príkaz predávať (viď -7). Len
   to treba vedieť skôr, než sa bude riešiť previazanie `max_weight` na
   `dca_max_weight`, ktoré používateľ 2026-08-11 odložil („zatiaľ nie").
   **Štvrtý nález — AI export nenesie NIČ z BUILD-u (-7) — VYRIEŠENÉ 2026-09-04 (commit 0254be1, schéma 1.4, blok `build` z toho istého helpera ako `/api/portfolio/build`).** Pôvodný popis: Overené na exporte
   z 2026-08-15: `position_class`, `target_weight`, `max_weight`, `gap` ani
   `over_max` v ňom nie sú, v žiadnej sekcii. Fáza 1 teda existuje len v UI
   Portfólia, kým **týždenná investičná analýza — čiže miesto, kde sa reálne
   rozhoduje o nasadení kapitálu — ju nevidí.** Konkrétny dopad 2026-08-15:
   DCA nemalo ani jedného kandidáta druhý týždeň po sebe (žiadna posledná tranža
   pod −20 %, lebo trh rástol), takže BUILD bol JEDINÁ vetva hierarchie, ktorá
   mohla nasadiť voľných $678,74 — a nedala sa vyhodnotiť, lebo v exporte nie
   je. Analýza vedela ukázať len to, že kandidáti existujú (ASML: DIP 113,
   graf ok/ok, váha 0,63 %), nie ktorý je najviac pod cieľom.
   **Návrh:** pridať do `positions[]` blok `build` (`position_class`,
   `target_weight`, `target_source`, `gap_pct`, `state`) z toho istého zdroja
   ako `/api/portfolio/build`, aby sa povrchy nemohli rozísť. Bez toho je
   hierarchia kapitálu z `CLAUDE_investicna_analyza.md` v týždennej rutine
   nepoužiteľná — pozná len bod 1 (DCA) a bod 3 (nový titul).

-10. **Časový test hviezdička (★) v Portfóliu — teraz aj per ticker, HOTOVO 2026-08-11.**
   `tradePassedYearTest(row)` (per trade, existovalo) + nové
   `tickerPassedYearTest(row)` — pri agregovanom per-ticker riadku vyžaduje
   `_trades.every(tradePassedYearTest)`, nie "aspoň jedna". Jedna nedávno
   dokúpená tranža celý titul ešte nerobí voľným na predaj bez dane, takže
   "aspoň jedna prešla" by bolo zavádzajúce — zámerne prísnejšie ako by sa
   dalo čakať. Fallback na `tradePassedYearTest(row)` priamo, keď `_trades`
   chýba (row nie je z agregácie). Overené priamo v prehliadači na
   syntetických tranžiach: všetky staré → true, zmiešané (jedna čerstvá) →
   false, single-trade bez `_trades` → fallback funguje.

-9. **Right-click context menu — watchlist HOTOVO 2026-08-11, chart panel HOTOVO 2026-08-11.**
   `showContextMenu(x, y, items)` / `hideContextMenu()` v `core.js` — jedna
   zdieľaná DOM inštancia (`#ctx-menu`), `items:[{label, action, disabled?,
   checked?}]` alebo `{sep:true}` na oddeľovač. `checked` vykreslí ✓ a modrú
   farbu — zrkadlí LIVE stav (napr. `registry[id].indicators`), nie stav pri
   vytvorení panela.
   **Pasca, na ktorú prišiel priamy test v prehliadači, nie čítanie kódu:**
   globálny `document.addEventListener('contextmenu', ...)` na zatváranie
   "cudzieho" menu by sa spustil V TOM ISTOM TIKU ako `showContextMenu()`
   nového menu (bublanie toho istého eventu), takže by novo otvorené menu
   hneď zavrel samo seba pri right-clicku na iný cieľ. Preto NEMÁ vlastný
   globálny closer na `contextmenu` — spolieha sa na to, že `showContextMenu()`
   už aj tak volá `hideContextMenu()` pred vytvorením nového menu. Zatváranie
   ide len cez ľavý klik mimo, Escape a scroll.
   **Watchlist ticker** (`onSbTickerContextMenu` v `charts.js`): "Nový graf"
   — na rozdiel od ľavého kliku (`onSbTickerClick`), ktorý pri existujúcom
   aktívnom paneli PREPÍŠE jeho ticker, right-click cez `openNewChartPanel(symbol)`
   VŽDY vytvorí nový panel. Bola to reálna frustrácia — aktívny panel je
   "sticky" naprieč session (`activePanelId`) bez jasného vizuálneho
   upozornenia, takže klik na watchlist vedel prepísať graf, o ktorom
   používateľ ani nevedel, že je aktívny.
   **Chart panel** (`onChartPanelContextMenu` v `charts.js`, viazané na celý
   `.panel` cez `addEventListener('contextmenu', ...)`) duplikuje VŠETKÝCH 13
   akcií z hlavičky: Analytika, watchlist, Trade (disabled s dôvodom, keď
   titul nie je v portfóliu), refresh, HA, 5× indikátor, Wizard, Správy,
   zavrieť. Right-click na `.p-sym`/`select`/`input` vlastné menu NEOTVÁRA —
   necháva natívne kopírovanie/vkladanie pri hľadaní tickeru funkčné.
   **Zavretie je podmienené typom panela** — dock (`id === dockPanelId`)
   volá `closeChartDock()`, Verdikt panel (`id === verdictPanelId`) položku
   zavrieť vôbec nemá, ostatné `removePanel(id)` priamo. Priamy `removePanel`
   na dock paneli by obišiel `closeChartDock()` a nechal `dockPanelId`
   ukazovať na už zmazaný panel — rovnaký vzor vylučovania dock/verdikt z
   bulk operácií, aký už tento súbor popisuje pri chart docku vyššie.
   Overené naživo v prehliadači: 13 položiek + 4 oddeľovače, klik na EMA
   prepol tlačidlo aj graf, opätovné otvorenie menu ukázalo ✓ EMA.
   **Portfolio riadok HOTOVO 2026-08-11** (`onPortRowContextMenu` v
   `portfolio.js`, viazané na hlavnú tabuľku pozícií v oboch pohľadoch aj na
   riadky čakajúcich objednávok) — duplikuje presne to, čo už bolo na riadku
   klikateľné, nič navyše: dock ("Zobraziť v bočnom paneli" →
   `openChartDock`), Google Finance (rovnaká fallback logika ako `gfLinkHtml`
   — `_gfExchange` cache, bez nej Google search namiesto priamej kotácie),
   Trade na eToro, a samotný klik na riadok (`isTickerView` parameter
   rozlišuje "Zobraziť tranže"/`portDrillDown` v ticker pohľade od "Otvoriť
   v Grafoch"/`portRowClick` v trade pohľade a objednávkach). Mirrors tabuľka
   (Smart/Copy) vynechaná zámerne — `m.name` tam nie je ticker, na riadku
   dnes nie je ani dock, ani G, ani Trade odkaz, takže "všetko čo tam takto
   je" je prázdna množina.
   **Ďalšie miesta zatiaľ NEROBENÉ** (Scanner riadok, Analytika sidebar) —
   používateľ avizoval postupné rozšírenie ("často je right click rýchlejší
   než hľadanie ikonky"); pri ďalšom mieste znovupoužiť `showContextMenu()`,
   nie stavať nový mechanizmus.

-8. **UI polish naprieč tabuľkami — HOTOVÉ 2026-08-11.** Sticky hlavičky
   stĺpcov v Histórii, Scanneri (DIP univerzum) a Portfóliu — mechanizmus
   a jeho pasce popísané v pitfalls vyššie. Klikacie triedenie stĺpcov
   (zdieľaný `compareSortableRows()` v `portfolio.js`, poradie `key:null` =
   backendové predvolené poradie, nie abecedné) doplnené do DCA karty,
   Build karty a Sektorovej karty; História a hlavná Portfolio tabuľka aj
   Scanner hlavná tabuľka mali vlastné triedenie už predtým (`sortHistory`,
   `portSort`, `setScannerSort`) — zámerne NEZJEDNotené do jedného helpera,
   každá karta má svoj malý, nezávislý stav (zavedený vzor v tomto súbore).
   Build karta pridala filter podľa triedy (Všetky/CORE/STANDARD/
   SPECULATIVE/Nezaradené, `buildClassFilter`) — filtruje LEN zobrazené
   riadky, súčet cieľových váh a počty v hlavičke/zbalenom zhrnutí sa
   počítajú vždy z celého portfólia, inak by filter menil číslo, ktoré má
   byť nezávislou kontrolou konzistencie. Verdikt graf (`.verdict-chart`)
   dostal `align-self:stretch` namiesto `height:calc(100vh - 150px)` — výška
   teraz sedí s ľavým stĺpcom namiesto fixného podielu viewportu.
   **Doplnené 2026-08-13:** samotné `align-self:stretch`/`height:100%` na
   `.verdict-chart`/`#verdict-grid` NESTAČILO — `#verdict-grid` (trieda
   `dock-grid`) nemal `display:flex`, takže výška sa nikam neprenášala na
   `.panel` vo vnútri; ten si bral len prirodzenú výšku ~250px z `.p-chart`
   flex-basis. Graf teda vyzeral úzky napriek "opravenej" výške kontajnera —
   statické čítanie CSS to neodhalilo, až meranie `getBoundingClientRect()`
   naprieč celým reťazcom (shell→verdict-chart→verdict-grid→panel→p-chart).
   Pridané `.verdict-chart .dock-grid{display:flex;flex-direction:column}` +
   `.panel{flex:1;min-height:0}` — teraz sa výška reálne prenáša až po canvas
   (overené: shell 864px = verdict-chart = verdict-grid = panel 864px,
   p-chart 747px po odčítaní hlavičky/indikátorového riadku panela).
   Zámerne vynechané: Rates tabuľka (`renderRatesView`/`#main-rates`) —
   `#main-rates` v HTML neexistuje, je to mŕtvy kód, netreba doň investovať.
   Orders/Mirrors tabuľky v Portfóliu — typicky pod 10 riadkov, triedenie by
   pridalo zložitosť bez úžitku. Correlation matrix — heatmapa, nie zoznam,
   triedenie nedáva zmysel.

-7. **PORTFOLIO BUILD — FÁZA 1 HOTOVÁ 2026-08-10, cieľové váhy odvodené 2026-08-11.**
   `GET/POST /api/portfolio/classes` (ručné `position_class` CORE/STANDARD/
   SPECULATIVE + voliteľný `target_weight` override + `max_weight`, ukladá
   `DATA_ROOT/position_classes.json`, atomický zápis, gitignored) a
   `GET /api/portfolio/build` (gap = cieľ − váha). Karta „Dobudovanie pozícií"
   v Portfóliu pod DCA, default zbalená, triedy sa vypĺňajú priamo v tabuľke.
   `POST /api/portfolio/classes/seed` (tlačidlo „Predvyplniť") označí VŠETKY
   držané Stock/ETF ako CORE, cieľ nezapisuje. Zaradené tickery NEPREPISUJE
   (bez `overwrite=1`), lebo jedno kliknutie by inak zmazalo ručnú prácu.
   **Cieľová váha sa ODVODZUJE z pomeru tried, nezadáva sa po tickeroch**
   (rozhodnutie 2026-08-11 — používateľ nemá preferenciu na konkrétne %, ale
   trieda je rozhodnutie, ktoré má). Tri ⚙ prahy `class_ratio_core/standard/
   speculative` (default 4:2:1) sa v `/api/portfolio/build` normalizujú na
   100 % cez zaradené pozície — pribudnutie pozície prepočíta ciele samo.
   Ručne zadaný `target_weight` má VŽDY prednosť pred odvodeným (payload nesie
   `target_source: manual|class`); zmazanie poľa v UI cieľ vráti späť na
   odvodený. Odvodené hodnoty sú v UI bledé/prerušované (`.build-input.derived`,
   zobrazené ako `placeholder`, nie `value`) — nesmú vyzerať rovnako ako ručný
   vstup, inak sa nedá po mesiacoch zistiť, čo bolo naozaj premyslené.
   **Menovateľ váh je Stock/ETF kniha účtu, NIE equity** (`BUILD_WEIGHT_BASIS`,
   rozhodnutie 2026-08-10) — krypto je zo stratégie vylúčené, takže v menovateli
   nemá čo robiť; inak by každá akciová pozícia vyšla „hlboko pod cieľom", lebo
   krypto berie dve tretiny účtu. Regresný test to stráži.
   `max_weight` prebíja `target_weight` (stav `over_max`), inak by karta
   odporúčala dokupovať cez vlastný limit. `max_weight` je ZÁMERNE
   nepodviazaný na globálny `dca_max_weight` (10 %) vo Verdikte/DCA brzdách —
   používateľ to k 2026-08-11 odmietol s „zatiaľ nie", ostáva čisto
   informačné pole, kým nepríde ďalší podnet. **Stĺpec Max % odstránený z UI
   2026-08-11** (nepoužívaný, zbytočný šum) — pole `max_weight` a stav
   `over_max` v `/api/portfolio/build` zostávajú funkčné pre prípadné staré
   dáta nastavené priamo cez API, len sa už nedá zadať z karty.
   **Fáza 2 (kompozitné Add Score) ostáva odložená** — a nezabudni na overený
   fakt nižšie o dvojitom započítaní. Blokujú ju dátové diery z položky -6,
   nie fáza 1; fáza 1 ich nepotrebuje, lebo počíta len z investovanej sumy.
   Pôvodný zámer (stále platný pre fázu 2):
   Používateľov problém nie je málo nápadov, ale priveľa titulov (~56 na účte 1)
   a kapitál, ktorý ide stále do nových. Klasické DCA má vstavanú chybu: dokupuje
   len pri poklese, takže nový kapitál tečie prednostne do HORŠÍCH pozícií.
   Dôkaz z dát 2026-08-09: HLNE má DIP 107 a váhu 1,4 %, kým FOUR má DIP 51
   a váhu 3,0 %.
   **Dohodnutá hierarchia kapitálu** (zapísaná aj v `CLAUDE_investicna_analyza.md`):
   1. DCA (stratová pozícia spĺňajúca DIP podmienky) → 2. BUILD (kvalitná pozícia
   pod cieľovou váhou, **aj zisková**) → 3. NEW (nový titul, musí sa obhájiť).
   **Fáza 1 — postaviť:** `position_class` (CORE / STANDARD / SPECULATIVE) +
   `target_weight` + `max_weight` na ticker. Potom sa deterministicky odpovie
   „ktorá kvalitná pozícia je najviac pod cieľom" BEZ akéhokoľvek nového skóre.
   Toto je ~80 % úžitku a nepotrebuje to žiadne nové dáta.
   **Fáza 2 — odložiť:** kompozitné „Add Score" 0–100. Odložiť, kým nie je
   hotová -6 a dátové pokrytie (viď nižšie).
   **POZOR pri návrhu skóre — overený fakt:** `dip_score == fa_score + ta_score`
   presne (ADBE 95=84+11, ASML 101=82+19, MU 110=89+21). Návrh z externej analýzy
   dával body za FA (30) + technický stav (20) + DIP (15) — to je dvojité
   započítanie tých istých vstupov. Do kompozitu patrí BUĎ FA a TA, ALEBO DIP.
   Nikdy oboje.
   **Bariéra pre nové tituly** (najhodnotnejšia časť návrhu): nový kandidát musí
   prekonať najlepšiu existujúcu BUILD príležitosť + rezervu. Mení to úlohu DIP
   scanneru z „nájdi čo kúpiť" na „nájdi niečo natoľko dobré, že to ospravedlní
   ďalší ticker".
   **Zámerne NErobiť:** 8 stavov (BUILD/ADD ON PULLBACK/DCA/FULL/OVERWEIGHT/
   WATCH/FREEZE/SPECULATIVE) je na začiatok priveľa — pôvodný problém bola
   manažovateľnosť, nie málo kategórií. Začať s 3–4.

-6. **AI export a investičné analýzy = VÝHRADNE ÚČET 1 — OPRAVENÉ 2026-08-10.**
   Export berie jeden účet (`?account=1` default, povolené len `1`/`2`, inak 400),
   schema bumpnutá na `1.3`, payload nesie `analysis_scope.account` +
   `accounts_merged:false`, frontend sťahuje súbor s názvom `…-ucet1-…json`.
   Regresný test overuje, že `_assistant_snapshot` sa volá výhradne pre účet 1.
   **Dátové diery nižšie (dip_score/daily_state pokrytie, earnings) ostávajú
   otvorené a stále blokujú -7.**
   Pôvodný popis chyby: `snapshots = {account: _assistant_snapshot(account)
   for account in ("1", "2")}` zlučoval oba účty do `positions_by_symbol`
   **kľúčovaného podľa tickeru**, bez značky účtu. `portfolio_summary` bol súčet
   oboch snapshotov.
   **Prečo je to chyba, nie vlastnosť:** účet 2 je Nelkin, horizont ~15 rokov,
   pasívne ETF — iná stratégia s inými pravidlami. `CLAUDE_investicna_analyza.md`
   sekcia 5 miešanie účtov explicitne ZAKAZUJE, takže export porušuje zapísané
   pravidlo.
   **Rozsah kontaminácie (overené proti eToro CSV):** +$10 300,00 investovaných,
   6 tickerov, 13 lotov. BMI a VWRD.L sú v exporte celé cudzie; META, VVSM.DE,
   VWCG.L a CNDX.L majú zlúčené loty z oboch účtov. Zlúčenie je **stratové** —
   bez CSV sa už nedá zistiť, ktorý lot je čí.
   **Nezávislé potvrdenie:** `/api/diagnostics/summary?account=1` z 2026-08-07
   hlási equity $26 843,79 a invested $15 966,34; export z 2026-08-09 hlási
   $38 264,78 / $26 326,31. Rozdiel investovaného je $10 359,97, čiže tých
   $10 300 + tranža TTD za $60 kúpená 8. 8. Sedí.
   **Dôsledok pre analýzy:** všetky `market_value_weight_pct` sú posunuté.
   Pre tickery výhradne z účtu 1 stačí násobiť ~1,43; pre tú šesticu sa musí
   počítať odznova. Externá analýza na tom postavila záver „ETF jadro absorbuje
   straty" — v skutočnosti to absorboval Nelkin účet (VVSM.DE: $200 na účte 1
   proti $4 000 na účte 2).
   **Oprava:** export defaultne len účet 1. `?account=2` nechať existovať pre
   samostatný pohľad, ale NIE ako default a NIE zlúčené. Parameter s dvoma
   hodnotami sa nedá omylom použiť zle, zlúčenie áno.
   **Súvisiace dátové diery, ktoré blokujú -7** (opraviť pri tom istom prechode):
   (a) `dip_score` chýba pri 32 z 58 pozícií, `daily_state`/`weekly_state` pri
   41 z 58 — modul, ktorý má alokovať kapitál, vráti pri väčšine portfólia
   „neviem"; (b) earnings feed zmeškal CELH aj FOUR (obe hlásili 2026-08-06,
   obe mali v exporte `earnings.confirmed: false`) — earnings sú najväčší
   jednotlivý zdroj pohybu ceny.

-5. **Equity v hlavičke vs eToro — VYRIEŠENÉ 2026-08-07, NEOTVÁRAŤ ZNOVA.**
   Nebola to chyba výpočtu. `/api/diagnostics/summary` ukázal, že serverový
   vzorec `cash + invested + total_pnl` sedí s eToro **na dva centy**, vrátane
   korektného vyrušenia Smart Portfolios (`mirror_closed_profit` je záporný a
   vstupuje do `invested` aj `total_pnl` s opačným znamienkom).
   Pozorovaný rozdiel ($37 → $31 → nakoniec $5) bol **časový posun medzi dvoma
   oknami**: eToro a dashboard neukazujú ten istý okamih. Dôkaz je v znamienkach
   — per-pozíciu rozdiely išli oboma smermi (AMD +$2,02, ARM −$0,34) a nakoniec
   sa prevrátil aj celkový (dashboard začal hlásiť MENEJ než eToro). Systematické
   skreslenie odhadu by tlačilo vždy jedným smerom.
   **Čo z toho ostalo v kóde a prečo to nechať:**
   (b) `PORTFOLIO_RESYNC_MS` (5 min) — bráni kumulácii driftu;
   (c) riadok `server $… · rozdiel · vek` pod Equity — objaví sa len pri
   rozdiele nad $1 a robí z porovnania jeden pohľad namiesto workflowu;
   (d) `GET /api/diagnostics/summary` — rozpad equity na členy.
   **Netreba znovu overovať:** serverový vzorec, mirrors, kurzy európskych
   titulov, WS spread.
   **(a) OPRAVENÉ 2026-08-19, `positionSupportsLivePnl()` odstránená —
   pôvodná diagnóza „krypto sa nedá extrapolovať" bola nesprávna.** Skutočná
   príčina toho $37 rozdielu: `onLivePriceUpdate()` v `live.js` uprednostňoval
   `price.last` (`LastExecution` — cena POSLEDNÉHO obchodu KOHOKOĽVEK na trhu)
   pred bid/ask, hoci eToro dlhú pozíciu oceňuje BIDOM (krátku askom).
   Overené naživo cez eToro Public API MCP connector (`get-instruments-overview`
   vs `get-my-portfolio-summary` v tom istom momente): TRX bid bol 0,33343,
   ask 0,33348, a eToro portfólio `currentRate` bol **presne** 0,33343 — bid,
   nie ask, nie last. Pri ~35 900 jednotkách TRX veľký počet jednotiek
   NEZOSILŇOVAL šum, len robil viditeľnou systematicky zlú stranu spreadu.
   Fix: `valuationPriceForDirection(direction, livePrice, priceObj)` v
   `portfolio.js` — long pozícia sa oceňuje bidom, short askom, `livePrice`
   (skôr `last`) ostáva fallback len keď bid/ask chýba. `estimatePositionLivePnl`
   aj denný P/L v `updatePositionRowsWithLive` (`live.js`) idú touto cestou;
   `wsLivePrices[iid]` (`{bid,ask,last,date}`) sa teraz posiela celý namiesto
   len zbaleného `livePrice` čísla. Krypto už nemá dôvod byť vynechané z
   odhadu — jeho hlavička equity by inak medzi 5-min resyncmi zaostávala
   presne o toľko, o koľko sa TRX/BTC (spolu ~celý unrealized P/L účtu 1)
   medzitým pohli. **Overiť naživo po deployi** — nemám lokálny spôsob spustiť
   reálnu WS session, takže presnosť treba sledovať v produkcii pár hodín.

-4. **Subpanel oscilátora sa po zapnutí EMA rozišiel s hlavným grafom — SKUTOČNE OPRAVENÉ 2026-08-13 (predchádzajúci záznam nižšie bol predčasný, pokrýval len unsubscribe/cleanup, nie skutočnú príčinu).**
   Koreňová príčina, nájdená priamym meraním v prehliadači (nie čítaním kódu —
   statická analýza vyzerala korektne): `entry.anchor` v `pc_buildSubpanel()`
   bol whitespace-only séria (`{time}` bez `value`). LWC v5.2.0 takúto sériu
   NEZAPOČÍTA do bar-indexovej domény chartu — overené priamo: izolovaný chart
   len s whitespace anchorom mal `getVisibleLogicalRange()` degenerovaný na
   prakticky nulový rozsah, kým ten istý anchor s `value:0` na KAŽDOM bode
   správne dal doménu 0..(N-1) sviečok. Bez skutočnej domény subpanel odvodzoval
   svoj bar-index 0 od PRVÉHO REÁLNEHO bodu RSI/ADX/MACD série — a keďže RSI-14
   má ~14 sviečok warmup (91 z 105 týždňov), subpanel bol systematicky posunutý
   o presne toľko periód, koľko chýbalo na začiatku indikátora. EMA toggle sám
   o sebe posun nespôsoboval (rozdiel bol identický pred aj po ňom) — iba
   spúšťal `pc_applyOverlays()` → `pc_renderSubpanels()` full rebuild, ktorý
   posun sprístupnil pri každom prekreslení.
   **Fix:** `entry.anchor` dostáva `value:0` na každom bode (nie whitespace) a
   vlastný `priceScaleId:'pc_anchor_scale'` — oddelená price scale zabraňuje,
   aby fiktívna nula ťahala dole viditeľnú Y os RSI/ADX/MACD (overené: RSI
   scale ostal 43,57–85,07, nie stiahnutý k nule).
   **Druhá, súvisiaca príčina:** keď je zapnutý Ichimoku, Senkou A/B na
   hlavnom grafe pokračujú 26 periód do budúcnosti (`_ichimoku_future_points`,
   položka 7 nižšie) — hlavný graf má teda širšiu doménu než čisté sviečky
   (116 vs 90 na dennom grafe, overené). `pc_subpanelAnchorPoints(candles, ind,
   includeIchimoku)` preto zjednocuje časy sviečok s `ichi_sa`/`ichi_sb`, ale
   LEN keď je Ichimoku pre daný view skutočne zapnutý (`pc_weeklyIndicators.
   ichimoku`/`pc_dailyIndicators.ichimoku`) — bezpodmienečné rozšírenie by
   naopak rozišlo subpanel od hlavného grafu VŽDY, keď je Ichimoku vypnutý
   (chybu som si sám spôsobil v medzikroku, chytené pred commitom).
   **Tretia príčina, len denný graf:** `renderDailyMain()` volal
   `pc_renderSubpanels()` PRED obnovením `previousRange` (zachovanie scroll
   pozície pri re-renderi rovnakého tickeru) — subpanely sa teda stihli
   synchronizovať na predbežný/nerestorovaný rozsah hlavného grafu. Presunuté
   za `previousRange`/`fitContent()` blok.
   **Metodologická poznámka pre budúce ladenie LWC v tomto prostredí:**
   `chart.timeScale().setVisibleLogicalRange()` sa v tejto automatizovanej
   browser-pane session ukázal ako nespoľahlivý na meranie — `computer
   {action:"screenshot"}` vrátil "Browser pane is not displayed, so the page
   is not compositing frames" a explicitné `setVisibleLogicalRange()` volania
   (aj na HLAVNOM grafe, nielen subpaneloch) boli ticho ignorované, kým
   rendering pipeline nekompozituje frames. Spoľahlivé boli len READ-ONLY,
   rendering-nezávislé kontroly: `.data().length` po `setData()` a
   prirodzený (fitContent) rozsah hneď po vytvorení série — obe reflektujú
   vnútorný model synchrónne, nie cez rAF/paint. Skutočnú vizuálnu zhodu po
   paneli/zoome treba overiť naživo v reálnom (foregrounded) prehliadači.

-3. **Benchmark — HOTOVÉ 2026-08-05, ale INAK než sa plánovalo.**
   `GET /api/portfolio/benchmark` porovnáva každú otvorenú Stock/ETF pozíciu
   s QQQ a SPY za obdobie **od jej otvorenia**, vážené investovanou sumou.
   Karta „Moje výbery vs index" na Prehľade.
   **Prečo nie krivka z eToro:** `daily-gain` zreťazený za rok dá −35,7 %, kým
   Stock/ETF pozície sú +25,8 %; `gain` hlási ročné hodnoty ako +362 %, −68 %,
   +225 %. Obe metriky merajú CELÝ účet vrátane krypta (ktoré používateľ
   zámerne ignoruje), páky, zatvorených krypto strát z júla a kopírovaných
   Smart Portfolios. Na hodnotenie DIP stratégie sú nepoužiteľné — a keby sa
   použili, vyšlo by vierohodne vyzerajúce nesprávne číslo.
   Porovnanie po pozíciách naopak izoluje presne to, čo sa hodnotí: vlastné
   Stock/ETF výbery (mirrors sú v eToro payloade oddelený zoznam, do `data`
   nevstupujú). Meria kvalitu VÝBERU, nie načasovanie trhu.
   **Výhrada, ktorá musí ostať v UI:** počíta len otvorené pozície, takže je
   skreslené v prospech portfólia (survivorship — zatvorené straty chýbajú).
   Zámerne NEROBENÉ: alfa, beta, Sortino, Ulcer, XIRR, atribúcia.

-2. **Redizajn Prehľadu podľa referencie — dvojstĺpcový layout + graf hotové 2026-09-24; runtime QA obmedzené sieťou.**
   Nový layout: vľavo KPI → „Výkonnosť portfólia vs benchmark“ → existujúce karty
   v pôvodnom poradí; vpravo samostatný stĺpec správ. LWC v5 line series, percentá,
   modré Portfólio / fialové QQQ / amber SPY, legenda posledných hodnôt.
   `GET /api/portfolio/performance`: iba účet 1, spoločný `_portfolio_benchmark_lots`
   filter s benchmarkom, processed cache bez eToro requestu; scanner `5y/1d` closes,
   RAM cache 15 min podľa podpisu lotov. Výpočet k dátumu d:
   invested = Σ amount otvorených lotov, value = Σ amount × close(d)/nákupná cena,
   percent = (value/invested − 1) × 100; indexy používajú rovnaké sumy a dátumy.
   Close sa forward-filluje, chýbajúce pokrytie vstupu vylučuje lot a znižuje coverage_pct.
   Rozsahy 1M/3M/6M/YTD/1Y/2Y/ALL (default YTD, localStorage) iba orezávajú,
   NIKDY nerebasujú money-weighted sériu. Chart a ResizeObserver sa čistia pri DOM obnove.
   NIE JE eToro equity curve: daily-gain/gain mieša krypto, leverage a copy trading (viď -3).
   **Nákupná cena = eToro `openRate`, nie close dňa nákupu** — inak sa koniec grafu rozíde
   s kartou „Moje výbery vs index" (nákup cez deň vs close sa bežne líši o jednotky %).
   Poistka: ak sa `openRate` líši od close dňa nákupu o viac než ±20 %, vezme sa close —
   londýnske tituly má yfinance v pencách a eToro môže mať libry (100×), a neupravená
   cena po splite by dala nezmysel (`_lot_entry_price`). Indexy vstupujú close prvého
   obchodného dňa ≥ nákup. Bez FX a poplatkov, survivorship bias: iba dnes otvorené loty,
   uzavreté obchody chýbajú; upozornenie je priamo pod grafom.
   Konzistencia: regresia garantuje posledný bod portfólia a QQQ do 0,05 pp pri rovnakých
   syntetických cenách a konzistentnom broker P/L. Všeobecnú zhodu nemožno garantovať:
   nezmenený benchmark používa skutočný broker pnl a indexy z inej (2y) cache,
   graf spoločnú pokrytú množinu lotov. Koncový bod neupravovať umelo.
   Overené lokálne na 8 reálnych tituloch (2024-10 až 2026-05): 486 dní, pokrytie 100 %,
   1,2 s zo scanner cache, žiadne NaN.
   Používateľ dodal mockup (2026-08-04) a chce ísť jeho smerom: tmavý terminálový
   štýl, KPI riadok hore, pod ním bloky *čo riešiť / príležitosti / kontext*,
   koláčový graf príspevku k výnosu, prehľadová tabuľka pozícií.
   **Hotové:** karta „Príspevok k výnosu" (donut, `homeContributionHtml`
   v `home.js` + `.home-contrib*` v CSS) — bez nového fetchu, počíta z pozícií,
   ktoré Home už má. Geometria aj % idú z HRUBÉHO zisku (súčet kladných P/L),
   lebo výseč nemôže byť záporná; straty sú v samostatnom riadku pod grafom,
   aby nezmizli.
   **Pri ďalšom ladení:** z mockupu preberať remeslo (hustota bez tiesne,
   hierarchia typografiou, konzistentné odsadenie, badge ako význam), NIE počet
   údajov — na referencii je naraz ~30 hodnôt, čo je presne problém z položky 0.
   Existujúce karty *Pozornosť* a *DIP kandidáti* už zodpovedajú blokom
   „Čo treba riešiť" a „Nové príležitosti" z mockupu; netreba ich stavať nanovo.

-1. **Heatmapa vstup/DCA — HOTOVÉ 2026-08-05.**
   `GET /api/home/heatmap` skladá dva bloky (`held` = držané Stock/ETF oboch
   účtov, `watch` = watchlist + scanner kandidáti) VÝHRADNE z existujúcich cache
   — žiadny scan, žiadne eToro volanie, 15 min RAM cache. Kandidáti prechádzajú
   `_passes_weekly_buy_rule()`, teda tým istým pravidlom ako sekcia „Možný
   nákup" v Týždennom pláne (extrahované z `get_investor_plan`, aby sa povrchy
   nemohli rozísť). `_position_dip_metrics()` je rovnaká extrakcia z DCA route.
   Frontend: karta „Kde nastúpiť alebo pridať" na Prehľade, farbí sa VŽDY len
   jedna veličina naraz (pripravenosť / DIP / signál / denný / týždenný pohyb) —
   miešanie viacerých do bunky by spravilo ďalšie nepriehľadné skóre. Veľkosť
   bunky = váha pozície (`flex-grow`), klik otvorí Verdikt, **sivá = chýbajúce
   dáta, nie nula**.
   `_heatmap_readiness()` je 40 % DIP / 25 % signál / 20 % chart health / 15 %
   strata voči priemeru, renormalizované cez DOSTUPNÉ zložky — **výlučne
   prezentačné, nikdy sa nesmie čítať späť do skóringu**.
   Vizuál, z ktorého sa dá rozhodnúť o vstupe alebo DCA. Prešlo testom „aké
   rozhodnutie to mení" (vstup a DCA sú rozhodnutia, nie dôkazy) — na rozdiel od
   chart health / scanner tieru, ktoré odpovedajú „je to zdravé?".
   Dohodnutý tvar: bunka = ticker, dva bloky **Držím** (oba účty) a **Sledujem**
   (watchlist + scanner kandidáti); farba = zložená pripravenosť pre Držím,
   prepínateľná veličina pre Sledujem; veľkosť bunky pri držaných = váha
   pozície; klik otvorí Verdikt. Navyše prepínač **Daily / Weekly pohyb** ako
   tretia farbiaca veličina — dáta sú zadarmo, `/api/movers` a
   `attention_daily_pct` počítajú denný pohyb a startup prefetch warmuje
   `OneWeek` presne pre watchlist + portfolio symboly.
   **Scanner kandidáti sa berú podľa už existujúceho pravidla Týždenného plánu**
   (sekcia „Možný nákup": buy tier + DIP ≥ `dca_dip_min` + chart health nie Bad,
   držané vylúčené) — zámerne ŽIADNY nový prah, aby sa povrchy nerozišli.
   Ticker mimo watchlistu/portfólia nemusí mať týždenné sviečky v cache → šedá
   bunka, fail-soft. **Nesmie priniesť nový výpočet** — iba iný pohľad na
   existujúce polia, inak vzniká trinásta vrstva.

0. **Redukcia analytického šumu — ČIASTOČNE HOTOVÉ 2026-08-04.**
   Prvá vlna hotová: z ~13 vrstiev ostáva v Basic šesť. Za `.advanced-only`
   pribudli makro režim (FRED chip), Volume Profile, porovnanie
   Klasické vs Heikin Ashi a Zhoda časových rámcov; predtým tam boli len
   correlation map, ML karta a HMM režim. V Basic ostávajú RS, Firma &
   očakávania, O firme, chart health, market context bar a news (za tlačidlom).
   Pri VP nestačila trieda — jeho stav je v localStorage, takže skrytie tlačidla
   by nechalo kresliť overlay bez možnosti vypnúť ho; v Basic sa číta ako vypnutý.
   **Zavrhnuté pri tom istom prechode (neotvárať znova):** téza k pozícii /
   dôvod nákupu — už raz v dashboarde bola a bola zrušená pre nevyužívanie;
   odpočet do ročného daňového testu — používateľ chce hviezdičku manuálne a
   výslovne nechce, aby vek pozície ovplyvňoval algoritmy; medián výnosu —
   používateľ meria úspešnosť POČTOM ziskových titulov, nie váženým kapitálom;
   VaR, Monte Carlo „pravdepodobnosť úspechu", AI zhrnutia portfólia a ESG
   overlaye (trendy 2026, ale odpovedajú na otázky s iným horizontom).

0b. **eToro kolieska na HA grafoch — HOTOVÉ 2026-08-04.**
   `applyEtoroMarkers(id, sym, r, data, {priceScale})` — `priceScale:false`
   vynechá všetko ukotvené na REÁLNU cenu (vstupné čiary, čiary objednávok,
   priemerná cena pre `etoroPct` badge), markery `{time, position:'belowBar'}`
   sa kreslia vždy, lebo sú ukotvené na čas a sviečku. Volajúce miesta posielajú
   `priceScale: !r.indicators.ha`. Zároveň bolo treba prestať mazať markery v HA
   vetve `loadChart()` (`setSeriesMarkers(r.candleSeries, [])`) — kým tam bolo,
   kolieska na HA nemohli vzniknúť ani po oprave.
   **Zámerne nezmenené:** earnings markery (`applyEarningsMarkers`) sú stále
   vypnuté pri HA, hoci sú tiež ukotvené na čas — rovnaký argument by platil,
   ale používateľ pýtal len pozičné kolieska.
   Používateľ: informácie sú „skvelé, ale z pohľadu užívateľa málo využívané".
   Vzniklo ~12 interpretačných vrstiev (RS, makro režim, news clustering,
   chart health, market context bar, correlation map, company
   profile, insights, ML karta, HMM režim, volume profile), z ktorých viacero
   odpovedá na otázky s horizontom dní až týždňov — pri 12+ mesačnom horizonte
   sú to kontext, nie vstup do rozhodnutia. Každá jednotlivo bola dobré
   rozhodnutie; problém je ich súčet naraz na obrazovke.
   **Pri riešení neodstraňovať vrstvy naslepo.** Poradie otázok: (a) ktoré
   povrchy sú rozhodovacie (Verdikt, Týždenný plán, Investor Inbox) a ktoré
   dôkazové (Analytika) — dôkazy nemajú konkurovať rozhodnutiu o pozornosť;
   (b) Basic/Advanced prepínač (`td_ui_mode`) už existuje ako hotová páka —
   presun vrstvy do `.advanced-only` je lacnejší a vratnejší než zmazanie;
   (c) až potom zvažovať odstránenie, a to len pri vrstve, ktorú ani
   Advanced režim neospravedlní. Merania o využívaní neexistujú (žiadna
   telemetria) — rozhoduje používateľ, nie odhad.
1. **Predictive chart accuracy → 60%+ directional. UZAVRETÉ AKO NEDOSIAHNUTEĽNÉ v tomto feature priestore (2026-07-07).** Tri merania na reálnych dátach (34 S&P500 tickerov, walk-forward, ~6k predikcií/horizont) zhodne: (a) "always up" base rate rastie s horizontom 53.4 % (1w) → 56.8 % (4w) → 61.1 % (12w) a ŽIADEN variant ju neprekoná — analog vote je pri 4w −5pp, pri 12w −7.7pp pod base; (b) confidence gating nefunguje: subsety s vysokou zhodou susedov (|vote| ≥ 0.3…0.8) sú na VLASTNOM base rate horšie, nie lepšie; (c) regime-conditioning (trend×vol bucket kandidátov) nepomáha (−2 až −10pp); (d) kľúčové: kedykoľvek model povie "down", trafí < 50 % (drift-down subsety 48.9/46.1/40.3 % pri 1w/4w/12w — mean reversion zožerie každú persistence-based odchýlku). Preto: NEskúšať ďalšie ladenie smeru z cenových/technických features (k, recency, gating, horizonty, regime — všetko zmerané). Jediné nezmerané cesty vyžadujú NOVÚ informáciu: cross-sectional RS features, fundament/news. Hodnota analog modelu je magnitúda (avg err 4.5 % vs 18.6 % composite) a vysvetliteľnosť, nie smer. Eval skripty: scratchpad `horizon_eval.py`, `followup_eval.py`, dataset all_stocks_5yr.csv.
2. **Regime-aware signal analytics.** ✅ INFRAŠTRUKTÚRA HOTOVÁ. (a) Backfill: `POST /api/admin/backfill-regime-context` (target=log|archive|both, ?ticker, ?limit, ?force) idempotentne dopĺňa regime kontext do starých signálov cez `_backfill_ticker_context` → reuse `build_signal_context` (zscore + weekly_bullish dopočítané z dát orezaných po dátume signálu, žiadny look-ahead, tag `context_source='backfill'`). Spúšťať po dávkach (HMM per signál náročný). (b) Per-regime tabuľka: nová `regime` skupina v `build_signal_outcome_analytics` segments (bull/sideways/bear/high_volatility), signály nesú `regime` label z log kontextu; frontend `segmentTable('regime')` v Analytike signálov, skrytá kým nie sú dáta. (c) Auto-kontext: `/api/chart` pri 90-dňovom prepočte dopĺňa chýbajúci kontext novým aj starým signálom so stropom `_ctx_budget=4` HMM fitov na request (posledná sviečka vždy) — pri bežnom prezeraní sa medzery samy zaplnia, manuálny backfill je len na hromadné dobehnutie. Ďalej: po nazbieraní ~20–30 signálov/regime zvážiť per-regime váženie scoringu (zatiaľ NEOVPLYVŇUJE C1–C4).
3. **Hover tooltip for markers.** Done — LWC v5 `hoveredInfo.objectId` hit-testing is active in Predictive and standard chart panels for eToro and buy-signal markers.
4. **Upgrade Lightweight Charts 4.1.3 → v5.** Done (v5.2.0). Marker primitives and native hit-testing are migrated; MagnetOHLC is enabled. Remaining optional gains: data conflation, `setSeriesOrder()` and native panes for subpanels.
5. **Volume Profile.** Done — vlastný `VolumeProfilePrimitive` (LWC v5 ISeriesPrimitive, adaptácia oficiálneho plugin-example) v Predictive weekly charte, tlačidlo `VOL PROFILE` v weekly indikátorovom riadku, stav v localStorage (`pc_vp_enabled` + `pc_weekly_indicators`). SafariTrader plugin zavrhnutý (vlastné DOM/canvas, bil by sa s témami).
6. **Chart Pattern overlay. ODSTRÁNENÉ 2026-08-13 na žiadosť používateľa.** Modul, renderer, ovládanie, sidebar karta, CSS a localStorage call-sites boli odstránené; nezavádzať späť bez novej explicitnej požiadavky.
7. **Kumo canvas + projekcia.** Resize fixed 2026-06-12 — redraw is deferred
   until LWC finishes layout; manual drag uses a double animation frame. Senkou
   A/B od 2026-08-11 reálne pokračujú 26 periód za poslednú sviečku vo všetkých
   troch response cestách (`/api/ohlcv`, `/api/chart` weekly aj daily) cez
   `_ichimoku_future_points()`. Bol to skutočný 3-call-site bug, nie display
   quirk: syntetický pandas test potvrdil, že `.shift(26)` historické dátumy
   nekazí; chýbal iba nikdy nezobrazený raw future tail, pretože bounded index
   nemal budúce riadky. Historická `.shift(26)` matematika ostáva nezmenená.
8. **💡 Legacy eToro recommendations.** ✅ ODSTRÁNENÉ. Free eToro API tier endpoint nepodporuje a UI ho už nepoužívalo; nezavádzať späť bez funkčného zdroja dát.

### Analytické plány (Neuberg inšpirácia, 2026-06-12 — user si ich vyžiada)

- **RS / párový kontext v Predictive** — ✅ HOTOVO. `GET /api/ticker/rs/{symbol}` počíta RS voči QQQ, SPY **a vlastnému SPDR sektoru** (1M/3M), karta `#rsCard` v Predictive sidebar (`pc_loadRS`). Ticker→sektor mapa cez Finnhub `/stock/profile2` (`_ticker_sector_etf`, kľúčové slová z `finnhubIndustry` → 11 SPDR ETF, disk cache `_ticker_sectors.json` 90d, fail-soft). RS karta pridá tretí stĺpec `vs XLx` keď sektor existuje. NEOVPLYVŇUJE C1–C4.
- **Makro režim trhu** — ✅ HOTOVO + FRED vrstva. `_mc_regime_quadrant()` odvodí kvadrant trend × volatilita (Goldilocks/Prehriatie/Risk-off/Útlm/Neutrál) z QQQ/SPY trendu + VIX + breadth (chip `◆`). **Navyše `_fred_macro()`** (vyžaduje `FRED_API_KEY`, fail-soft bez kľúča) dodáva reálne makro dáta — výnosová krivka T10Y2Y (inverzia = recesné riziko), 10Y výnos, fed funds, nezamestnanosť, CPI YoY inflácia — a label (Goldilocks/Inverzná krivka/Vysoká inflácia/Dezinflácia/Neutrál). Pole `macro` v `/api/market/context`, chip `⬢` v TRH lište. Disk cache `_fred_macro.json` 12h. NEOVPLYVŇUJE C1–C4.
- Pravidlo pre všetky tri: interpretačné vrstvy, NEVSTUPUJÚ do C1–C4 scoringu.

## Signal scoring — single source of truth

`score_signal_day(row, zscore)` + `rolling_zscore()` + `signal_tier()` are module-level functions in `trading_backend.py`, called by both the scanner (`_scan_buy_signal_for_ticker`) and the predictive endpoint. Same ticker shows same x/4 score in both places.

Four conditions (c1–c4), **rules v2** (`SIGNAL_RULES_VERSION = 2`, ATR-scaled):
- **c1** — close within 0.35×ATR% of EMA20 or Kijun (clamped 0.3–1.2%; fallback 0.5% when ATR missing)
- **c2** — RSI < 45
- **c3** — bullish candle with volume > 1.2× average
- **c4** — rolling 60-period z-score ≤ −1.5

New signal log entries carry `rules_version` — don't mix v1/v2 populations when computing win rates. Outcome win/loss threshold is also ATR-scaled (1×ATR% at signal date, clamped 1–3%; fallback 1.5%), recorded per-outcome as `move_threshold_pct`. Signals pruned from `predictive_signals_log.json` (>90 days) are archived to `predictive_signals_archive.json`, never deleted — per-regime analytics needs the history.

Tier is trend-primary: `up` (EMA10 > EMA20) → **buy** (green), `down` (EMA10 < EMA20 AND close < EMA20) → **counter** (red), `side` → **watch** (orange). Score = strength, tier = context.

## Analytika tab (`predictive`) — key architecture

**Role:** Detail one ticker — "prečo áno/nie?" User-facing label is **Analytika**; keep internal route/id/function names as `predictive` / `pc_*` unless doing a dedicated migration.

- **Decision Bar** (top): `predictiveDecisionFromData()` → Buy/Watch/Counter/No signal badge + sila x/4 + weekly trend label + regime + vek signálu. Rendered above charts via `#pcDecisionBar`.
- **Weekly trend label** (`_weekly_trend(df_w)`): 5-stupňový label cez Donchian 20w pozíciu + SMA50w + EMA10/20 — nahradil pôvodný prísny `composite > 0.05 AND nad Kumo AND EMA10>EMA20`, ktorý dával "bear" aj pri AAPL/AMD v zjavnom uptrende. Stupne: `strong_up` (Donch ≥ 0.80 + SMA50), `up` (≥ 0.55 + SMA50), `range` (default), `down` (< 0.30, pod SMA50), `strong_down` (< 0.15, pod SMA50, EMA bear). Backend vracia `weekly_trend: {key, label, icon, score, donchian_pos, above_sma50, ema_bull, ...}` v scanner aj predict payload. Stará `weekly_bullish: bool` ostáva ako derivát `score >= 1` pre ML kontext, signal log, backfill — žiadny downstream consumer sa nelámal. `_weekly_bullish_asof()` (backfill regime kontextu) tiež prepnutý na novú logiku → historické signály budú konzistentné s novými pri budúcom backfille.
- **Left column (Dôkazy):** C1–C4 aktuálny setup, história signálov, **90D+ validácia ako hlavný horizont**, Signal Analytics (default collapsed), Timeframe alignment. 30D/60D dáta ostávajú v analytickej vrstve, ale UI ich netlačí dopredu, pretože používateľ obchoduje skôr 90+ deň horizont.
- **Main chart** (weekly/daily): `pc_realChartInst` / `pc_realSeries`. eToro
  open-position markers (circles) are injected in `renderCharts()` alongside
  buy signal arrows. Marker IDs resolve through `pc_markerMeta`; standard chart
  panels use the same hover implementation through `registry[id]._markerMeta`.
- **Per-chart indicator controls:** weekly and daily each have their own `.p-inds`
  row and independent persisted state (`pc_weekly_indicators` / `pc_daily_indicators`).
  EMA10/20/50/200 are four freely combinable buttons. EMA10 is deliberately kept
  separate because the trend-tier explanation uses EMA10/20. One ICHIMOKU button
  draws Tenkan + Kijun + Kumo including the existing future-cloud projection.
  Weekly alone also has `VOL PROFILE`.
- **Predictive chart** (bottom, collapsible): `flex:1` vs main chart `flex:2` → 2:1 height ratio. Collapsed via `PC_MODEL_CHART_COLLAPSED_KEY` in localStorage.
- **Predictive backtest accuracy**: `run_backtest()` scores direction as predicted close vs previous close and actual close vs previous close. Do not change it back to candle color (`close >= open`) — gaps distort hit/miss dots and reported accuracy.
- **Predictive candle algorithm**: `predict_next_candle()` now prefers an analog/similarity model (`method="analog_similarity"`) when at least ~60 historical candles are available. It builds a numeric fingerprint from EMA/Kijun/Kumo position, RSI, MACD histogram, volume ratio, StochRSI, ADX, ATR%, ROC4 and 52w position, finds nearest historical setups, and uses their next-candle close-to-close direction/return. The backtest remains walk-forward because each slice only sees candles already closed inside that slice. If analog features are insufficient, it falls back to the old weighted technical composite (`method="technical_composite"`). This changes historical prediction overlay/dots after deploy, but never rewrites real candles.
- **Direction = drift prior + analog override (MEASURED — don't revert to pure vote).** Offline eval on 7,854 walk-forward weekly predictions (34 S&P500 tickers, 2013-2018, real data): pure neighbor vote scored 52.15% test accuracy vs 54.75% "always up" base rate — i.e. it LOST to the base rate; the old technical composite too (53.43%). Best measured variant (implemented): direction follows the slice's historical drift (`up_rate`) unless neighbor vote is strong (`|vote| >= ANALOG_OVERRIDE_VOTE = 0.60`, ~80/20 split) → test 54.79%, overall 52.39% (+2.6pp vs pure vote, ~2.5σ). Magnitude (pred close) still comes from neighbor returns (avg price error 4.5% vs 18.6% of the old composite — keep). `analog` payload carries `drift/up_rate/decision` ("drift_prior"|"analog_override") and the prediction card explains the decision ("Ako model rozhodol"). Gate sweep 0.15→1.0 converged monotonically to base rate — weekly direction has no exploitable edge in these features; don't burn time re-tuning k/recency/feature subsets without new information (regime conditioning & per-ticker features were the untested ideas).
- **Subpanels:** RSI, ADX and MACD are independent toggles on both timeframe rows;
  all three may be visible simultaneously. Six dedicated containers (three per
  timeframe) are managed through `pc_subpanels` and synchronized to their own
  main chart. Stoch RSI was deliberately dropped from the Analytika UI; its
  backend data may remain for scoring/model consumers.
- **HMM regime**: `detect_market_regime(df)` called from `/api/chart` — 3-state GaussianHMM (bull/bear/sideways) + high_volatility override. Diagnostic only, does not affect ML prediction.
- **Color consistency**: tier colors use CSS variables (`var(--up)`, `var(--down)`, `var(--yellow)`) everywhere — both `.pc-decision-badge` and `.scanner-label`. `sigTierColor()` returns hardcoded hex matching these vars; `sigTierLabel()` returns 'Buy'/'Watch'/'Counter'.

## Scanner tab — key architecture

### Scanner: Poklesy v portfóliu (4 týždne)

`GET /api/portfolio/drops?threshold=` uses cached Stock/ETF holdings from both accounts,
shared `_scanner_download_cached(symbol, "1y", "1wk")` bars and disk-only DIP,
chart-health and solvency context. RAM TTL is 30 minutes, keyed by UTC date and
threshold; saving settings clears it. `portfolio_drop_pct` defaults to 15 (3–60).
Drawdown = last close / maximum High of the last **5 weekly bars — the current
partial week plus four full weeks** — minus one. Change = last close / close four
bars earlier minus one. At least 6 bars are required; invalid/missing inputs produce null metrics
and an explicit “málo dát” entry, never fabricated values or NaN.

Why drawdown: FOUR rallied then collapsed inside the window; the supplied initial
measurement showed −24.7% from its high versus only −12.5% close-to-close. That
30-title sample used exactly this 5-bar window: median −5.2%, 10/30 below −10%,
7/30 below −15%, 3/30 below −20%. **Okno a prah patria k sebe:** prvá verzia mala
4 sviečky, ale prah bol nameraný na 5 — v strede týždňa by okno pokrylo len ~3,4
týždňa, FOUR by ukázal −17,5 % namiesto −24,7 % a NCLH (−20,0 %) by pod prah
nespadol. Meniť okno = premerať prah.
All seven at 15% were company-specific falls; 10% flagged a third of the book.
These historical sample counts motivate the default, not a claim about current data.
QQQ was +3.6% over four weeks and −1.0% from its high in that measurement.
`vs_qqq_pp` subtracts QQQ's four-week change from the position's change (percentage
points, not drawdowns); ≤ −10 pp highlights company-relative weakness, not proof
of its cause. QQQ is computed once per uncached response.

The Scanner aux card follows EMA200, auto-loads, supports refresh, persisted collapse
and significant/all filtering, sortable context columns and the EMA200 context menu.
Saved layouts missing `drops` retain their order and append the new card.
This is interpretive attention only: no composite score or trading instruction;
C1–C4, DIP, DCA, BUILD, tier, Verdict, Inbox and Weekly Plan are unchanged.

**Role:** Candidate discovery — "čo si mám pozrieť?"

Main source sections:
- **Týždenný plán** — `GET /api/investor/plan` is a prioritization layer ON TOP
   of Investor Inbox (rendered above it in Scanner): 5 sections with template
   sentences, NO LLM — Pozri dnes (top 3-7 inbox items by reason count +
   severity, sentences reused from inbox merge incl. "zmiešaný signál"),
   Možný nákup (scanner candidates passing the TRIPLE overlap buy tier + DIP ≥
   `dca_dip_min` + chart health not Bad, held tickers excluded), Možné DCA
   (dca kind without broken), Riziko (broken/earnings), Drž bez akcie (held
   tickers absent from inbox). Headline "Tento týždeň rieš hlavne X, Y, Z."
   A ticker appears only once in the first/highest-priority section (`focus`
   wins over buy/dca/risk; dca wins over risk), while full reasons remain in
   Inbox/Verdikt. Scanner is treated as a daily snapshot: 24h server cache via
   `_investor_cache_*`, `?refresh=1` bypass; frontend also keeps a 24h
   tab-memory cache for repeated tab opens.
   Its goal is LESS mental noise, not more data — do not add new analytics into it. Both this
   card and Investor Inbox are independently collapsible (`td_weekly_plan_collapsed`
   / `td_investor_inbox_collapsed`, default expanded) via the same `.dca-toggle`
   +/− button pattern as the Portfolio DCA card; collapsed state shows a
   one-line count summary (`renderWeeklyPlan`/`renderInvestorInbox` still fetch
   normally, only the DOM output changes) and persists across reloads.
   Weekly-plan rows also have a client-only daily review state (`td_weekly_plan_reviewed_YYYY-MM-DD`):
   `Hotovo` dims a reviewed ticker and the Prev/Next Verdikt controls prioritize
   remaining tickers. This is workflow state only; never feed it back into scoring
   or server-side candidate selection.
- **Investor Inbox / Tento týždeň** — `GET /api/investor/inbox` is a pull-based
   weekly triage panel at the top of Scanner. It merges existing cached sources:
   DCA candidates (`/api/portfolio/dca` for both accounts), large portfolio wins
   (`/api/portfolio/holdings`, profit-taking check ≥ +150% P/L), earnings calendar,
   scanner candidates, and chart-health risk flags on held tickers. It is a human
   attention layer only: no new scans, no push infra, no effect on C1–C4, DIP,
   scanner tier, or portfolio accounting. Rows include a human `summary` sentence
   ("why look at this?") plus technical `detail`. Frontend modes are localStorage
   based: `defensive` (held/DCA/profit/earnings/risk), `offensive` (new scanner
   opportunities), `all`. Backend caches the composed payload for 24h
   (`INVESTOR_INBOX_CACHE_TTL`) because Scanner is a daily snapshot and to avoid
   recalculating DCA + earnings on every Scanner reload;
   frontend also keeps a 24h in-memory cache; `?refresh=1`
   bypasses. Rows are grouped by ticker: if one
   symbol has multiple reasons (for example DCA + chart-health risk), it is
   rendered once with `kinds`/`reasons` badges and a merged human summary.
   Rows link to Verdikt / Analytika and expose `+ WL`.
- **Earnings calendar widget** — `GET /api/earnings/calendar?days=14` returns
   upcoming earnings for the relevant universe only: eToro portfolio, server
   watchlist, and last scanner candidates. It uses `_earnings_next_date()` so the
   existing bulk cache + per-symbol fallback chain remains the single source.
   Displayed in Scanner as current + next week grouped by day. Composed widget
   payload is treated as part of the Scanner daily snapshot and cached 24h
   (`EARNINGS_CALENDAR_VIEW_TTL`); `?refresh=1` bypasses.
- **Unified Scanner UI** — one “Kandidáti” workflow. Watchlist/eToro radar is the upper source, Nasdaq+DIP discovery is the lower source. Keep new additions behind progressive disclosure.
- **Watchlist / eToro radar** — `renderOpportunities()`, data from `/api/checklist`. Shows tier, sila x/4, weekly context and reasons. Setup score hidden from UI (internal sort only). Výsledok používa spoločnú `scannerCachedJson` 24h client cache; obyčajný render nikdy nevolá force refresh, explicitné ⟳ áno.
- **Checklist** — batch-check custom ticker list or CSV import. Exposed as “Skenuj watchlist”, not a separate analytical philosophy.
- **DIP universe scanner** — legacy endpoints remain `/api/scanner/nasdaq/*`, but an imported DIP ranking XLSX is now the primary scanned universe (capped by `SCANNER_DIP_UNIVERSE_MAX`, default 300). Nasdaq-100 is only the fallback when no DIP import exists. Both universes append missing held Stock/ETF symbols from `_get_portfolio_holdings()` (RAM/disk cache only, no eToro calls; empty/failing cache preserves the original universe), normalized/validated and sorted after the DIP ranking; `SCANNER_DIP_UNIVERSE_MAX` caps only the DIP slice, never held additions. This gives held positions outside the import scanner coverage for AI export (`dip_score`, `daily_state`, `weekly_state` and candle-derived fields). The display label gains ` + portfólio` only when holdings add symbols; keys stay `dip_import` / `nasdaq100`, and `_dip_universe` / `top_ranked_not_selected` remain strictly the imported ranking. This matters because the XLSX ranking can include NYSE/non-Nasdaq stocks and scanning Nasdaq on top of it created avoidable timeouts. The scanner uses a bounded worker queue, so waiting tickers are not timed out before they actually start. The result table keeps every successfully scanned imported ticker with `TOTAL >= 85` (`DIP_SCANNER_VISIBILITY_THRESHOLD`) even without a fresh technical signal, **and every held Stock/ETF position regardless of signal or DIP** (`_include_scanner_result(row, dip_scores, held)`, 2026-10-10); other lower-ranked rows remain signal-only. Pridanie držaných titulov do univerza (2026-09-22) samo nestačilo: riadok bez signálu a bez DIP ≥ 85 sa po skene zahodil, takže 2026-10-10 nemalo stav grafu 34 zo 61 držaných titulov (NET, META, PLTR, TSM, TTD…) a štyri BUILD pozície s medzerou nad tranžu (LMT, GFS, NU, ON) hlásili „scanner titul nepokrýva“. Dôsledok opravy: držané tituly sú aj v hlavnej tabuľke Scannera (rozhodnutie používateľa) a Inbox/Pozornosť môže ukázať viac položiek „zlý graf“, lebo ich teraz vidí. Therefore `recent_signal` is nullable in cached scanner results: always use `(row.get("recent_signal") or {})`, including sort keys and crossover counters. HTML/bookmarklet import is intentionally disabled; legacy endpoints return 410. Large KPI cards were replaced by a compact status line.
- **EMA200 scan (serverový snapshot, rozhodnutie používateľa 2026-10-23).**
  `GET /api/scanner/ema200-scan` naďalej spúšťa manuálny beh; po úspešnom
  automatickom nočnom Scanneri sa sekvenčne obnovia scope `portfolio` a potom
  `all`. Výsledky sú atómovo uložené v `DATA_ROOT/ema200_scan_{scope}.json`;
  `GET /api/scanner/ema200-scan/latest` ich iba číta. Chyba behu zachová posledný
  dobrý výsledok a zapíše diagnostiku do `status`. Karta pri otvorení načíta
  serverový výsledok; localStorage je fallback, keď server ešte nemá výsledok.
  Existujúci ⏱ pill ukazuje vek aj zdroj („automaticky“ / „ručne“). Dôvod zmeny:
  používateľ chce, aby všetko vychádzalo z aktuálnych dát automaticky (2026-10-23).
  Výsledok je interpretačný a NEVSTUPUJE do C1–C4, DIP, DCA ani BUILD. Výpočet
  používa `_scan_ema200_distance()`, rovnaké `scanner_universe_from_dip()`
  univerzum a zdieľanú cache weekly sviečok. `scanner.js` ostáva deklaráciami;
  načítanie snapshotu sa spúšťa lenivo pri renderi.
  **Prvá verzia (modal) bola zlý dizajn — nahlásené hneď pri prvom použití:**
  beh trvá ~20-30s (studená cache), modal ukazoval spinner, ale bez jasného
  vizuálu to pôsobilo ako "nič sa nedeje"; a keď sa modal zavrel (klik mimo,
  Escape), výsledok bol nenávratne preč — žiadna cesta späť bez nového behu.
  Prerobené na trvalú kartu `#ema200-scan-section` v `.scanner-aux-grid`
  (vedľa Investor Inbox), rovnaký `.investor-week-card`/`.scanner-aux-card`
  vzor ako Weekly Plan a Investor Inbox: `ema200ScanData`/`ema200ScanLoading`/
  `ema200ScanError` sú modulové premenné, ktoré prežijú prepnutie tabu (overené
  naživo — 99 riadkov ostalo po Portfolio→Scanner prepnutí), takže sa k
  poslednému behu dá kedykoľvek vrátiť scrollom bez nového klikania. Tlačidlo
  v hlavičke karty (`ema200CardHead()`) sa počas behu disable-ne a ukáže
  "Skenujem…", card body ukáže explicitný text s odhadom trvania — žiadny
  neinformatívny spinner. Zbaliteľná (`toggleEma200CardCollapsed`,
  `td_ema200_scan_collapsed`, default ROZBALENÉ na rozdiel od Weekly
  Plan/Inbox, keďže je to nová funkcia, ktorú treba najprv objaviť), zbalený
  stav ukazuje jednoriadkový súhrn z posledného behu.
  Klikacia `.tool-table` (vlastný scroll wrapper `max-height:360px;overflow:auto`
  — karta nie je v bounded modal body ako predtým, takže sticky header
  potrebuje vlastného scroll rodiča, viď CSS pitfall vyššie o sticky
  hlavičkách), triedenie cez `sortEma200Scan`/zdieľaný `compareSortableRows`,
  `dist_pct` sa vždy triedi podľa absolútnej hodnoty (najbližšie k EMA200
  hore, nezávisle od znamienka). Riadky majú right-click menu
  (`onEma200ScanRowContextMenu`, zdieľaný `showContextMenu()`): Analytika /
  Grafy / Verdikt / Watchlist — rovnaký vzor ako ostatné right-click menu v
  appke (backlog položka o context menu). Prah "nebezpečne blízko"
  (`ema200_scan_threshold_pct`, default 5 %, len ABSOLÚTNA vzdialenosť — smer
  používateľ vyhodnocuje vizuálne, zámerne sa nekóduje) je v `⚙` nastaveniach
  **Rozsah `?scope=all|portfolio` (2026-09-23).** Prepínač v hlavičke karty
  „Všetko / Portfólio + ordery". `portfolio` skenuje LEN držané Stock/ETF tituly
  oboch účtov + tituly s čakajúcim Stock/ETF orderom (`_portfolio_order_rates()`,
  RAM/disk snapshot portfólia, žiadne eToro volanie). Je to rozsah na SERVERI,
  nie filter hotového výsledku: titul len s orderom a mimo DIP importu by v celom
  skene vôbec nebol. Každý riadok nesie `held` a `order_rates`; stĺpec Order
  (limitná cena, tooltip = odstup od EMA200) sa kreslí len keď ho nejaký riadok má.
  Každý rozsah má vlastný localStorage výsledok (`all` na pôvodnom kľúči
  `td_ema200_scan_result`, aby sa uložený beh nestratil; `portfolio` na
  `…:portfolio`), voľba v `td_ema200_scan_scope`. Rozsah sa fixuje pri štarte
  behu — prepnutie počas behu neukáže cudzí spinner, výsledok ani chybu.
  ako ďalší tunable. Čisto interpretačné — NEVSTUPUJE do C1–C4, DIP skóre ani
  scoringu.
- **Finviz DIP fetch update 2026-10-23:** Elite CSV is now the automatic server source
  when FINVIZ_API_KEY is configured. See the server scoring section above. Legacy notes follow.
- **Finviz DIP fetch (`POST /api/scanner/dip/finviz-fetch`) — LOKÁLNE IBA, HOTOVO 2026-08-23, UI TLAČIDLO ODSTRÁNENÉ V TEN ISTÝ DEŇ.**
  **Bežná cesta dnes NIE JE tento endpoint** — je to prevzatie používateľovej
  prihlásenej browser session cez Claude Code (Claude in Chrome rozšírenie
  v Brave): Claude stiahne stránky priamo z jeho relácie a uloží HTML do
  `G:\burza\finviz\`. Používateľ výslovne odmietol prácu s `FINVIZ_COOKIE`
  ako zbytočne komplikovanú (2400-znakový cookie s úvodzovkami, `setx` má
  limit 1024 znakov a na tom to padlo). Endpoint preto ostáva funkčný ako
  ZÁLOHA, ale tlačidlo z UI je preč — nemá zmysel držať v Scanneri tlačidlo,
  ktoré bez nenastaveného cookie len hádže chybu.
  Endpoint stiahne screenery z
  `DATA_ROOT/finviz_screeners.json` (gitignored, seeduje sa dvoma URL: Nasdaq-100
  `f=idx_ndx` a GARP+insider `f=cap_midover,fa_peg_u2,sh_insidertrans_pos`),
  rozparsuje ich rovnakou logikou ako pôvodný `scraper4_claude.py` a vráti
  `finviz_output.xlsx` na stiahnutie. Downstream Excel workflow ostáva nezmenený.
  **Endpoint odmieta bežať pri `RENDER=1`** — cookie nesmie ísť do cloudu.
  **Prihlásenie je NEVYHNUTNÉ a jeho absencia sa NEPREJAVÍ ako chyba.** Overené
  naživo 2026-08-23: anonymný fetch vráti HTTP 200 a validnú tabuľku, ale len
  s 11 DEFAULT stĺpcami namiesto 27 z používateľovej uloženej šablóny (v=150/
  v=151 sú viazané na účet; `preset=` anonymne tiež nefunguje). Preto
  `_require_finviz_template_headers()` tvrdo vyžaduje prítomnosť
  **`Sales YoY TTM` + `EPS YoY TTM`** a inak vráti 401. Nie je to kozmetika:
  tie dva stĺpce majú v `build_v3.py` scoringu hodnotu 12 a 13 bodov, takže
  tiché prebratie default dát by systematicky pokazilo DIP skóre. Overené aj
  end-to-end proti reálnemu Finvizu s neplatným cookie → korektne 401.
  Tieto dva stĺpce sa NEDAJÚ získať cez `c=` parameter (platné indexy sú len
  0–86 a ani jeden z nich to nie je) — netreba to znova skúmať.
  **Stránkovanie sa odvodzuje z textu „N Total"** na stránke, nie z pevného
  zoznamu `&r=`. Pôvodný ručný zoznam mal 11 URL a tíško vynechával poslednú
  stránku druhého screenera (104 výsledkov → chýbali APTV, ATO, SPGI, SYY).
  Requesty idú SEKVENČNE s 2 s pauzou — paralelné ťahanie cez Save Page WE
  spoľahlivo strácalo 2 z 11 stránok, sekvenčné prešlo 12/12.
  `screener.ashx` je od augusta 2026 301-redirect na `screener`; používaj nový
  tvar. `FINVIZ_COOKIE` je pridaný do `_scrub_token()`, takže sa nedostane do
  logov ani chybových hlášok.
- **DIP univerzum je len US — overené 2026-08-05.** Finviz vo free tieri ponúka iba
  `Any / AMEX / CBOE / NASDAQ / NYSE`; európske burzy sú za `Custom (Elite only)`.
  Dôsledok: európske tituly (`RHM.DE`, `NOVO-B.CO`, `TEP.PA`, `VWCG.L`, `CSG.NV`)
  sa do DIP rebríčka NIKDY nedostanú, takže v scanneri aj v heatmape ostávajú
  bez DIP a bez signálu — sivé znamená „scanner ich nepokrýva“, nie „sú zlé“.
  Netreba to znova skúmať; zmenilo by to len platené Elite konto alebo iný zdroj.
  **Spresnenie 2026-09-22:** platí to už len o DIP SKÓRE. Odkedy scanner
  univerzum pripája držané Stock/ETF tituly, európska pozícia signál aj
  `chart_health` dostane — sivá ostáva len tickerom mimo portfólia.
- **Chart Health** — scanner rows include `chart_health.daily` and `chart_health.weekly` (`OK` / `Risk` / `Bad`; **pole `status` je malými písmenami `ok`/`risk`/`bad`, veľké je len `label`** — BUILD readiness porovnával `== "Bad"`, takže titul s pokazeným grafom v produkcii nikdy neblokoval; testy to zakryli fixtúrou „Bad" z tejto dokumentácie. Porovnávaj vždy cez `.lower()` a testuj nad reálnym výstupom `chart_health()`) as a human visual-quality filter. It checks EMA regime, recent drawdown, simple swing structure, crash days, and red volume spikes. This is presentation/triage only: it must not change C1-C4, DIP score, scanner tier, or portfolio accounting.
- **Workflow badges** — scanner/chart/predictive/verdict expose a unified `+ WL` action via `addCurrentToWatchlist()` / `watchlistButtonHtml()`. Scanner ticker cells also show `PORT ±%` from `/api/portfolio/holdings`. Verdikt receives the current context ticker when opened from charts, scanner, or predictive.
   Scanner cache now stores `error_counts` and `error_samples` so the UI can explain large error counts instead of showing only a number. Main table still shows only tickers with a current technical signal; high DIP rank alone is not enough to display a row.

**Market context bar** (`#marketCtxBar`, chip-bar TRH nad Kandidátmi): `GET /api/market/context` → QQQ/SPY trend (EMA10/20 + 1M perf), VIX úroveň, 11 SPDR sektorov (1M ranking) synchrónne; Nasdaq-100 breadth (% nad EMA50/EMA200) v background threade (`_mc_breadth_worker`, sekvenčne — nie paralelne, OOM). Massive grouped EOD data add `Pulse`, A/D and `% above daily VWAP`. Disk cache `_market_context.json` (DATA_ROOT, 6h TTL, v .gitignore). **Zámerne NEOVPLYVŇUJE C1–C4 scoring** — čisto interpretačná vrstva; nemeniť bez explicitného rozhodnutia. JS: `loadMarketContext()` volaný z `ensureScannerMetaLoaded()`, breadth sa dotiahne retry-om po 60 s.

**Massive EOD layer:** `_massive_load_snapshot()` calls the grouped U.S. market
endpoint at most once per completed market date and persists only the union of
Nasdaq-100 and S&P 500 under `DATA_ROOT/massive_market/YYYY-MM-DD.json`.
`_sp500_universe()` refreshes Wikipedia membership every 7 days, normalizes
dot tickers to Massive's dash form, and uses stale disk cache on failure.
`_massive_universe_context()` independently computes advance/decline counts,
percent above daily VWAP, up/down volume ratio and a 0–100 Market Pulse for
Nasdaq-100 and S&P 500.
`enrich_scanner_payload()` attaches per-ticker `market_day` with daily change,
distance from VWAP and cross-sectional transaction activity percentile.
`GET /api/market/massive` exposes both contexts separately. This layer remains
interpretation-only until enough 90D+ validation data supports a scoring change.

Click on any ticker → `openScannerTicker(ticker)` → `switchMainTab('predictive')`.
Scanner rows also expose a dedicated **Verdikt** button → `openVerdictTicker()`.

## Verdict tab — key architecture

- Purpose: compress existing evidence into a beginner-friendly **ÁNO / POČKAŤ /
  NIE** answer for a 30–90 day horizon. It is an interpretation layer, not a new
  predictive model.
- Frontend only: `loadVerdict()` fetches existing `/api/chart`,
  `/api/ticker/insights/{symbol}` and `/api/market/context` payloads in parallel.
- Results use a 10-minute in-browser cache (`verdictCache`). `verdictLoadSeq`
  prevents an older response from overwriting a newer ticker after rapid
  navigation.
- `buildInvestorVerdict()` applies explicit deterministic gates. Do not replace
  them with another opaque 0–100 score.
- Output is deliberately limited to two positive arguments, two risks and one
  condition that would change the verdict. Detailed evidence remains in the
  Predictive tab via `openVerdictEvidence()`.
- **"Prečo NEkúpiť" brakes** (`buildVerdictBrakes()`): a separate FULL checklist
  of deterministic brakes rendered between evidence and condition — downtrend,
  earnings ≤ `earnings_warn_days`, price above mean analyst target, weak weekly
  trend, 90D signal win rate < 40% (≥ 5 completed), existing position weight ≥
  `dca_max_weight`. Unlike risks (max 2, curated), brakes list everything that
  applies; empty list renders an explicit "no brakes" line. Uses only already
  fetched data + `_holdings` global — no extra fetch, no scoring impact.
- Source availability chips expose Technika / Trh / Firma / Earnings. Missing
  optional insights are fail-soft and lower confidence; they must not turn an
  otherwise valid technical setup into an automatic negative verdict.
  **Chips mean "dáta sú dostupné", NIE "sú priaznivé"** — pôvodne zelené s
  fajkou (rovnaká farba ako "bullish" všade inde v appke), takže štyri zelené
  fajky vedľa NIE verdiktu pôsobilo ako protirečenie. Opravené 2026-08-13:
  vlastný label "Dostupnosť dát pre vyhodnotenie" + tooltip + neutrálna modrá
  namiesto `var(--up)`.
- **Dva nezávislé verdikty vedľa seba — DIP a Trend, HOTOVO 2026-08-13.**
  `buildInvestorVerdict()` (DIP, mean-reversion, existujúci) a
  `buildTrendVerdict()` (Trend, momentum, nový) odpovedajú na inú otázku a
  ZÁMERNE sa nezlučujú do jedného čísla — používateľské rozhodnutie po tom,
  čo pri LRCX videl DIP verdikt NIE napriek peknému grafu (cena držala EMA10
  nad EMA20, nad EMA200), lebo DIP hľadá SLABOSŤ v silnom titule (C1-C4:
  RSI<45, blízko EMA20/Kijun, oversold z-score), nie silu.
  `buildTrendVerdict()` nepoužíva `today_raw_score`/C1-C4 vôbec — počíta
  výhradne z `data.daily_indicators` (ema10/20/50/200, rsi), ktoré sú tam
  vždy nezávisle od `detail=basic/advanced` (doplnené v tom istom dni pri
  Analytika prestavbe, žiadny nový fetch). Základná podmienka: EMA10>EMA20 na
  weekly AJ daily naraz. Nad tým štrukturálne potvrdenie — aspoň jedno z: nad
  EMA200 / odraz od EMA200 (low niektorej z posledných 10 sviečok sa priblížil
  k EMA200 na danú dátumu, cena teraz nad ňou) / prienik cez EMA50 (cross-up
  v okne 10 dní, cena stále drží nad). RSI 50-70 = "podporujúce" (zdravá sila,
  nie eufória); nad 70 aj pod 50 sú riziká, nie automatický NIE.
  Zámerne rovnaké `earningsRisk`/`marketAdverse` gate ako DIP verdikt
  (duplicitný výpočet, nie zdieľaný stav — obe funkcie musia ostať plne
  nezávislé). Render: `renderTrendVerdict()` do `#trendVerdictContent`,
  rovnaká `.verdict-hero verdict-${verdict}` trieda ako DIP (farby sa
  aplikujú automaticky), `.verdict-mode-tag` label ("DIP VSTUP"/"TREND
  VSTUP") na oboch kartách, aby ani jedna nepôsobila ako tá "hlavná".
  `.verdict-dual` (flex row, `@media max-width:900px` sa zloží pod seba).
  Overené naživo na LRCX: DIP hlásil POČKAŤ (weekly uptrend, ale C1-C4
  0/4 — žiadny dip setup), Trend hlásil NIE (EMA200/EMA50 štruktúra OK, ale
  daily EMA10/20 v tú chvíľu nesedelo s weekly) — dva rôzne, KOREKTNÉ pohľady
  na ten istý ticker naraz, nie rozpor.
- The Predictive Decision Bar and Scanner rows both link to the Verdict tab.

Scanner row badges (rendered by `applyScannerBadges()`, data loaded by `ensureScannerMetaLoaded()`):
- **Portfolio holding (●)**: `GET /api/portfolio/holdings` → `_get_portfolio_holdings()` aggregates both accounts' positions from portfolio disk cache into `{symbol: {pnl, pnl_pct, amount}}`. Green/red dot + P/L% → DCA vs fresh entry decision. No extra eToro calls.
- **Earnings warning + other lightweight badges** - Scanner shows the earnings calendar and existing non-news badges.

- **`/api/scanner/notes`** — GET/POST global notes panel content → `/data/scanner_notes.json`. Single HTML blob, not per-ticker.
- **Export/kopírovanie** block is above KPI tiles (collapsed by default).
- **Notes panel** sits to the right of the results table (flex row), resizable horizontally. Below 1100px flips to column layout.
- **Scanner decision CSS**: `.scanner-label.buy` / `.scanner-label.counter` / `.scanner-label.watch` — aligned with `.pc-decision-badge.*` in Predictive. DIP quality still uses `.scanner-label.strong` / `.scanner-label.weak` (separate meaning).

## Alpha Vantage removed (2026-10-12)

Historical note: Alpha Vantage was removed after `NEWS_SENTIMENT` returned "This is a premium endpoint" on the free key; FMP legacy sentiment feed and v3 `stock_news` return 403 (legacy users before 2025-08-31 only), FMP stable news endpoints return 402, and Finnhub `/news-sentiment` plus `/stock/social-sentiment` return 403 on the free key (only `/stock/insider-sentiment` and `/company-news` work). Removed AV fetching, caches, sentiment routes, per-ticker UI, and API-key configuration. Do not re-add a news-sentiment column without a verified free source.

## News and events data

- **Kryptosprávy.** `GET /api/news/portfolio` číta držané akcie a krypto z uložených pozícií oboch účtov. Pre krypto používa RSS Cointelegraph a Decrypt (jeden fetch na zdroj) a Yahoo vyhľadávanie podľa názvu mince. RSS páruje podľa celého názvu alebo aliasu bez ohľadu na veľkosť písmen a podľa veľkého symbolu od troch znakov. Zdroje krypta majú samostatné záznamy v `portfolio_news_v2.json` s TTL 6 h a opakovaním po chybe o 1 h, pričom chyba zachová posledný úspešný výsledok. Platí spoločný rozpočet 25 s a najviac tri rôzne URL za sedem dní na mincu. API rozlišuje riadky cez `asset_type`.
- **Preklad titulkov správ.** Endpoint hneď vráti dostupné preklady a `title_sk_pending` počas práce na pozadí. Úloha berie najviac 200 titulkov po 20. Každý poskytovateľ má na dávku 45 sekúnd. Prvý je DeepSeek (`DEEPSEEK_API_KEY`), záloha je Gemini (`GOOGLE_API_KEY`). Každá úspešná dávka sa atomicky uloží podľa SHA-1 titulku do `DATA_ROOT/news_title_sk.json`. Ak dávka zlyhá u všetkých dostupných poskytovateľov, úloha sa skončí a ďalší pokus počká 10 minút. Aktívna záložka Správy si preklady ticho dočíta po 20 sekundách, najviac trikrát na jedno načítanie stránky. Pôvodný titulok ostáva v tooltipe prekladu.
- **Earnings calendar** (`GET /api/earnings`): fresh Finviz lookup first, then the existing Finnhub bulk calendar / per-ticker Finnhub -> Yahoo calendar -> yfinance chain. Finviz `Earnings Date` is US Eastern `M/D/YYYY h:mm:ss AM/PM` and may be the LAST reported date: only dates >= today ET are upcoming. Quotes older than 72h are ignored. Time >=16:00 is `amc`, <=09:30 is `bmo`, otherwise null. `_earnings_next_date` checks Finviz before even the 7-day symbol cache; bulk calendar overlays Finviz at read time, with per-symbol `sources`/`times`, without persisting those overrides into the Finnhub cache. 24h bulk cache in `_earnings_calendar.json`, 1h negative cache. Scanner shows grey `E: date`, orange warning when earnings are due within 7 days (`EARNINGS_WARN_DAYS`), or `E: n/a`; Predictive shows a persistent card with an unavailable placeholder if no date exists. `loadEarningsCalendar()` must set `_earningsDates = {}` on empty/error responses.
- **ApeWisdom Reddit mentions** (`GET /api/reddit/mentions`): server fetch (httpx and browser User-Agent; apewisdom.io has no CORS headers), top 5 pages, 6h cache in `_apewisdom.json`, async lock prevents concurrent refetch. Badge `r/{mentions}` is colored by 24h rank move: yellow up / blue down, measuring attention rather than direction.

## Yahoo quoteSummary — key architecture

**Role:** Kompaktný firemný kontext: insider transakcie, EPS história,
analytický konsenzus, cieľové ceny, short interest a earnings záloha.

- **Auth:** `_yahoo_get_auth()` — session cookie z `fc.yahoo.com` (vracia 404, ale nastaví cookie) + crumb z `/v1/test/getcrumb`, cache 30 min, retry pri 401/403. Browser UA povinný.
- **`_yahoo_quote_summary(sym, modules)`** — fail-soft wrapper na `v10/finance/quoteSummary`.
- **`GET /api/ticker/insights/{symbol}`** — primárne **Finnhub**:
  `/stock/insider-transactions`, `/stock/earnings`, `/stock/recommendation`,
  `/stock/price-target` a `/stock/metric`. Doplnkové endpointy sú fail-soft:
  ak free tier konkrétne pole neposkytne, zvyšok karty funguje. Yahoo
  quoteSummary (`insiderTransactions,earningsHistory,earningsTrend,calendarEvents,recommendationTrend,financialData,defaultKeyStatistics`)
  je fallback — **z Render IP neprejde ani s crumb flow** (overené 2026-06-12).
  Disk cache `yahoo_insights/{SYM}.json` (DATA_ROOT, 12h TTL, 1h negative,
  stale fallback, v `.gitignore`). `INSIGHTS_SCHEMA_VERSION` invaliduje starý
  formát cache po rozšírení polí.
- **Finviz target (2026-10-24):** fresh lookup `target_price > 0` overrides the mean target at insights read time (`price_target.source="finviz"`), including warm/stale insights cache returns. The raw insights cache and target carry-over remain untouched, so missing/expired Finviz data falls back to Finnhub/FMP/Yahoo and the carried target exactly as before. `INSIGHTS_SCHEMA_VERSION` is NOT bumped. `finviz_analyst_recom` (1=Strong Buy ... 5=Strong Sell) is a separate field, never a replacement for Buy/Hold/Sell counts. Portfolio Cieľ and Firma & očakávania label the Finviz target source.
- **Earnings reťazec** (`_earnings_next_date`): fresh upcoming Finviz → bulk Finnhub → Finnhub `?symbol=` → **Yahoo calendarEvents raw** → yfinance `.calendar`. Yahoo čísla sú `{raw, fmt}` objekty — vždy cez `_yraw()`.
- **Frontend:** karta `#insightsCard` v Predictive sidebar
  (`pc_loadInsights`) má názov **Firma & očakávania**: insider 90d, EPS
  beat/miss, Buy/Hold/Sell s priemerným targetom v zátvorke a short interest
  klasifikovaný ako nízky / zvýšený / vysoký, plus riadok **Solventnosť**
  (Net Debt/EBITDA + krytie úrokov). Solventnostné polia idú z TEJ ISTEJ
  Finnhub `metric=all` odpovede ako short interest — žiadne nové volanie — a
  medzi obnovami sa prenášajú rovnako ako `price_target` (schéma sa preto
  NEBUMPOVALA). AI export ich číta iba z disk cache (`_assistant_solvency`),
  nikdy nefetchuje: chýbajúci blok znamená „nevieme", nie „zdravá súvaha".
  Tieto polia sú interpretačné a NEVSTUPUJÚ do C1–C4 ani ML.
- **Portfolio target column:** `PORT_COLS.analystTarget`, default hidden and
  stocks-only. Lazy-loads `/api/ticker/insights/{symbol}` only when visible,
  deduplicates requests across accounts/trades with `portfolioAnalystCache`,
  and renders target + Buy/Hold/Sell counts. Color is green only when Buy is
  the largest bucket, red when Sell is largest, otherwise yellow.
  Partial Finnhub insights are enriched from Yahoo when consensus is missing
  or the mean price target is null/zero; the frontend accepts only targets > 0.
- **Portfolio column sizing:** every visible column resolves through
  `portColWidth()` (`saved width -> PORT_DEFAULT_WIDTHS`). The table width is
  the exact sum of visible columns, so resizing one column never stretches the
  last column; unused viewport space remains empty on the right.
- **Massive diagnostics:** `GET /api/diagnostics/massive` probes the Render-only
  `MASSIVE_API_KEY` against daily bars, previous-day aggregates, the grouped
  U.S. daily market snapshot, and ticker reference data. It returns capability
  metadata only and never includes the key or raw request URL.
- **Company profile "O firme"** (`GET /api/ticker/profile/{symbol}`): karta
  `#companyCard` v Analytika sidebar nad `#insightsCard` (`pc_loadCompanyProfile`,
  volaná vedľa `pc_loadInsights`). Zdrojová reťaz Massive
  `/v3/reference/tickers/{sym}` (jediný zdroj s plným `description`) → Yahoo
  `assetProfile` → Finnhub profile2; prvý zdroj je základ, ďalšie len dopĺňajú
  chýbajúce polia, stop keď existuje popis. Disk cache
  `DATA_ROOT/company_profiles/{SYM}.json` (30d TTL, 1h negative, stale
  fallback, v .gitignore). Popis je anglicky (žiadny preklad). Dlhý popis má
  CSS line-clamp + `pc_toggleCompanyDesc()` viac/menej. Fail-soft: pri chybe
  sa karta jednoducho nezobrazí. Interpretačná vrstva — NEVSTUPUJE do C1–C4,
  ML ani Verdiktu.
- **Inštitucionálne držby / SEC 13F** (`GET /api/ticker/institutional/{symbol}`):
  interpretačná karta `#institutionalCard` v Analytika sidebare
  (`pc_loadInstitutional`). Universe je striktne union watchlistu a Stock/ETF
  pozícií z oboch účtov cez existujúce `_read_watchlist_file()` +
  `_get_portfolio_symbols()`/`_get_portfolio_holdings()`; DIP scanner universe
  sa sem NIKDY nepridáva. Request je neblokujúci: okamžite vráti poslednú disk
  cache alebo explicitný `available:false` stav a iba spustí single-flight
  daemon worker. Prvá návšteva nového/cold tickeru preto ukáže „dáta sa
  pripravujú“; ďalšia návšteva po dokončení číta hotovú cache.
  Worker najviac raz za 7 dní objaví najnovší ZIP automaticky zo SEC stránky
  (povinný identifikačný `User-Agent`), pričom 99 MB archív znovu sťahuje a
  parsuje iba keď sa zmení URL obdobia. ZIP existuje len ako dočasný súbor a vo
  `finally` sa zmaže; `INFOTABLE.tsv` sa NIKDY celý nerozbaľuje ani nenačíta do
  RAM — `ZipFile.open()` → `TextIOWrapper` → `csv.reader`, okamžitý filter na
  malú množinu CUSIPov. Agregácia na ticker drží unikátne
  `ACCESSION_NUMBER`, počet filerov a súčet `SSHPRNAMT`; posledné dve obdobia
  dávajú delta filerov a percentuálnu q/q delta akcií.
  CUSIP gotcha: SEC 13F nemá ticker a **overené priamo 2026-08-11** — OpenFIGI
  forward `TICKER` mapping NIKDY nevracia CUSIP (odpoveď má len figi/name/
  ticker/exchCode metadata), takže vetva na explicitné CUSIP pole je mŕtvy kód
  ponechaný ako budúcoodolná poistka, nie aktívna cesta. Jediná reálne
  fungujúca cesta je učenie CUSIPu z unikátnej presnej normalizovanej zhody
  OpenFIGI issuer name s equity riadkom SEC (ambiguita zostane `unresolved`,
  nikdy falošná nula) — **funkčnosť potvrdená end-to-end behom proti živému
  SEC/OpenFIGI** (AAPL→037833100, MSFT→594918104, NVDA→67066G104, zhoda so
  známymi CUSIPmi; 42 s na stiahnutie 99 MB + spracovanie 3,8M riadkov na 3
  tickery). Stabilná mapa je v
  `DATA_ROOT/institutional_13f/cusip_map.json` (180d), agregáty/stav v
  `state.json`; oba zápisy idú cez `_atomic_write_json`, adresár je v
  `.gitignore`. Výpadok SEC/OpenFIGI zachová starú úspešnú cache a skúsi sa
  znovu po 1 h — „teraz sa nepodarilo“ NIE JE „nula držiteľov“. Skutočná nula
  je dostupný výsledok pre bezpečne vyriešený CUSIP bez matching riadka.
  Limity: Form 13F je US-only a prirodzene oneskorený približne 45 dní;
  európske tickery typicky nemajú 13F záznam. Táto vrstva NEVSTUPUJE do C1–C4,
  DCA, scanner tier, Verdikt/BUILD ani ML a nesmie sa bez explicitného
  rozhodnutia zmeniť na buy/sell signál.
- **`#predictiveTab .pred-row` CSS chýbalo úplne — OPRAVENÉ 2026-08-11.** RS,
  insights aj inštitucionálna karta v Analytika sidebare renderujú riadky
  `<div class="pred-row"><span class="key">…</span><span class="val">…</span></div>`,
  ale `.pred-row`/`.key`/`.val` nemali žiadny CSS predpis — popisok a hodnota
  sa lepili bez medzery ("13F fileri3 437"). Objavené až na živom screenshote
  novej karty, hoci diera bola v kóde od skoršej session (predtým si to nikto
  nevšimol). Pridané pod `#predictiveTab .card-title` — `display:flex;
  justify-content:space-between`, `.key` tlmená farba, `.val` mono/tučné.
  Pri pridávaní ďalšej `.pred-row` karty netreba nový CSS, tento už pokrýva
  všetky.
- **Chart panel → Analytika button:** `.p-btn-an` (🔬) v hlavičke každého
  panelu (aj chart dock — rovnaký `createPanel` factory) volá
  `openPanelInAnalytika(id)` → číta aktuálnu hodnotu `.p-sym` (nie
  `cfg.symbol` — ticker sa dá v paneli prepísať) → `openScannerTicker(sym)`.
- **Chart position badge:** `renderChartPositionBadge` ukazuje
  `N× · $invested · ±P/L` — invested je `live.amount` z
  `getPortfolioLiveAggregateForSymbol` (súčet `pos.amount` cez oba účty,
  rovnaká agregácia ako P/L), formát `toLocaleString('sk-SK')` bez desatín.
- **Čakajúca objednávka na grafe — jemná žltá čiara.** `etoroOrdersAll` (`live.js`,
  vedľa `etoroPositionsAll`) sa plní z toho istého `/api/etoro/portfolio` fetchu
  ako pozície (`loadPositionsForAccount`), žiadne extra API volanie. Line sa
  kreslí pre KAŽDÝ ticker s objednávkou, nezávisle od toho, či ho aj držíš —
  v `charts.js` `applyEtoroMarkers()` (Grafy panely + chart dock, zdieľaný
  `createPanel`) je preto pred "no positions → return" vetvou, inak by sa
  objednávka bez pozície nikdy nevykreslila. V `predictive.js` je duplicitne pre
  weekly (`pc_realSeries`, `renderCharts()`) aj daily (`pc_dailyMainSeries`,
  `renderDailyMain()`). Market order bez `rate` (0/null) sa ticho preskočí —
  nedá sa nakresliť čiara bez cieľovej ceny. Farba `CHART_COLORS.pendingDim`
  (`#f59e0b66`, poloпriehľadný amber), `LineStyle.Dotted` — odlíšené od
  pozičných čiar (`Dashed`, plná farba účtu). **Čistenie pretrvávajúcich sérií:**
  `pc_realSeries`/`r.candleSeries` (chart panely) žijú medzi reloadmi tickera,
  takže staré čiary sa MUSIA explicitne zmazať (`removePriceLine`) pred
  pridaním nových — `r.orderPriceLines`/`pc_orderPriceLines` polia na to;
  `renderDailyMain()` naopak celý chart/sériu vytvára nanovo pri každom
  volaní, takže tam čistenie netreba.
- **Chart order badge** (`renderChartOrderBadge`, len `charts.js` — čiara vidno
  aj v Analytike, ale panel info riadok je len v Grafoch/chart docku): pod
  `.p-pos-badge` v info riadku panelu (`Order: cena` / `Orders: cena1, cena2 ·2`
  keď je viac objednávok na ten istý ticker) — vertikálny scroll v LWC nie je,
  takže žltá čiara na grafe môže byť mimo viditeľnej oblasti; badge je odpoveď
  na to, nie zmena grafu. Rovnaký `Number(o.rate) > 0` filter ako čiara (market
  order bez ceny sa nezobrazí). Patchované v `updateChartLiveBadges()` presne
  ako `p-pos-badge` (insert/replace/remove pri každom reloade), aj v initial
  `infoEl.innerHTML` render.
- **Scanner insider badge:** zatiaľ NEIMPLEMENTOVANÝ — batch cez 100 tickerov treba riešiť šetrne (sekvenčný worker ako breadth), nie per-row fetch.

## Removed virtual trading bot

Bot UI and `/api/bot/*` endpoints were removed on 2026-06-29 to reduce memory surface in the single 512 MB Render process. If revived, treat it as a separate project/service, not an always-imported dashboard module. Existing `/data/bot_portfolio.json` may remain on disk but no active code reads or writes it.


## Retired Alert center

The old header **Alerty** button and `/api/events` endpoint were removed after
Investor Inbox became the single triage surface. Do not reintroduce parallel
time-window alerts unless there is a new, explicit workflow need. Standing
states such as DCA, profit-taking, chart-health risk, earnings and scanner
opportunities belong in `GET /api/investor/inbox`, grouped by ticker.

## Data flow worth knowing

- `GET /api/news/portfolio` powers the dedicated Správy tab and the small Home count. For stocks it reads processed snapshots from both accounts and fetches Yahoo then Finnhub within the shared 25 s batch budget (four workers, 5 s per request), and atomically caches `portfolio_news_v2.json` for 6 h (failed refresh retry after 1 h). At most three items per ticker are shown, with a hard 7-day cutoff applied to fetched and cached entries. Classification lives in `NEWS_COMMENTARY_SOURCES` and `NEWS_COMMENTARY_TITLE_PATTERNS`; commentary includes Zacks, Simply Wall St., Insider Monkey, Motley Fool, Trefis, StockStory, 24/7 Wall St., GuruFocus, TIKR, Moneywise, Stocktwits and Seeking Alpha, plus opinion-style headlines. Everything else is wire. Measurements from production (2026-09-29): 53/59 held stocks had news; about 26% of articles were buy/opinion commentary and about 20% wire/agency. Yahoo supplied roughly 9 articles per ticker/week, 4-5 primary (ticker first in relatedTickers). ADI.US and BRK.B are normalized for lookup; foreign suffixes stay unchanged and may have no news.


- **`_yf_download_cached` skúša Massive pred yfinance.** yfinance je na free tieri najkrehkejší zdroj (rate-limit → prázdne grafy, scanner "chyby"). `_massive_daily_bars(ticker, period, interval)` ťahá denné/týždenné bary z Massive `/v2/aggs/ticker/.../range/1/{day|week}/...` (Polygon-style), yfinance je fallback. Intraday (1h/4h) ostáva na yfinance (free Massive plán ho nemá). Po prvom `NOT_AUTHORIZED` sa Massive bary vypnú flagom `_massive_bars_disabled` (žiadny opakovaný latency hit). `get_chart` (weekly predictive) má Massive len ako fallback keď yfinance vráti prázdno. **Over cez `/api/diagnostics/massive`, či free plán per-ticker agregáty vôbec dáva** — ak nie, všetko padá späť na yfinance bez zmeny správania.
- **Massive `adjusted=true` sa nedá slepo veriť — vie vrátiť split-neupravený close aj napriek requeste. OPRAVENÉ 2026-08-13.** Objavené naživo na MNST: Analytika/Verdikt-text (yfinance/Massive zdroj) hlásili RSI 11,7, kým Verdikt-embedded mini-graf (eToro zdroj cez `/api/ohlcv`) hlásil RSI 47,3 pre ten istý deň — používateľ si to okamžite všimol ako protirečenie. Príčina: `daily_candles`/`daily_indicators` z `/api/chart` mali surový close skok 90,36 → 45,53 v jednom bare (klasický 2:1 split artefakt), hoci `_massive_daily_bars()` posiela `adjusted=true`. RSI-14 počítaný cez takýto falošný "50% jednodňový krach" dá nezmyselne nízke číslo — a **rovnaký mechanizmus môže poškodiť AKÝKOĽVEK indikátor citlivý na krátkodobý cenový pohyb** (EMA/SMA falošné cross, MACD spike, ADX falošná volatilita) a hlavne `score_signal_day()`/C1-C4 — falošný krach trivialne splní c2 (RSI<45) aj c4 (z-score≤-1,5), takže mohol historicky vygenerovať falošné BUY signály presne okolo split dátumov pre akýkoľvek ticker, ktorý kedy splitol počas sledovania. **Fix:** `_massive_apply_unadjusted_splits(df, ticker)` — po `_massive_daily_bars()` skontroluje známe splity (`_massive_splits()`, samostatný Massive endpoint/auth flag) a manuálne dorovná IBA tie, kde surový skok cez hranicu dátumu splitu zodpovedá neupravenému pomeru (tolerancia 25 %) — ak Massive dáta už boli správne upravené, skok je ~1,0 a nič sa nemení, takže dvojnásobná adjustácia nehrozí. Regresné testy (`MassiveSplitAdjustmentRegressionTests`, 4 testy) používajú presne MNST čísla z tohto nálezu. **Neopravené zámerne:** historické záznamy v `predictive_signals_log.json`/archíve okolo minulých splitov sa NEPREPOČÍTAVAJÚ spätne — fix zabraňuje len budúcim výskytom. Ak sa niekedy bude počítať win-rate/regime analytika pre ticker so známym splitom v histórii, zvážiť backfill.
- **Analytika vykresľuje eToro sviečky, počíta z yfinance/Massive.** `get_chart` interne stále počíta signály/backtest/predikciu z yfinance-derived `df`/`df_d` (nezmenené — 2026-07-08 explicitné rozhodnutie, aby sa nemenila analytická filozofia). Tesne pred návratom `_etoro_display_candles(ticker, interval, count)` znovupoužije `get_ohlcv()` (rovnaká funkcia ako Grafy panel, teda rovnaký eToro broker feed + disk cache) a JEHO výstup ide do vrátených polí `candles`/`daily_candles` — takže graf v Analytike vyzerá rovnako ako v Grafoch pre ten istý ticker. Interné premenné `candles`/`daily_candles` (yfinance-based) sa naďalej používajú na `pred_candle`/`pred_current_candle`/`current_week_open` — teda display a computation sú od tohto momentu zámerne rozdielne zdroje. Fail-soft: `_etoro_display_candles` vráti `None` pri chýbajúcom instrumente/výpadku proxy → padá späť na pôvodné yfinance sviečky (predchádzajúce správanie, žiadna zmena). Markery (signály, eToro pozície, patterny) fungujú ďalej bez úprav, lebo `resolveMarkerTime()`/index-matching vo frontende už boli navrhnuté na toleranciu dátumových nezhôd medzi eventom a candle sériou.
- **ML + HMM model cache (`_MODEL_CACHE`).** `train_ml_model` a `detect_market_regime` sa inak fitovali pri každom `/api/chart` requeste. Cache kľúč `ticker:period:1wk:{posledná_sviečka}:{n}` → fit sa robí raz za sviečku. ML ukladá len `(acc, bull_prob)` (model je downstream nepoužitý → šetrí RAM), HMM celý dict. Max 256 záznamov, LRU prune.
- **OHLCV cache is incremental.** `cache/ohlcv/{SYMBOL}_{INTERVAL}.gz` stores up to 1000 candles. Subsequent fetches request a tail (3–50 candles) and merge by `fromDate` key. Full refetch only on first load.
- **Legacy portfolio analytics cleanup.** The old standalone analytics view and its orphaned routes/renderers were removed; DCA candidates remain in the Portfolio tab as the only survivor from that area. Reintroduce any broad portfolio analytics only with a visible UI home and explicit purpose.
- **Portfolio correlation map.** `GET /api/portfolio/correlation?days=90` computes Pearson correlation of daily returns for held tickers (both accounts, top 30 by amount) purely from OHLCV disk cache — no new API calls, 15-min RAM cache (`_CORR_CACHE`), fail-soft skip for tickers without enough cached candles (`skipped[]`, min overlap 30 days). Rendered as a collapsible heatmap card in Portfolio below DCA (`portfolio-corr`, `loadCorrelationCard`/`renderCorrCard`, default collapsed via `td_portfolio_corr_collapsed`). Cell colors are RISK semantics on purpose: red = moves together (hidden concentration), green = negative correlation (diversification). `pairs_high` lists pairs ≥ 0.80. Interpretation only — never feeds C1–C4, DCA, or accounting.
- **Basic/Advanced UI mode.** Header button `ui-mode-btn` stores `td_ui_mode` (`advanced` default to avoid surprise after deploy). CSS hides `.advanced-only` and shows `.basic-only`; navyše Analytika posiela do `/api/chart` parameter `detail=basic|advanced`. Basic neráta ML/HMM ani segmentovú 90D analytiku, neposiela váhy/hit-rate/regime/segmenty a používa najviac jeden cachovaný backtest; graf, setup, história signálov, overlay, percento úspešnosti a modelový chart ostávajú funkčné. Prepnutie z Basic na Advanced počas otvorenej Analytiky automaticky donačíta plný payload. Portfolio correlation map sa v Basic vôbec nerenderuje/nefetchuje; DCA ostáva dostupné, ale po novom otvorení zbalené. Scanner Basic schová raw detail/import diagnostiku/počty a radar obmedzí na 3 karty. História ako samostatný tab je v Basic skrytá.
- **DCA candidates.** `/api/portfolio/dca?account=&loss_pct=15&dip_min=95&max_weight=10` joins aggregated per-ticker position P/L (eToro) with the DIP ranking (Finviz import). Flags positions at a loss ≥ `loss_pct`: `dca` (DIP ≥ dip_min, weight < max_weight — quality dip), `concentrated` (dca conditions met but weight ≥ max_weight), `value_trap` (trigger met, DIP < dip_min), `no_data` (in loss but ticker outside DIP dataset). Decision metric is **aggregate position P/L** (sum of all tranches), NOT newest trade. Defaults aligned with the app: `loss_pct=15` marks a deeper loss threshold, `dip_min=95` matches `DIP_STRONG_THRESHOLD`. Returns `dip_updated_at` so the UI can show DIP data age (manual import can be stale). Rendered as a card inside the Portfolio tab (`portfolio-dca`, via `loadDcaCandidates`/`renderDcaCard`) because DCA only makes sense for already-held tickers. Interpretation only — NEVER feeds C1–C4, scanner tier, or portfolio accounting. Deliberately NOT an Alert Center source: DCA is a standing state, not a time-windowed event.
- **Farebné štítky tickerov (`GET/POST /api/portfolio/tags`).** Ručná vizuálna
  pomôcka v Portfóliu: používateľ si definuje štítky (názov + farba, max 12) a
  priradí JEDEN na ticker; symbolová bunka sa prefarbí a názov štítku je v
  `title`. Ukladá sa do `DATA_ROOT/ticker_tags.json` (gitignored, atomický zápis
  pod zámkom, vzor `position_classes.json`). Definície sa zapisujú ako celý
  zoznam, priradenia čiastočne (`null` maže jedno). **Zmazanie štítku v tom
  istom zápise vyčistí aj jeho priradenia** a GET filtruje odkazy na neexistujúce
  id — inak by ostala bunka zafarbená bez vysvetlenia. Priradenie je
  OPTIMISTICKÉ (`portfolioTagAssignSeq` drží poradie): POST vie čakať v rade za
  načítavaním grafov — nameraných 9 s — a pôvodná verzia pod globálnym
  `portfolioTagsBusy` po celý ten čas ticho zahadzovala ďalšie kliky, takže to
  pôsobilo ako rozbitá funkcia. Pri chybe sa zmena vráti späť.
  **Je to čisto prezentačná vrstva** — NEVSTUPUJE do C1–C4, DIP, DCA, BUILD,
  scanner tieru, Verdiktu ani AI exportu, a je zámerne oddelená od
  `position_class` (tá riadi cieľové váhy a kapitál, toto je pracovná pozornosť).
  Nie je to náhrada za zrušenú „tézu k pozícii" — tá bola voľný text na KAŽDÝ
  trade; toto je farba na ticker, nastavená jedným pravým klikom.
- **Portfolio attention filter.** The `Pozornosť` toggle in the Portfolio tab is a view-only focus layer. It calls `GET /api/investor/inbox`, uses grouped `items[]` by ticker as the single source of truth for DCA/earnings/chart-health reasons, and adds only a cheap local daily-price-move reason from `currentRate` vs `previousClose` (`attention_daily_pct`, percent-only — no USD threshold, deliberately simple). For Stock/ETF, `previousClose` now comes from `_get_market_prev_close()` — eToro official closing price first, Massive/yfinance daily bars as fallback (viď pitfall o `dailyPnL`); other types fall back to eToro OHLCV cache. This same threshold is also passed to `/api/movers` as `min_change`, so Top pohyby opens only charts above the configured daily-move threshold. Caveat: eToro UI can still use spread/internal session rules, so daily % values may differ; always mention this when changing daily-percent logic. `PORT_ATTENTION_IGNORED_KINDS` drops `opportunity` (scanner-only, not a held ticker) and `profit` (+150% P/L check — user handles outsized gains manually via the year-test star, not through this filter) from the inbox reasons before they reach Portfolio. It does not change summary totals, accounting, scanner scoring, or DCA thresholds. In `Per ticker` it shows only attention tickers; in `Per trade` it keeps all tranches for any ticker that needs attention. State is persisted as `attentionOnly` in `td_port_${pid}` and is ANDed with the existing asset-type filter.
- **Threshold settings (⚙).** `GET/POST /api/settings` persists user-tunable thresholds in `DATA_ROOT/dashboard_settings.json` (gitignored): `dca_loss_pct` (15), `dca_dip_min` (90), `dca_max_weight` (10), `attention_daily_pct` (2), `earnings_warn_days` (7), `risk_per_trade_pct` (1), `atr_stop_mult` (1.5). Server is the single source of truth because DCA thresholds are consumed server-side by Investor Inbox — do NOT move these to localStorage. `/api/portfolio/dca` query params default to `None` and fall back to settings; explicit params still override. Frontend mirrors defaults in `dashSettings` (loaded in init `Promise.all`) and the ⚙ header button opens the settings modal; saving invalidates `_dcaCache` + attention cache and re-renders. POST validates ranges (`_DASH_SETTINGS_LIMITS`) and rejects out-of-range with 400.
- **Verdict "Koľko kúpiť" kalkulátor.** `buildPositionSizing()` (verdict.js) je deterministický risk-based sizing pod bŕzdami: ATR14 z `daily_candles` client-side, **voľný cash Účtu 1 LEN** (nie equity, nie súčet oboch účtov — user rozhodnutie) z `portfolioAccountData['1'].summary.cash` (fallback `etoroSummary['1'].cash`), `risk_per_trade_pct × cash / (atr_stop_mult × ATR14)` = počet akcií, capnuté na `dca_max_weight` % cash (nie % equity — flag `capped:true`). Fail-soft: bez cash Účtu 1/candles vráti `{available:false, reason}` — NEFALLBACKUJE na equity ani na cash Účtu 2, aj keby tam voľné prostriedky boli. Žiadne nové API — všetko z UŽ načítaných dát. Prahy meniteľné cez ⚙ (`set-risk-per-trade`, `set-atr-stop-mult`), rovnaká vrstva ako DCA prahy. Interpretačná pomôcka — NIKDY nespúšťa obchod, len vypočíta.
- **Portfolio cache (positions/orders) TTL = 24h, RAM backed by disk.** `POSITIONS_CACHE_TTL = 86400` — zoznam pozícií/objednávok sa mení zriedka; live ceny a P/L idú nezávisle cez WS. `get_portfolio` (`/api/etoro/portfolio`) je jediný zdroj snapshotu a ukladá processed shape (`positions/summary/mirrors/orders`) do RAM aj `cache/portfolio/processed_{account}.gz`. Kompatibilný `/api/etoro/positions` už nevykonáva druhý eToro fetch ani nemá vlastnú cache; iba preloží tento snapshot na stock/ETF legacy tvar. Na chybu proxy sa vracia aj staršia cache (`stale: true`); `refresh=1` ju obíde. Frontend zrkadlí 24h TTL cez `ETORO_POSITIONS_TTL_MS` iba pre čerstvé odpovede: `loadPositionsForAccount` ponechá stale snapshot zobrazený a označený v `etoroPositionsStale`, ale neobnoví jeho timestamp, takže ďalšie otvorenie grafu ho skúsi načítať znovu. Používa in-flight promise dedup a manuálny Portfólio refresh zosúladí aj chart/Analytika pozičnú cache.
- **Čakajúce objednávky (orders).** `clientPortfolio.orders` (limitky) + `ordersForOpen` (market orders čakajúce na exekúciu, mirror orders vynechané) sú SÚČASŤOU `/pnl/real` payloadu, ktorý appka už sťahuje — `get_portfolio` ich parsuje do `orders[]` (orderId, kind='limit'|'market', symbol/name/type z instruments, rate, amount, SL/TP, isTsl) a `summary.orders_count`, žiadne nové API volania. Frontend: zbaliteľná sekcia v Portfólio tabe pod tabuľkou pozícií (`portToggleOrders`, `s.ordersOpen`, default open), vzdialenosť k cieľovej cene z `wsLivePrices[instrumentId]` (order instrumenty sa subscribujú cez `rememberLiveInstruments(data.orders)`), fallback currentRate držanej pozície. Čakajúce sumy sú v summary už započítané v `invested`/`cash` (boli aj predtým). Read-only vrstva — žiadne rušenie/zadávanie orderov z UI.
- **Browser tab title = `TD · {záložka}`** — nastavuje `switchMainTab` (mapa TAB_TITLES), Analytika pridáva ticker cez `rememberPredictiveTicker`. Statický `<title>` v HTML je `TD · Grafy` (default tab).
- **WebSocket** (`wss://ws.etoro.com/ws`) drives live prices for chart last candle, rates tab, portfolio P/L, and predictive daily/weekly last candle. REST refresh runs every 15s as fallback only.
- **Chart panel eToro position badge (`N× $pnl`) is on a 60s TTL, not truly live.** `etoroPositionsAll` (JS, chart panels + Predictive tab) used to fetch `/api/etoro/portfolio` per account only once ever (`if (!etoroPositionsAll[acct].length)`), so the badge froze at whatever P/L existed on first load while price/% kept updating via WebSocket — confusing since the two looked equally "live". Fixed with `etoroPositionsFetchedAt` + `positionsStale()` (`ETORO_POSITIONS_TTL_MS = 60000`): re-fetched on the next chart load/refresh once stale, not on every render.
- **Background prefetch** (`/api/prefetch`) warms OHLCV cache for watchlist + portfolio symbols across all 4 timeframes (`OneDay`, `OneWeek`, `OneHour`, `FourHours`) at startup.
- **Top movers ("dynamický preset").** `GET /api/movers?account=&n=6&direction=down|up&min_change=` returns the top-N stock/ETF by daily % change across watchlist (whole) + portfolio (stock/ETF only via `type`, so crypto is excluded), Top pohyby no longer applies `attention_daily_pct`; that threshold belongs only to Portfolio Pozornosť. Portfolio symbols prefer eToro `currentRate` versus previous close from `_get_market_prev_close()` — eToro official close first, exchange close as fallback (`price_source=etoro_live`); watchlist-only/cold fallback uses `_daily_change_from_cache()` from OHLCV cache (`price_source=ohlcv_cache`). Frontend `loadMovers()` (header button `📉 Top pohyby` + `Rast` checkbox for `up`) requests `n = cols × 2` (STĹPCE select → 2 rows: 3 cols→6, 4 cols→8), clears panels and opens that many chart panels. The chart header receives the returned mover % so it shows the same reason the ticker was selected, instead of recomputing from the last two chart candles; 1d mover panels also patch the last candle close/high/low to the returned live price when available (`r.moverLastPrice`, applied by `applyMoverLiveClose()`). Caveat: values may still differ from eToro UI because eToro has spread/internal daily rules.
  **Pitfall (fixed 2026-07-09):** `r.moverLastPrice`/`moverChangePct`/`moverPriceSource` live on the panel's `registry[id]` entry and previously were never cleared when that SAME panel got retargeted to a different ticker (watchlist click reusing the active panel, or typing a new symbol) — `loadChart()` kept patching the new ticker's last candle with the stale mover price from whatever ticker the panel originally showed, producing a wild single-candle spike far outside the real price range. Fix: the `chartKey` mismatch branch in `loadChart()` (same block that resets `viewRange`/`_rawChartData` on ticker/interval change) now also nulls the three mover fields.
- **Chart UX helpers:** chart panels get a `portfolio-held` border when their ticker exists in `/api/portfolio/holdings` (any account), colored by aggregate P/L — green (`.profit`, `pnl >= 0`) or red (`.loss`, `pnl < 0`) via `_holdings[sym].pnl`, same sign convention as the portfolio table (not a rate comparison). Title tooltip shows the aggregate `pnl_pct`. Header button `📋 Tickery` reads tickers from clipboard/prompt, clears current chart panels and opens up to 20 symbols as `1d` charts; intended input is one ticker per line. Frontend-only, no backend state change.
- **Maximalizácia panelu v Grafoch (HOTOVO 2026-08-18).** `⛶` tlačidlo v `.p-controls` (len `inGrid` panely — dock/verdikt panel ho nemá) → `toggleMaximizePanel(id)` v `charts.js`: pridá `.maximized` na panel a `.has-maximized` na `#grid`, CSS skryje ostatné panely (`display:none`) a maximalizovaný dostane `position:absolute;inset:0` voči `#grid`. Panely aj ich LWC inštancie ostávajú v DOM/pamäti nedotknuté — existujúci `ResizeObserver` na `.panel`/`.p-chart` (viď `ro` v `createPanel`) sám dorovná rozmery grafu, netreba volať `applyOptions` ručne. Escape (listener v `main.js`) aj opätovný klik na ⛶ (teraz `⤡`) vrátia pôvodný layout. `removePanel()` čistí `maximizedPanelId`, ak sa zmaže práve maximalizovaný panel.
  **Pasca objavená naživo (nie čítaním kódu):** `#grid` má CSS `flex:1`, ale jeho skutočný rodič `#main-charts` je `display:block` (samotné `flex:1` na `#main-charts` funguje, lebo flex-item sizing sa riadi rodičom `#main`, nie vlastným `display` elementu) — takže `#grid` NIKDY nebolo skutočným flex-itemom svojho priameho rodiča a jeho výška bežne pochádza výhradne z obsahu (CSS grid auto-sizing cez viditeľné panely). Keď maximalizácia skryje všetky ostatné panely a ten maximalizovaný vytiahne z normal flow (`position:absolute`), `#grid` stratí VŠETOK in-flow obsah a skolabuje na holý padding (24px, overené priamo v prehliadači) — `inset:0` na maximalizovanom paneli tak nemá čo vyplniť. Fix: `#grid.has-maximized{height:100%}` (spoľahlivé, lebo `#main-charts` má definitívnu výšku cez vlastný flex:1 od `#main`).
- **Chart dock (bočný graf z Portfólia).** `#chart-dock` je tretí flex stĺpec v `#body` (sourozenec `#sidebar`/`#main`, mimo tab-switchovaného obsahu), zatvorený pri načítaní stránky (žiadna perzistencia otvoreného stavu, len šírky cez `td_dock_width`). Viditeľný je iba pri aktívnom tabe Portfólio: `syncChartDockVisibilityForTab()` mimo Portfólia pridá `.tab-hidden` a ponechá panel/dáta v pamäti, pri návrate do Portfólia ho znovu ukáže. Klik na `.port-sym-cell` v Portfóliu volá `openChartDock(sym)` (`charts.js`), ktorý recykluje jeden `createPanel({..., container:'dock-grid'})` panel — identický so štandardným Grafy panelom (rovnaký `createPanel()` factory, teda aj indikátory/wizard/news/WL tlačidlo fungujú). Vnútorné `.p-btn-rm` je v `#dock-grid` skryté, zatvára sa len hlavičkovým `.dock-close`. `dockPanelId` global sleduje tento jediný panel a je explicitne vylúčený zo VŠETKÝCH bulk operácií Grafy tabu, ktoré robia `document.querySelectorAll('.panel')` sweep: `getCurrentConfig()`/`saveLayout()` (dock sa nikdy neukladá do layoutu/presetu), `clearAllPanels()`, `clearChartPanelsForImport()`, `loadMovers()`, `loadPreset()`, `onSbTickerClick()`, `portRowClick()` (posledné dve by inak mohli uniesť dock panel keď je `#grid` prázdny). Zámerne NEVYLÚČENÝ z `loadAll()` (dock sa obnovuje spolu s ostatnými grafmi) a z `applyAllChartPortfolioFlags()`/tag update (dock dostáva rovnaké portfolio-held orámovanie). Zatváracie ✕ volá `closeChartDock()` → `removePanel()` + reset `dockPanelId = null`. Resize cez `#dock-resizer` mirroruje `#sb-resizer` vzor (`main.js`), šírka v CSS custom property `--dock-width`.

## IPP custom indicator (2026-10-10)

- Graph panels expose `ipp` via button/context menu/persisted panel views. Daily
  only; unsupported intervals show an explicit label. IPP does not enter Wizard,
  predictive scores, scanner strategies or trade decisions.
- `calc_ipp`: ATR/previous volume median 20, event threshold 0.7 ATR, horizon 3,
  rolling 20 matured origin sessions, minimum 5 events, minimum 43 completed bars.
  Weight = min(abs(impact),3) * sqrt(min(relative_volume,4)); survival is the mean
  clipped retained displacement over the next three closes. Shift contributions
  by horizon BEFORE aggregation; prefix invariance is covered by regression tests.
- `/api/ohlcv?indicators=ipp`: calculated on full ordinary daily history before
  HA/display trimming. Exclude today UTC conservatively; current rows have null
  IPP and `unconfirmed_bar`, UI labels the last confirmed date. Missing positive
  finite volume over the complete input window yields `volume_missing`.
- IPP lazy chart participates in scale synchronization, themes, resizing, disposal
  and layout/bulk-view persistence. Browser caches use shared `20261010-ipp` token.

## Grafy: predvolené zobrazenie nového panela (2026-10-10)

- `GET/POST /api/charts/defaults` → `DATA_ROOT/chart_defaults.json` (gitignored, atomický zápis): `{interval, indicators:{ha,ema,ichimoku,rsi,adx,macd,ipp,consensus}}`. Na serveri, aby platilo doma aj v práci; `td_chart_defaults` v localStorage je len synchrónne zrkadlo do dokončenia fetchu. POST odmietne neznámy interval, neznámy indikátor aj ne-boolean hodnotu (400, nič nezapíše); poškodený súbor padá na 1d bez indikátorov.
- **Platí VÝHRADNE pre panely v mriežke Grafov** (rozhodnutie používateľa): `openNewChartPanel`, vloženie zoznamu „Tickery“ a „Top pohyby“ idú cez `chartDefaultPanelCfg()`. Top pohyby si nechávajú `1d` (percento pohybu je denné), berú len indikátory. Bočný graf v Portfóliu (`dock-grid`), panel vo Verdikte (`verdict-grid`) a Analytika default NEPOUŽÍVAJÚ — test to stráži. Už otvorené panely, uložené rozloženia a presety sa nemenia.
- UI: tlačidlo `⚙ Predvolené` v skupine Zobrazenie lišty Grafov (vlastné okno, nie spoločné ⚙ s prahmi) a položka pravého tlačidla „Nastaviť toto zobrazenie ako predvolené“. „Všetky grafy na predvolené zobrazenie“ teraz aplikuje tieto hodnoty namiesto natvrdo 1D bez indikátorov. Zoznam kľúčov v JS (`PANEL_VIEW_KEYS`, `ALL_INTERVALS`) musí sedieť so serverom — nový indikátor v paneli = doplniť aj `CHART_DEFAULT_INDICATORS`, inak test spadne.

## Grafy: zoom a výška panelu (2026-10-23)

- **Zoom sa ukladá ukotvený vpravo: `{bars, right}`** (počet viditeľných sviečok + odstup pravého okraja od poslednej sviečky), nie ako logický `{from,to}`. Index sa posunie pri každom dotiahnutí staršej histórie (+300 sviečok), takže produkcia mala uložené napr. `300..600` a po reloade s 300 sviečkami graf skočil na celý rozsah. Staré `{from,to}` sa ešte čítajú (šírka okna sa zachová, prilepí sa ku koncu).
- **Zoom treba obnoviť AŽ PO `applyOverlays()`** — overlaye a sub-grafy pri prestavbe vrátia spoločnú časovú os na celý rozsah, takže skorší `restorePanelView` sa ticho zahodil pri každom reloade.
- **Ukladá sa `flexBasis` (výška, ktorú používateľ ťahal), nie `offsetHeight`** — graf v riadku vedľa panelu so sub-grafmi je natiahnutý na výšku riadku a výšky by po každom reloade rástli.
- Výška je v mriežke spoločná pre všetky panely (zámerne, riadky musia lícovať). Top pohyby a „Tickery" si pred nahradením panelov zoberú výšku aj zoom podľa pozície (`gridPanelGeometry`), zmena tickera v paneli zoom ponechá, zmena intervalu ho zruší.

## Consensus strip (Zhoda), 2026-10-10

- **Tri pasce nájdené až v prehliadači (2026-10-10), testy ich nevideli:** (1) `priceScale(id).applyOptions()` pred `addSeries` sa stratí — overlay stupnica vznikne až so sériou, takže štyri riadky splývali do jedného bloku; (2) pás musí mať sériu s HODNOTOU na každej sviečke (`consensusDomain`), inak začne pri prvom nahriatom stave a je posunutý doľava (pitfall -4), a pravá cenová stupnica musí ostať viditeľná, lebo jej pevná šírka zarovnáva políčka so sviečkami; (3) CSS `order` na deťoch `.panel` presunul `.p-resize-handle` medzi graf a pás a `min-height` prebil `.p-sub.hidden` — veľkosť sa preto viaže na `:not(.hidden)` a úchyt má `order:4`.

- Four states per candle: RSI(14) and classic stochastic %K(14), smoothed 3,
  are bullish at >= 50 and bearish below 50; MACD(12,26,9) histogram is
  bullish above zero, bearish below, neutral at zero; Ichimoku is bullish
  above the cloud, bearish below it, neutral inside. Unwarmed inputs stay empty.
- Render the reading aid as four LWC HistogramSeries on separate overlay price
  scales, one row each. It is a reading aid only and never enters scores,
  Verdict, scanner, DCA, BUILD, ML or AI export.
- It is a strip rather than a composite line because the measured average
  correlates 0.92 with RSI and hides disagreement; all four agree on only 47%
  of days.
- Global settings live in gitignored `DATA_ROOT/consensus_settings.json` via
  `GET/POST /api/charts/consensus-settings`; Grafy and Analytika use the same
  settings. RSI and Stochastic have separate bull/bear thresholds, with values
  between them neutral. Actual parameters travel with both chart payloads so
  popup rows and summaries never hard-code periods. The server caches raw OHLCV
  bars, not consensus states; the browser had Grafy OHLCV/batch and Analytika
  `/api/chart` caches, so successful saves bypass/clear those before reload.
- RSI and Stochastic each support `trend` and `dip`. Defaults are RSI `dip`
  (oversold 35 / overbought 70) and Stochastic `trend`; both threshold sets are
  retained when switching modes. In dip mode, oversold is favourable and
  overbought is unfavourable. The strip wording is now favourable/unfavourable
  because the user buys dips: green should mean favourable for entry, matching
  C2's RSI < 45 reading. In dip mode a 4/4 favourable reading is expected to be
  rare because oversold RSI and a positive MACD histogram seldom coincide; this
  is an expectation, not a measured frequency.

## File touch policy

- **`presets.json`, `scanner_notes.json`, log files** — never commit, live on `/data` disk only. `.renderignore` excludes them. (Pôvodný `trade_journal.json` z Trade Journal funkcie už appka nepoužíva — feature bola odstránená; existujúci súbor na disku ostáva, no žiadny kód ho už nečíta ani neprepisuje.)
- **eToro instrument metadata** — `load_instruments()` používa double-checked lock (single-flight), kompaktnú RAM mapu a 24h gzip disk cache `cache/instruments.gz`; pri výpadku proxy prijme stale disk cache. Neupravovať späť na paralelné fetchovanie — raw odpoveď má približne 11 MB.
- **`cache/` directory in repo** — excluded from deploy via `.renderignore`. Local cache is fine to keep but ignore in commits.

## Performance & correctness audit (2026-07-10)

Komplexný audit (3 paralelné agenty: backend výkon/pamäť, frontend perf/dead code, korektnosť/hygiena) našiel a opravil:

- **`_positions_cache` kolízia (kritické, vyriešené definitívne).** `/api/etoro/portfolio` je jediný writer/cache zdroj. Legacy `/api/etoro/positions` je iba kompatibilný transform nad `get_portfolio()`, takže nemôže otráviť 24h cache iným dátovým tvarom ani spustiť duplicitný eToro round-trip.
- **`_get_portfolio_holdings` čítala navždy zamrznutý disk súbor.** Od zavedenia `processed_{account}` cache (de2fe81) už nič nezapisovalo starý `portfolio_{account}` raw-payload súbor, takže Scanner PORT badge, DCA kandidáti, Investor Inbox a Verdikt weight brake stáli na starých dátach donekonečna. Fix: číta `_positions_cache`/`processed_{account}` (rovnaký zdroj ako `get_portfolio`).
- **`_get_portfolio_symbols` čítala zlý JSON kľúč** (`cached.get("positions")` namiesto `cached["clientPortfolio"]["positions"]`) → vždy `[]` → startup prefetch ticho vynechával všetky portfolio symboly.
- **`POST /api/ohlcv/batch` blokoval event loop** (`async def` s synchrónnym `as_completed`/`.result()` vnútri) — počas multi-chart loadu (6-20s eToro timeouty) zamrzla CELÁ appka pre všetky ostatné requesty. Fix: `run_in_threadpool`.
- **`GET /api/chart` výkonnostná cesta.** Weekly/daily dáta idú cez `_yf_download_cached(..., prefer_massive=False, munge_dots=False)`. Bežný request používa uložené váhy a jeden `run_backtest_cached`; dvojitý default→optimalizovaný beh sa vykoná iba pri `reoptimize=1`. `_BACKTEST_CACHE` je viazaná na poslednú sviečku + váhy a má nízky strop 8 záznamov v low-memory profile. `detail=basic` navyše preskočí ML/HMM a segmentovú signal analytics; `detail=advanced` zachová plný výstup.
- **Yahoo auth a earnings bulk fetch nemali negative cache** — keďže Yahoo z Render IP prakticky nikdy neprejde (dokumentované vyššie), každý fail-soft caller opakoval 2 blokujúce HTTP volania nadarmo. Fix: `_yahoo_auth["failed_until"]` (10 min backoff), `_earnings_bulk_failed_at` (15 min backoff).
- **Massive API kľúč mohol uniknúť do error správy** (`raise_for_status()` vkladá celú URL vrátane `?apiKey=`) a odtiaľ do `company_profiles/{SYM}.json` na disku. Fix: `_scrub_token` maskuje aj `apiKey=`, nielen `token=`.
- **Sidebar plný re-render na každý WS tick** (~6.6 ms/tick pri 40 tickeroch, meraný) + `saveWatchlist()` (localStorage + server PUT) na každý tick + `chg` počítaný tick-na-tick namiesto voči dennému `previousClose`. Fix: `updateSidebarPriceCell(sym)` patchne len `.sb-price`/`.sb-chg` v existujúcom riadku; `item.previousClose` sa ukladá pri `fetchWatchlistPrice` a WS ticky rátajú % voči nemu; `saveWatchlist()` sa na ticky už nevolá.
- **ResizeObserver a chart subscribe leaky v Analytike.** `buildSubpanel()` (RSI/MACD/ADX/StochRSI prepínanie) a `renderDailyMain()` vytvárali nový `ResizeObserver` pri každom volaní bez `disconnect()` predošlého — `pc_subRO`/`pc_dailyMainRO` teraz držia referenciu a čistia sa pred recreate. `buildSubpanel()` navyše registroval `subscribeVisibleLogicalRangeChange`/`subscribeCrosshairMove` na PERZISTENTNOM `pc_realChartInst` bez unsubscribe — `pc_realRangeHandler`/`pc_realCrosshairHandler` teraz umožňujú `clearSubpanel()` odhlásiť starý handler pred ďalším prepnutím subpanelu. `drawCloudCanvas()` (Ichimoku cloud) mal identický problém na `r.mainChart` — `r.cloudCanvasRender` sa teraz odhlasuje pred re-subscribe.
- **Portfólio: 2+ čakajúce objednávky na ten istý ticker prepisovali navzájom svoje bunky.** `data-port-order-distance="${pid}-${sym}"` bez `orderId` — `querySelectorAll` vyberal všetky zhodné riadky a WS tick/`hydrateOrderRates` patch napísal do KAŽDÉHO z nich hodnotu POSLEDNEJ iterovanej objednávky. Fix: `orderId` súčasťou selektora.
- **`stale: true` z backendu sa ticho ignorovalo.** Pri výpadku eToro proxy `get_portfolio` vráti 200 so starými dátami a `stale: true`, ale `loadPortData` aj samostatná chart/Analytika cesta `loadPositionsForAccount` ich mohli potvrdiť ako čerstvé (reset `etoroPositionsFetchedAt`, ďalšie 24h okno). Fix: ani cesta nestampuje stale odpoveď; Portfólio ukáže "⚠ zastarané dáta" a chart/Analytika cache ju drží označenú v `etoroPositionsStale`, aby sa pri ďalšej príležitosti hneď retryla.
- **`predictive_signals_log.json` bol trackovaný v gite** napriek `.gitignore` pravidlu (pridané, ale súbor bol commitnutý predtým) — `git rm --cached`.

Neopravené/vedomé rozhodnutia z auditu (nižšia priorita, väčší zásah): `get_public_portfolio` má vlastnú (staršiu, mierne odlišnú) summary logiku a niekoľko potvrdených dead-code funkcií vo frontende ostáva nedosiahnuteľných — ponechané, kým sa nepotvrdí zámer.


## Prehľad · Dnes (autoritatívny pohľad), 2026-10-24

`GET /api/home/today?account=1&refresh=0`: few-minute, decisions-only view of held
Stock/ETF positions, account 1 only (400 otherwise). Cached processed portfolio,
shared DCA trigger, shared BUILD rows and Finviz-first cached earnings; no eToro
refresh or new scoring. Ten-minute RAM cache; refresh=1 recomposes cached sources.
Backend single membership precedence: confirmed earnings in earnings_warn_days →
DCA eligible → BUILD ready → DCA conditional / BUILD wait → hold.
Missing decision evidence stays explicit in waiting.
DCA actions precede BUILD in existing gap order. Shared AI-export cash computation
caps cumulative actions after pending buy orders; overflow stays visible as
„neskôr, chýba hotovosť“. Year-test candidates are an informational overlay,
all open lots older than 365 days, never a sell instruction.
All original Home cards remain unchanged inside localStorage-persisted Podrobnosti
(default closed); their Home fetches start on first expansion. Interpretation only:
no changes to C1–C4, DIP, DCA, BUILD, Verdikt or AI-export decisions.

## Udalosti na grafe (Finviz), 2026-10-24

`GET /api/chart-events/{symbol}` uses Finviz's unofficial undocumented chart endpoint; it works without Elite key. Store at `DATA_ROOT/chart_events/{SYM}.json`, atomically, keeping five years; merge by event identity and replace upcoming earnings once actuals arrive. Refresh at most every 24h, single-flight per ticker; a failed fetch serves stored data with `stale=true`. Daily held US Stock/ETF prefetch is sequential from cache only; non-US suffixes are skipped. E/R/D/S markers are optional, default off, and merge with existing LWC v5 markers through stable IDs and `_markerMeta` / `pc_markerMeta`; tooltips use `attachMarkerTooltip`. Events never affect scoring, DCA, BUILD, Verdikt or AI export. Keep Query defaults out of internal calls and scrub provider errors via `_scrub_token`.
Týždenná EMA200 v Dnes (2026-10-24): `_weekly_ema200_event` v EMA200 skene hodnotí
poslednú UZAVRETÚ týždennú sviečku (po piatku 21:00 UTC; rozpracovaný týždeň nie):
cross_up / cross_down voči predošlému týždňu, bounce_up (nad EMA200, low sa dotkol),
reject_down (pod EMA200, high sa dotkol). Riadok skenu nesie `weekly_event`; Dnes ho
číta z uloženého `portfolio` snapshotu len pre držané tituly účtu 1 ako informačnú
kartu mimo single-membership. Bez vplyvu na skóre a rozhodovacie pravidlá.
