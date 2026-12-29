# Shakedown Blueprint — Core Index (`00_CORE_INDEX.md`)

## KI-Arbeitsanweisung
1. **Lies immer zuerst diese Datei.**
2. **Öffne danach gezielt nur die Modul-Dateien, die für deine aktuelle Aufgabe relevant sind.**
3. **Brich niemals eine der unten vollständig aufgeführten Heiligen Invarianten.**
4. **Respektiere alle Status-Tags** (`[IMPLEMENTIERT]`, `[TEILWEISE / WORKAROUND]`, `[GEPLANT / OFFEN]`, `[UNKLAR – BITTE PRÜFEN]`) und führe ohne explizite Nutzer-Freigabe niemals `git commit`, `git push`, Merges auf `main` oder Release-Tags aus.
5. **Nach Änderungen an Modul-Dateien** den Auto-Index mit `python scripts/rebuild_blueprint_index.py` neu generieren.

## Executive Overview & Tech-Stack
- **Produkt:** Shakedown (`com.shakedown.app`), App-Version `1.6.2` (Monorepo `3.3.1`, Blueprint `1.6.11` vom `2026-12-29`), native Windows-Desktop-Companion-App für League of Legends (ohne Overwolf-Bloat, ohne externen Riot API Key).
- **Modi:** Summoner's Rift (`400/420/440/700`, Custom `3100–3140` inkl. All Random Hybrid `3120`, `PRACTICETOOL`), Classic ARAM (`450/720`, Custom `3200–3230`), Arena 3v3 (`1700/1710/1750`, 6×3 Spieler).
- **Workflow:** Offline-Scraper (`apps/dataset`, GitHub Cron `"37 */2 * * *"` → Orphan-Branch `datasets`) → Live-LCU-Champ-Select (`Draft`) → Loading (`Analysis` in SR, `Builds` in Arena/ARAM Manual) → In-Game (`Builds` via `127.0.0.1:2999/liveclientdata/allgamedata`) → Post-Game (`History` / `eog-stats-block`).
- **Stack:** `bun@1.3.6` + `turbo@^2.8.1` + `typescript@^5.9.3` | Frontend: `solid-js@^1.9.11`, `vite@^7.3.1`, `tailwindcss@^4.1.18`, `@kobalte/core`, `@tanstack/solid-{query,table,virtual}`, `chart.js@^4.5.1` | Desktop: Tauri v2 (`tauri 2.12.7`, CLI `^2.13.1`, Rust 2021, `reqwest 0.13.1`, `plugin-updater 2.14.1`, `plugin-process 2.4.0`, `plugin-window-state 2.5.0`, `plugin-opener 2.5.3`) | Validation: `tools/validation/` (`bun:sqlite`, 0 npm-Deps).
- **Hinweis:** `FALLBACK_APP_VERSION` in `UpdaterContext.tsx` ist noch stale `"1.5.1"` (`BUG-033`).

## 1.2 Sacred Invariants (Do-Not-Break Rules)

> **INVARIANT WARNING:** Every rule below is **non-negotiable**. Refactors and features must never violate them.

1. **Frozen SR Core Math & Mode Isolation:** Empirically calibrated SR-5v5 draft scoring, calibration, and risk math in `packages/core` (Stage-11 weights, priors, `scoring.ts`, `calibration.ts`, `analysis.ts`, `risk-level.ts`, `analysis-view.ts`) is **FROZEN / READ-ONLY** — never alter formulas, weights, or thresholds without explicit user authorization for recalibration or a proven math bugfix. Non-SR modes (Arena, ARAM) stay isolated in `apps/frontend` & `apps/dataset` and never leak into SR scoring. Non-math utility/history/schema edits in `packages/core` require explicit scope + passing core tests.
2. **Never Trust `ORDER`/`CHAOS` or $> 3$ Players for Arena Trio:** Live Client Arena team flags can include enemies. Resolve trio **exclusively** via verified LCU `subteamId`, deterministic `cellId` blocks ($\lfloor \text{cellId}/3 \rfloor$ for 18 players), or verified Rust Riot IDs — hard-capped at `3` players, strict fail-safe to local player alone on ambiguity.
3. **No Synthetic 3-Item Combo WRs & No OP.GG Scraper:** Lolalytics Arena provides only `builtItemSet3` (`[Boots, Item 1, Item 2]`). Never synthesize fake 3-item combo WRs from `item4`; never add a second third-party scraper (OP.GG, U.GG, MetaSRC).
4. **No Bayesian Shrinkage on Displayed SR Winrates:** Shrinkage applies to Arena metrics (Augments, Prismatics, Core Builds, Boots, Situational, pair synergies), **never** to alter displayed raw SR WRs. *(Stage-11 internal engine keeps EB priors `basePriorGames = 180`, `PAIR_RELIABILITY_K_LANE = 500`, `PAIR_RELIABILITY_K_CROSS = 1400` for 5v5 logits only; `apps/dataset/src/item-builds.ts` uses Bayesian score $m = 60$ strictly to rank `HIGHEST_WR` candidates while storing/displaying raw WR.)*
5. **Natural Pickrate Sort for Core Build Paths (All 3 Modes + PNGs):** SR, ARAM, and Arena sort Core Builds strictly by pickrate descending. Never pin `Best WR` to row 2; badge the best qualified build at its natural PR position (or `Popular · Best WR` on row 1).
6. **True LCU Draft Order (`cellId` asc):** Local player sits at actual slot (`0`, `1`, or `2`), never forced to index `0`. Synergy, hover, lock-in, and Bravery use `localSlotIndex` / `activeSlotIndex`.
7. **Max 1 Border Level ("No Box in a Box"):** Boots, Augments, Prismatics, and Core Builds use one outer Obsidian card w/ flat rows (`divide-y` + hover). Situational Items have **no** outer card border (direct mini-card grid on background).
8. **Bravery Isolation:** Bravery picks (`-3` or locked unknown/negative ID) carry `isBravery: true` and `championKey: undefined`; neutral in synergy (no `NaN`); kept in Rust trio via `puuid`/`summonerId` until gameflow reveals the champion.
9. **Idle-Poll Guard for Manual Drafts:** Repeated LCU polls outside active Champ Select (`None`, `Lobby`, `Matchmaking`, `ReadyCheck`), offline `catch` polls, and `stopLolClientIntegration()` must **never** clear manual Arena/ARAM picks. Clear only on real transition out of Champ Select / Match.
10. **Exact Smart-Situational Rule:** Hide a situational item app-wide (SR, ARAM, Arena) before the display slice **only if** `isInCoreBuilds(id) && isBuiltInLiveGame(id)`. Pure built situational items stay visible below; Core items stay visible above.
11. **Zero Regression on SR & ARAM:** Arena uses separate `arenaBans` (leaves SR 5-slot `bans` untouched); SR & ARAM display 6 Situational items (Arena: 9); ARAM preserves client bench-bar order.
12. **Zero-Sum Symmetry & `interactionDamping = 0.8` (SR 5v5):** Keep `blueSideOffsetLogit = 0.00` (empirical Blue WR = $49{,}70\,\%$ over $N = 51.076$). Never remove `interactionDamping = 0.8` while `MATCHUP_COMPONENT_WEIGHT = 1.33` and `SYNERGY_COMPONENT_WEIGHT = 1.13` are active (otherwise +24% overshoot; see Ch. 4.8, `BUG-016`).
13. **Zero-Leakage, Holdout Seal & Secret Hygiene (`tools/validation/`):**
    - Every match satisfies `gameStartTimestamp >= manifest.snapshotTimestampMs` (0 pre-snapshot) and `extractMajorMinor(gameVersion) === manifest.patchMajorMinor`.
    - `1-Hop Active Seeding` never recurses (`depth=2`) and never hops from `EMERALD IV` (Platinum-drift guard = `0`).
    - Holdout (`20%`, $N = 10.215$) is sealed behind `HoldoutGuardError`; even with explicit `--unlock-holdout` in `bonus-analysis`, **all** fits (`pureOptConfig`, `fullOptConfig`, Train-$\gamma_t$, Train-EB-scaling index $k=50$, Train-z standardization, L2 comp weights) run 100% on Train ($N = 30.646$).
    - `RIOT_API_KEY` never logged/stored/committed (`tools/validation/.gitignore` excludes `.env`, `data/`, `reports/`, `*.sqlite*`; errors pass through `redactSecrets`).
14. **No External Riot API Key in Desktop App:** All live data (items, `activePlayer.fullRunes`, `allPlayers[].summonerSpells`) comes solely from local LCU and Live Client Data API (`https://127.0.0.1:2999/liveclientdata/allgamedata`) with defensive `#[serde(default)]` / `Option<...>` deserialization in Rust.
15. **Strict Live-Polling Decoupling in `Builds`:** Live polls (`itemIds`, `kills`, `gameTime`, `creepScore`) must **never** reset manually chosen `selectedRunePage`, `selectedSummoner`, or `selectedSkillMaxIndex`. Since `v1.5.2`, state lives in `DraftContext.buildSelection` (`buildSelection.ts`) with manual locks (`manualRuneSelected`, `manualSummonerSelected`), `updateView` guard (`LolClientContext.tsx`), and `MAX_TRANSIENT_LIVE_FAILURES = 2` (`live_client.rs`); reset to `0` only on real change of primitive key `${mode}:${championKey ?? "none"}:${role ?? "none"}` or explicit draft reset. `equals` memos (`modeDetails`, `liveModeState`, `lcuModeMeta`, `allyPicks`, `activeAllyPick`, `displayedTarget`, `resolvedBuild`, `activePlayerRunes` via `areLiveRunesEqual`, `activePlayerSummonerSpellIds` & `activeInventoryIds` via `areNumberArraysEqual`) must propagate real changes immediately without tab switching (never block delayed hydration).
16. **Pure Empirical SR 3-Legendary Builds (`ep=build-itemset`) & Mejai's Exclusion (`3041`):** Never censor SR Core Builds via artificial AP/Tank/Defense synthesis heuristics. Once `ep=build-itemset` (`itemSet3..5`) hits `>= minPathGames`, use it as sole source in exact buy order; exclude Mejai's (`3041`) from all Core paths; enforce only the 6 real Riot shop `MUTUAL_EXCLUSION_GROUPS` (`lifeline`, `armor_pen`, `blight`, `tear`, `hydra`, `immolate`).
17. **Unified Low-Sample Threshold `LOW_SAMPLE_PATCH_GAMES_THRESHOLD = 1000`:** Single source of truth in `packages/core/src/builds/itemBuilds.ts`; consumed by `apps/dataset/src/item-builds.ts` (`STABILIZE_MIN_PATCH_GAMES`), `resolveRoleBuild`, `stabilize.ts`, `aramBench.ts`, `AramDraftView.tsx`, `SrAllRandomView.tsx`, `BuildsView.tsx`, `FAQDialog.tsx`. No magic `600` literals.
18. **Signed Auto-Updates, Minisign Hygiene & Tauri-v2 Alignment:** Never read, log, commit, or expose private Minisign key (`shakedown.key`) in Vite bundles (`envPrefix` excludes `TAURI_`); `TAURI_SIGNING_PRIVATE_KEY*` lives only in GH Actions Secrets. Keep `@tauri-apps/cli` & Rust crates (`tauri`, `tauri-build`, `tauri-utils`) aligned on v2 (`>= 2.10.0`) to prevent `__TAURI_BUNDLE_TYPE` errors, `STATIC_VCRUNTIME` deprecations, and empty-password signer bug (PR `#15022`).
19. **No `mega` Endpoints for Classic ARAM (`queue=450`):** `a1.lolalytics.com/mega/?ep=build-team` and `ep=build-itemset` silently ignore `queue=450` (even w/ `lane=all`) and return Ranked SR data. Fetch ARAM solely via 1 request/champ against `https://lolalytics.com/lol/<slug>/aram/build/?tier=emerald_plus&region=all&patch=<patch>` (`patch=30` for 30D) `<script type="qwik/json">` (`requireEnemy: false`); never apply `removeRankBias(...)` to `aram-dataset.json`.
20. **Strict Mode Allowlist, Exact Client Order, Post-Game Isolation & EOG-only ARAM History:**
    - Unknown positive `queueId`s and rotating `gameMode` strings must never fall back via maps (`11`/`12`) into SR/ARAM (`2400` Mayhem/`KIWI`, `480` Swiftplay, `490` Quickplay, `830..=899`, `900`/`1900`, `1400`, `2300`, TFT stay `unsupported`).
    - Preserve exact LCU client order (left → right, no bench re-sorting) in `myTeam` and `benchChampions` across Rust (`normalize_champ_select_session`) and frontend.
    - Block SR role assignment (`setSlotRole`, `DraftAnalysisContext`, `loadingRoleSync.ts`, `matchPhase.ts`) when `effectiveMode() !== "sr"` or `draftOriginMode === "aram"`; enforce 3-layer reset on game end/dodge/mode switch (`shouldClearDraftOnGameflowTransition` + `draftOriginMode` + hard guards).
    - In `aram` & `unsupported`, never poll LCU match history (`shouldReconcileHistory`, `getMatchHistory()`, `getMatchDetails()`); resolve ARAM W/L locally via `getEogStatsBlock()` only. Block `saveAutoDraft` in `unsupported`.
21. **ARAM Skill-Order Isolation & Fail-Soft Dataset Start:** Never mix ARAM skill orders into `staticGameData.skillOrders` (would leak into SR via `Object.values(orders).find(Boolean)`); `ChampionBuildsView` uses `disableStaticSkillFallback` in ARAM. `v5/aram-*.json` errors/`404`s must never block SR `isLoaded()` / `isError()`.

## Modul-Routing-Tabelle

| Datei | Größe (KB) | Enthaltene Themen & Schlüsselbegriffe | Wann lesen? |
|---|---|---|---|
| `01_META_OVERVIEW_INVARIANTS.md` | 43.04 KB | Präambel, KI-Briefing, Metadaten, Changelog (`v1.0.0`–`v1.6.11`), Workflow, 21 Sacred Invariants + §1.3 Domain/Policy | Historischer Kontext, Versionsstand, Release-/Branch-Herkunft |
| `02_ARCHITECTURE_BUILD.md` | 61.35 KB | Tech-Stack, Dateibaum, Datenflüsse, Setup/Build/Tests, `.env`, Queue-1750-Diagnose, Release-/Dataset-/Updater-Pipeline | Neue Dateien, IPC/LCU/Tauri, Build, CI, Signing, Env |
| `03a_MATHEMATIK_SR_DRAFT.md` | 46.44 KB | Glossar, SR-Stage-11 (`N=51.076`), `tools/validation/`, Match-Phasen/Runen-Matching/Rollen-Anteile, `buildSelection`, Draft-History-Archiv, Scaling Curve (`scalingCurve.ts`) | SR-5v5-Scoring, Kalibrierung, Rollen-Inferenz, History, Scaling |
| `03b_MATHEMATIK_BUILDS_MODES.md` | 50.51 KB | Bayesian Shrinkage, Arena Boot-/Anvil-Strip & Trio-Synergie, 30D-Blend, Queue-1750, Hover/Lock/Bravery, Smart-Situational, `ep=build-itemset`, Skill-Anomalien, ARAM Benchmaxxing | Arena, Builds, Item-/Runen-/Skill-Extraktion, ARAM |
| `04_FEATURES.md` | 22.75 KB | Vollständiger Feature-Katalog (Ist-Zustand `#1–#49`), Status-Tags, Dateien & Edge Cases | Feature-Checks, Scope-Klärung, Duplikate vermeiden |
| `05_ADRS_DESIGN.md` | 53.59 KB | `ADR-001`–`ADR-072`: Entscheidungen, Begründungen & verworfene Alternativen | Vor Architektur-, Datenquellen-, UI-/Scoring-Entscheidungen |
| `06_BUG_GRAVEYARD.md` | 41.92 KB | `BUG-001`–`BUG-077`: Symptom, Root Cause, Fix & Regressionsschutz | Debugging (LCU, Live-Client, Reaktivität, Datasets, Tauri) |
| `07_UI_TEST_ROADMAP_SCHEMAS.md` | 55.67 KB | Obsidian-Tokens, Layouts, UI-Zustandsmatrix, Tests, Grenzen, Roadmap & JSON-/SQLite-Schemata (`11.1–11.9`) | UI/CSS/Canvas, Tests, Limits, offene Tasks, Payloads |

<!-- AUTO-INDEX:START -->
## Auto-generierter Detail-Index (8 Module, 375.27 KB gesamt)
*(Automatisch via `python scripts/rebuild_blueprint_index.py` — nicht manuell editieren.)*

### Modulgrößen & Abschnitte (`##` + eigenständige `#`, 46)
**`01_META_OVERVIEW_INVARIANTS.md`** (43.04 KB):
- L13 `##` 0.1 Project Metadata
- L28 `##` 0.2 Changelog Table
- L68 `##` 1.1 Purpose, Core Problems & End-to-End Workflow
- L86 `##` 1.2 Sacred Invariants (Do-Not-Break Rules)
- L120 `##` 1.3 Domain, Policy & External API Constraints
**`02_ARCHITECTURE_BUILD.md`** (61.35 KB):
- L3 `##` 2.1 Full Tech Stack
- L61 `##` 2.2 Project Structure (Directories & Key Files)
- L245 `##` 2.3 System Architecture & Data Flows
- L335 `##` 3.1 Prerequisites (Clean Machine)
- L347 `##` 3.2 Local Setup, Dev & Tests
- L413 `##` 3.3 Environment Variables (`.env` Schema)
- L429 `##` 3.4 Live LCU Diagnostic Script (Queue-1750 Debugging)
- L452 `##` 3.5 Two-Stage Release, Dataset & Auto-Updater Process
- L496 `##` 3.6 Manifest, IPC, Caching & Tooltip Architecture Contracts
**`03a_MATHEMATIK_SR_DRAFT.md`** (46.44 KB):
- L3 `##` 4.1 Variablen- und Einheiten-Glossar
- L22 `##` 4.8 Kalibrierte 5v5 SR Draft-Engine & Game-Length-Kurve (Stage 11, Validiert auf $N = 51.076$)
- L132 `##` 4.9 Validierungs-Methodik, 1-Hop Active Seeding & Bonus-Analysen A–D (`tools/validation/`)
- L221 `##` 4.11 Lokale Match-Phasen-Erkennung, Live-Spell-Mapping, Runen-Matching & Unabhängige Rollen-Anteile
- L265 `##` 4.13 Persistente `buildSelection`-Zustandsmaschine & Draft-History-Archiv-Mathematik (`v1.5.2` / `v1.5.4`)
- L298 `##` 4.14 Einheitliche Scaling Curve (`scalingCurve.ts`) & 50%-Breakpoint-Interpolation (`v1.6.0`+)
**`03b_MATHEMATIK_BUILDS_MODES.md`** (50.51 KB):
- L1 `##` 4.2 Bayesian Shrinkage für Arena-Metriken
- L38 `##` 4.3 Arena Core-Build-Aggregation (Boot- & Anvil-Stripping)
- L81 `##` 4.4 Arena Trio-Synergie & `Best Pick` (`computeArenaTrioSynergyScore`)
- L125 `##` 4.5 Automatischer 30-Tage-Build-Blend (`resolveArenaBuild` & `blendArenaBuildSnapshots`)
- L147 `##` 4.6 Deterministische Queue-1750-Trio-Auflösung (`selectArenaLocalSubteam`)
- L164 `##` 4.7 Hover-/Lock-/Bravery-Prioritätsautomat & Smart-Situational-Filter
- L184 `##` 4.10 Empirische SR/ARAM Item-Builds, Runen, Summoners & Skill-Anomalien (Stages 4A–12)
- L251 `##` 4.12 Classic ARAM Pipeline, Benchmaxxing-Mathematik, SR All Random Hybrid & Custom-Game-Allowlist (`v1.5.0`)
**`04_FEATURES.md`** (22.75 KB):
- L1 `#` 5. Feature-Katalog (Ist-Zustand)
**`05_ADRS_DESIGN.md`** (53.59 KB):
- L1 `#` 6. Design Choices & Architectural Decision Records (ADRs)
**`06_BUG_GRAVEYARD.md`** (41.92 KB):
- L1 `#` 7. Bugfix-Chronik & Gotchas („Bug Graveyard“)
**`07_UI_TEST_ROADMAP_SCHEMAS.md`** (55.67 KB):
- L3 `##` 8.1 Design-Tokens & Obsidian-Dark-System
- L23 `##` 8.2 Layout-Spezifikationen
- L69 `##` 8.3 Vollständige UI-Zustandsmatrix
- L87 `##` 9.1 Verifizierte Test-Suite (Stand `v1.6.2` + `stage-11` auf `main` + `tools/validation/` in `stash@{0}`)
- L127 `##` 9.2 Bekannte Grenzen & Limitierungen
- L157 `#` 10. Roadmap & Next Steps
- L193 `##` 11.1 Lolalytics Arena Qwik-JSON (Live-Scan `jayce` & `smolder`)
- L202 `##` 11.2 LCU `/lol-champ-select/v1/session` in Queue `1750` (Realer Live-Befund)
- L210 `##` 11.3 Validation-Toolkit SQLite-Schema (`tools/validation/src/db.ts`, WAL-Mode)
- L217 `##` 11.4 `patch-16-24` Snapshot-Manifest (`tools/validation/data/patch-16-24/snapshot/manifest.json`)
- L235 `##` 11.5 `item-builds.json` & `static-game-data.json` Schema-Referenz (`packages/core/src/builds/types.ts`)
- L293 `##` 11.6 ARAM-Dataset-, `modeMeta`-, `benchChampions`- & `LiveGameSnapshot`-Verträge (`v1.5.0`+)
- L363 `##` 11.7 `StoredDraftHistoryV2`, `DraftHistoryEntry` & `ArchivedHistoryStats` (`DraftHistoryContext.tsx`, `history.ts`, `v1.5.4`)
- L411 `##` 11.8 CDragon Augment-Quellen-Audit (Live-Stand `v1.6.2`, `2026-12-28`)
- L425 `##` 11.9 Arena Output Schemas & `ArenaTrioMeta` IPC Contract (`apps/frontend/src/types/Arena.ts`, `apps/dataset/src/arena.ts`)

### ADR-IDs (72)
**`05_ADRS_DESIGN.md`:**
- `ADR-001`:L3 · `ADR-002`:L9 · `ADR-003`:L15 · `ADR-004`:L22 · `ADR-005`:L27 · `ADR-006`:L32 · `ADR-007`:L37 · `ADR-008`:L42
- `ADR-009`:L45 · `ADR-010`:L49 · `ADR-011`:L52 · `ADR-012`:L55 · `ADR-013`:L58 · `ADR-014`:L63 · `ADR-015`:L68 · `ADR-016`:L72
- `ADR-017`:L76 · `ADR-018`:L81 · `ADR-019`:L86 · `ADR-020`:L91 · `ADR-021`:L96 · `ADR-022`:L101 · `ADR-023`:L105 · `ADR-024`:L109
- `ADR-025`:L113 · `ADR-026`:L117 · `ADR-027`:L121 · `ADR-028`:L125 · `ADR-029`:L129 · `ADR-030`:L138 · `ADR-031`:L146 · `ADR-032`:L150
- `ADR-033`:L154 · `ADR-034`:L158 · `ADR-035`:L162 · `ADR-036`:L166 · `ADR-037`:L170 · `ADR-038`:L174 · `ADR-039`:L178 · `ADR-040`:L182
- `ADR-041`:L186 · `ADR-042`:L190 · `ADR-043`:L194 · `ADR-044`:L198 · `ADR-045`:L202 · `ADR-046`:L206 · `ADR-047`:L210 · `ADR-048`:L214
- `ADR-049`:L218 · `ADR-050`:L222 · `ADR-051`:L226 · `ADR-052`:L231 · `ADR-053`:L236 · `ADR-054`:L241 · `ADR-055`:L246 · `ADR-056`:L251
- `ADR-057`:L256 · `ADR-058`:L264 · `ADR-059`:L269 · `ADR-060`:L274 · `ADR-061`:L281 · `ADR-062`:L286 · `ADR-063`:L293 · `ADR-064`:L300
- `ADR-065`:L305 · `ADR-066`:L311 · `ADR-067`:L316 · `ADR-068`:L321 · `ADR-069`:L328 · `ADR-070`:L335 · `ADR-071`:L344 · `ADR-072`:L351

### BUG-IDs (77)
**`06_BUG_GRAVEYARD.md`:**
- `BUG-001`:L5 · `BUG-002`:L6 · `BUG-003`:L7 · `BUG-004`:L8 · `BUG-005`:L9 · `BUG-006`:L10 · `BUG-007`:L11 · `BUG-008`:L12
- `BUG-009`:L13 · `BUG-010`:L14 · `BUG-011`:L15 · `BUG-012`:L16 · `BUG-013`:L17 · `BUG-014`:L18 · `BUG-015`:L19 · `BUG-016`:L20
- `BUG-017`:L21 · `BUG-018`:L22 · `BUG-019`:L23 · `BUG-020`:L24 · `BUG-021`:L25 · `BUG-022`:L26 · `BUG-023`:L27 · `BUG-024`:L28
- `BUG-025`:L29 · `BUG-026`:L30 · `BUG-027`:L31 · `BUG-028`:L32 · `BUG-029`:L33 · `BUG-030`:L34 · `BUG-031`:L35 · `BUG-032`:L36
- `BUG-033`:L37 · `BUG-034`:L38 · `BUG-035`:L39 · `BUG-036`:L40 · `BUG-037`:L41 · `BUG-038`:L42 · `BUG-039`:L43 · `BUG-040`:L44
- `BUG-041`:L45 · `BUG-042`:L46 · `BUG-043`:L47 · `BUG-044`:L48 · `BUG-045`:L49 · `BUG-046`:L50 · `BUG-047`:L51 · `BUG-048`:L52
- `BUG-049`:L53 · `BUG-050`:L54 · `BUG-051`:L55 · `BUG-052`:L56 · `BUG-053`:L57 · `BUG-054`:L58 · `BUG-055`:L59 · `BUG-056`:L60
- `BUG-057`:L61 · `BUG-058`:L62 · `BUG-059`:L63 · `BUG-060`:L64 · `BUG-061`:L65 · `BUG-062`:L66 · `BUG-063`:L67 · `BUG-064`:L68
- `BUG-065`:L69 · `BUG-066`:L70 · `BUG-067`:L71 · `BUG-068`:L72 · `BUG-069`:L73 · `BUG-070`:L74 · `BUG-071`:L75 · `BUG-072`:L76
- `BUG-073`:L77 · `BUG-074`:L78 · `BUG-075`:L79 · `BUG-076`:L80 · `BUG-077`:L81
<!-- AUTO-INDEX:END -->
