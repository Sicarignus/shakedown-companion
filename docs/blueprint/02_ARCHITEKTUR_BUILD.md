# 2. Architektur, Tech-Stack & Projektstruktur

## 2.1 Vollständiger Tech-Stack

### Monorepo & Tooling
| Komponente | Paket / Tool | Exakte Version | Zweck / Begründung |
| :--- | :--- | :--- | :--- |
| Runtime & Package Manager | `bun` | `1.3.6` | Schnelle Workspaces, nativer Test-Runner (`bun test`), TS-Ausführung, `bun:sqlite` (Validierungspipeline) |
| Task Orchestrator | `turbo` | `^2.8.1` | Paralleles `typecheck` über Workspaces |
| TypeScript | `typescript` | `^5.9.3` | Striktes Typing in Frontend, Core, Dataset & Validation |
| Linter | `eslint`, `@eslint/js`, `typescript-eslint`, `eslint-plugin-solid` | `^9.39.2` / `^8.54.0` / `^0.14.5` | SolidJS-Reaktivitätsregeln & 0-Warning-Policy |
| Formatter | `prettier` | `3.8.1` | Einheitliche Formatierung |

### Core (`@shakedown/core`, v`3.3.1`)
| Komponente | Paket | Exakte Version | Zweck |
| :--- | :--- | :--- | :--- |
| Query Core | `@tanstack/query-core` | `^5.90.20` | Headless Query-/Cache-Typen |
| Tooling | `typescript`, `prettier` | `^5.9.3`, `3.8.1` | Build-/Format-Tooling |

### Frontend (`@shakedown/frontend`, v`1.6.2`)
| Komponente | Paket | Exakte Version | Zweck |
| :--- | :--- | :--- | :--- |
| UI-Framework | `solid-js` | `^1.9.11` | Feingranulare Reaktivität ohne Virtual-DOM-Overhead |
| Bundler | `vite`, `vite-plugin-solid` | `^7.3.1` / `^2.11.10` | Schneller Dev-Server (`localhost:3000`) & Production-Build (`dist`) |
| Styling | `tailwindcss`, `@tailwindcss/postcss`, `postcss` | `^4.1.18` / `^8.5.6` | Obsidian-Dark-Designsystem |
| UI-Primitives & Utilities | `@kobalte/core`, `@kobalte/tailwindcss`, `@popperjs/core`, `class-variance-authority`, `clsx`, `tailwind-merge`, `solid-heroicons`, `solid-toast` | `^0.13.11`, `^0.9.0`, `^2.11.8`, `^0.7.1`, `^2.0.0`, `^3.4.0`, `^3.2.4`, `^0.5.0` | Accessible Modals/Popovers, Icons, Toasts |
| Data Fetching & Cache | `@tanstack/solid-query`, `@tanstack/solid-query-persist-client`, `idb-keyval` | `^5.90.23`, `^5.90.23`, `^6.3.0` | Dataset-Caching in IndexedDB |
| Tabellen & Virtualisierung | `@tanstack/solid-table`, `@tanstack/solid-virtual` | `^8.21.3`, `3.13.18` | Performante 173-Champion-Listen |
| Charts & Datum | `chart.js`, `date-fns` | `^4.5.1`, `^4.1.0` | Statistiken, kalibrierte Game-Length-Power-Curve & Zeitstempel |
| Tauri JS Bindings | `@tauri-apps/api`, `@tauri-apps/plugin-process`, `@tauri-apps/plugin-updater`, `@tauri-apps/cli` | `^2.13.0`, `^2.4.0`, `^2.14.1`, `^2.13.1` | IPC zu Rust, Auto-Updater (`latest.json`), aligned mit Rust-Crates |

### Desktop Backend (`apps/frontend/src-tauri`, `shakedown` v`1.6.2`, Rust Edition 2021)
| Crate | Manifest / `Cargo.lock` Version | Zweck |
| :--- | :--- | :--- |
| `tauri` | `"2"` (`features = ["devtools"]`) / **`2.12.7`** | Native App-Shell, IPC, `custom-protocol` |
| `tauri-build` | `"2"` / **`2.7.6`** | Build-Skript (`build.rs`) |
| `tauri-utils` | transitive / **`2.10.4`** | `__TAURI_BUNDLE_TYPE`-Patching (aligned mit CLI `2.13.1`) |
| `reqwest` | `0.13.1` (`features = ["json"]`) | Lokale HTTPS-Requests an LCU (mit Lockfile-Auth) & Live Client API |
| `serde` / `serde_json` | `1.0` (`derive`) | Deserialisierung von LCU-/Gameflow-/Live-Payloads |
| `regex` | `1.7.0` | Parsing von Lockfile / IDs |
| `tauri-plugin-opener` | `"2"` / **`2.5.3`** | Externe Links öffnen (Windows: `rundll32.exe url.dll,FileProtocolHandler`) |
| `tauri-plugin-window-state` | `"2"` / **`2.5.0`** | Fensterposition/-größe (Default: `1600×850`) persistieren |
| `tauri-plugin-updater` | `"2"` / **`2.14.1`** | Signierte GitHub-Release-Updates (Minisign-Pubkey) |
| `tauri-plugin-process` | `"2"` / **`2.4.0`** | Prozess-Neustart (`relaunch()`) nach Update |

### Dataset Scraper (`@shakedown/dataset`, v`3.3.1`)
| Paket | Version | Zweck |
| :--- | :--- | :--- |
| `@shakedown/core` | `workspace:*` | Geteilte Core-Typen & `LOW_SAMPLE_PATCH_GAMES_THRESHOLD` |
| `@aws-sdk/client-s3` | `^3.980.0` | Optionaler S3/R2-Upload (nur ohne `--out` / `OUTPUT_DIR`) |
| `dotenv` | `^17.2.3` | Laden lokaler `.env`-Variablen |

### Isoliertes Validierungs-Toolkit (`@shakedown/validation`, v`1.0.0`, `private: true`)
| Komponente | API / Tool | Exakte Version | Zweck / Begründung |
| :--- | :--- | :--- | :--- |
| Dependencies | **0 externe npm-Dependencies** | — | Strikte Isolation vom Monorepo (`workspaces` enthält nur `packages/*`, `apps/*`) |
| Datenbank | `bun:sqlite` | Bun-native (lokal `1.4.5`) | Resumable WAL-SQLite (`matches.sqlite`) inkl. non-destruktiver Migration |
| HTTP / Crypto / I/O / Tests | `fetch`, `Bun.CryptoHasher`, `Bun.file`, `Bun.write`, `bun:test` | Bun-native | Riot-API-Client, SHA-256-Snapshot-Verifikation, Unit-/Paritätstests |
| Typecheck | `../../packages/core/node_modules/typescript/bin/tsc --noEmit` | `^5.9.3` (aus Core referenziert) | Umgeht Windows-Sandbox-`EBADF`-Fehler von `bun x tsc` |

## 2.2 Projektstruktur (Ordner & Schlüsseldateien)

> **Abgleich-Hinweis:** Vollständig gegen das reale Repository (`main` @ `7f0ceab` / Tag `v1.6.2`, `origin/exp/draft-validation` @ `cdc0138` sowie `stash@{0}` @ `bd5c5b2` / `eab0868`) verifiziert. Entfernte Alt-Module aus Stage 12 (`8310617`): `packages/core/src/cooldowns/`, `apps/frontend/src-tauri/src/riot_api.rs`, `INGAME`-Tab / `EnemyCooldownsPanel` / `LowSampleStabilizeBanner.tsx` / `CurveTuner.tsx` / OP.GG-Link existieren nicht mehr (verifiziert per `git grep`: einziger Rest ist `delete cleanedInitialConfig.riotApiKey;` in `UserContext.tsx` zur `localStorage`-Bereinigung).

```text
draftgap-main/
├── package.json                                  # Root-Workspace (shakedown v3.3.1, bun@1.3.6, turbo@^2.8.1; workspaces: packages/*, apps/*)
├── bun.lock                                      # Bun-Lockfile
├── turbo.json                                    # Turbo Task-Konfiguration
├── tsconfig.json                                 # Root-TSConfig
├── AGENTS.md                                     # Repo-Konventionen für Agenten
├── README.md                                     # Aktualisiert (Stage 11: 51k-Match kalibrierte Engine, γ_t Power Curve, 30D-Stabilisierung, Self-Updater)
├── .github/workflows/
│   ├── release.yml                               # Tag v*.*.* + workflow_dispatch → Windows NSIS Build, Minisign-Signatur & latest.json
│   └── update-datasets.yml                       # Cron "37 */2 * * *" → Scrape & Orphan-Branch `datasets` (11 Dateien unter v5/)
├── packages/
│   └── core/                                     # @shakedown/core v3.3.1 (Geteilte Typen, Builds, Damage, Dataset-Loader & Stage-11 SR 5v5 Engine)
│       └── src/
│           ├── index.ts                          # Re-exportiert ./builds sowie Damage-Distribution-Helpers
│           ├── builds/
│           │   ├── index.ts                      # Re-exports: LOW_SAMPLE_PATCH_GAMES_THRESHOLD, TEAR_FAMILY_MAP, MUTUAL_EXCLUSION_GROUPS, evaluateItemRecipe, filterSituationalItems, resolveRoleBuild, analyzeSkillOrder, resolveActiveSkillOrderView
│           │   ├── itemBuilds.ts (+ .test.ts)    # LOW_SAMPLE_PATCH_GAMES_THRESHOLD=1000, TEAR_FAMILY_MAP, 6 MUTUAL_EXCLUSION_GROUPS, evaluateItemRecipe, filterSituationalItems, resolveRoleBuild
│           │   ├── skillAnomalies.ts (+ .test.ts)# analyzeSkillOrder: early_split (2–4 pts vor firstMax) & early_double (2× @ Lv 3)
│           │   ├── skillOrder.ts (+ .test.ts)    # inferSkillOrderFromSequence, doesSkillSequenceMatchMaxOrder, resolveActiveSkillOrderView
│           │   └── types.ts                      # StaticGameData, ItemBuildsDataset, RoleBuildSnapshot, CoreBuildEntry, SkillMaxOrderEntry, RunePageEntry, SummonerPairEntry, StaticItemMeta, StaticRuneMeta, StaticChampionAbilityMeta
│           ├── damage-distribution/              # damage-distribution.ts (+ .test.ts): getTeamDamageDistribution, getTeamDamageBreakdown, summarizeTeamDamageProfile (FULL_AD/HEAVY_AD/FULL_AP/HEAVY_AP)
│           ├── dataset/                          # dataset-loader.ts (+ .test.ts): PRIMARY_DATASET_BASE_URL, FALLBACK_DATASET_BASE_URL, fetchDatasetWithFallback, validateDatasetPayload
│           ├── draft/
│           │   ├── scoring.ts                    # GLOBAL_LOGIT_TEMPERATURE=1.0, BASE/MATCHUP/SYNERGY Weights (0.85/1.33/1.13), Priors (180/500/1400), Option A Defaults
│           │   ├── analysis.ts                   # analyzeDraft/analyzeChampion/analyzeMatchups/analyzeDuos (blend30DaysBase=true Default)
│           │   ├── analysis.test.ts              # Stage-11-Tests (Option A, Zero-Sum, Breakdown-Additivität)
│           │   ├── analysis-view.ts              # computeSmoothedScalingCurve (SCALING_BUCKET_GAMMA, SCALING_PRIOR_GAMES=50, [25, 75] Bounds)
│           │   ├── analysis-view.test.ts         # Tests für kalibrierte γ_t-Scaling-Swings
│           │   ├── bans.ts (+ .test.ts)
│           │   ├── calibration.ts                # Zero-Sum Pair Calibration (5 Jacobi-Iterationen, Schritt 0.5)
│           │   ├── history.ts (+ .test.ts)       # MAX_HISTORY_ENTRIES_PER_MODE=100, ArchivedHistoryStats, pruneModeEntriesWithArchive, extractGameflowLocalChampionKey, mapRiotPositionToRole, SummonerIdentityLike
│           │   ├── suggestions.ts                # Champ-Select-Empfehlungen auf Basis CALIBRATED_DRAFT_PARAMS
│           │   └── utils.ts                      # getStats
│           ├── models/
│           │   ├── Role.ts, Team.ts
│           │   ├── user/Config.ts                # ShakedownConfig (ohne metaFocus/customCurve/riotApiKey)
│           │   └── dataset/                      # Dataset.ts, ChampionData.ts, ChampionRoleData.ts, ChampionDamageProfile.ts, ChampionMatchupData.ts, ChampionSynergyData.ts, ItemData.ts, PickData.ts, RuneData.ts, SummonerSpellData.ts
│           ├── rating/ratings.ts                 # ELO_SCALE, logit, sigmoid, logitToRating, ratingToLogit, ratingToWinrate
│           ├── risk/risk-level.ts                # CALIBRATED_DRAFT_PARAMS (Option A: 0.25%/-3.00 ELO/+0.25, interactionDamping=0.8, blindPickRiskWeight=0.35)
│           └── role/role-predictor.ts
├── tools/
│   └── validation/                               # Basis auf origin/exp/draft-validation (446b0e7 + cdc0138); bonus-analysis + --unlock-holdout in stash@{0} (bd5c5b2 / eab0868)
│       ├── package.json                          # @shakedown/validation v1.0.0: snapshot, collect, audit, evaluate, calibrate, bonus-analysis, test, typecheck
│       ├── tsconfig.json
│       ├── .gitignore                            # Schließt .env, data/, reports/, *.sqlite, *.sqlite-wal, *.sqlite-shm aus
│       ├── .env.example                          # RIOT_API_KEY + optionale Pfad-/Collector-Overrides
│       ├── README.md                             # Doku inkl. --max-per-hop-seed, --no-one-hop, Schritt 6b (bonus-analysis) & Schritt 7 (--unlock-holdout)
│       ├── data/patch-16-24/                     # (.gitignore, lokal auf Platte)
│       │   ├── snapshot/{current-patch,30-days,manifest}.json
│       │   ├── ddragon-champions.json            # Gecacht: Riot Data Dragon 16.24.1 (173 Champions, tags, attackrange, hp, armor)
│       │   └── matches.sqlite                    # WAL-SQLite: 51.076 akzeptierte, 1.999 abgelehnte Matches
│       ├── reports/patch-16-24/                  # (.gitignore, lokal auf Platte)
│       │   ├── report.md, metrics.json
│       │   ├── calibration_buckets.csv, predictions_val.csv, predictions_holdout.csv
│       │   └── bonus-report.md, bonus-report.json
│       ├── src/
│       │   ├── cli.ts                            # CLI: snapshot | collect | audit | evaluate | calibrate | bonus-analysis (--unlock-holdout)
│       │   ├── config.ts                         # REGION_TO_CLUSTER (4 Cluster), STRATIFIED_SEED_BUCKETS, MIN_MATCH_DURATION_SECONDS=600, Defaults, redactSecrets
│       │   ├── db.ts                             # SQLite-Schema (WAL), non-destruktive Migration (depth/seed_depth), Transaktionen
│       │   ├── snapshot.ts                       # createSnapshot, loadVerifiedSnapshot, sha256Hex
│       │   ├── core-bridge.ts                    # Direkter Read-Only-Import von packages/core (analyzeDraft, scoring, computeSmoothedScalingCurve, damageProfile)
│       │   ├── shadow-evaluator.ts               # 1:1 parametrisierter Nachbau + flache Caches (<150ms/50k Matches, Parität <1e-12 vs. analyzeDraft)
│       │   ├── riot/
│       │   │   ├── rate-limiter.ts               # PerHostRateLimiter (X-App-/X-Method-Rate-Limit, Retry-After+250ms, 5xx Backoff, 401/403 Fast-Fail)
│       │   │   ├── client.ts                     # League-V4, Summoner-V4 (Fallback), Match-V5 Client
│       │   │   └── collector.ts                  # Stratifizierter Emerald+ Collector (1-Hop depth=1, EMERALD IV Platin-Drift-Guard, Anti-Grinder-Caps, resumable)
│       │   └── evaluation/
│       │       ├── split.ts                      # Deterministischer stratifizierter 60/20/20 Split + HoldoutGuardError
│       │       ├── metrics.ts                    # Log-Loss, Brier, BSS, ROC-AUC, ECE, Cal. Slope/Intercept, Wilson CI, Buckets
│       │       ├── bootstrap.ts                  # Gepaarer Bootstrap (seedbar, B=2000) für ΔLog-Loss & ΔBrier
│       │       ├── baselines.ts                  # coinflip, side_only, raw_base_only, prod_*, posthoc_calibrated
│       │       ├── subgroups.ts                  # <1%-PR-Analyse, Meta-Bonus-Quintile, Blue/Red-Kontrolle, Zeit-Drift, Region/Tier
│       │       ├── optimizer.ts                  # fitLogisticRegression (IRLS/Newton) + Bounded Powell/Nelder-Mead
│       │       ├── reporter.ts                   # Markdown-, JSON- & CSV-Reporter (report.md, metrics.json, *.csv)
│       │       ├── comp-metadata.ts              # [stash@{0}^3] DDragon 16.24.1 Cache + Offline-Fallback + 11 5-Mann-Comp-Features
│       │       ├── bonus-analysis.ts             # [stash@{0}^3] Module A–D (fitModule{B,C}OnTrain / evaluateModule{B,C}OnSplit strikt getrennt, Shapley-Slots, Holdout-Guard)
│       │       └── bonus-reporter.ts             # [stash@{0}^3] Markdown-/JSON-Reporter inkl. SEALED HOLDOUT CONFIRMATION (BONUS MODULES A–D)
│       └── tests/
│           ├── parity.test.ts                    # Shadow-Evaluator vs. analyzeDraft (< 1e-12) + 50k < 150 ms
│           ├── filters.test.ts                   # Match-V5-Filter, Rollen-Bijection, Patch-/Timestamp-Guards, Rate-Limiter
│           ├── metrics.test.ts                   # Metriken, Split-Disjunktheit, Holdout-Guard, Bootstrap-Reproduzierbarkeit
│           ├── pipeline-e2e.test.ts              # 1.000-Match-E2E, Migration, 1-Hop, Platin-Drift-Guard, maxPerHopSeed
│           └── bonus-analysis.test.ts            # [stash@{0}^3] Holdout-Siegel, k=50-Shrinkage, Module A–D, DDragon-Cache, --unlock-holdout Bit-Identität
├── apps/
│   ├── dataset/
│   │   ├── package.json                          # @shakedown/dataset v3.3.1
│   │   └── src/
│   │       ├── index.ts                          # Haupteinstieg: orchestriert SR, ARAM & Arena-Scraper + stringtableEntries (--out / OUTPUT_DIR / --aram-only / --arena-only / --dry-run / --limit / --champions; BATCH_SIZE=10)
│   │       ├── aram.ts (+ aram.test.ts)          # ARAM-Dataset & Item-Builds (1-Request Qwik-HTML ohne mega, unkalibrierte WR, Map "12", ARAM_BUILD_EXTRACTION_OPTIONS, version: "30")
│   │       ├── arena.ts (+ arena.test.ts)        # Lolalytics Arena Qwik-Scraper (MAX_CORE_BUILDS=15, MAX_SITUATIONAL=18), CDragon-Augment-Kaskade
│   │       ├── item-builds.ts (+ .test.ts)       # Empirische SR/ARAM Builds (SR: ep=build-itemset; ARAM: ARAM_BUILD_EXTRACTION_OPTIONS mapId="12", ohne Support-Upgrades/Slot-Shift, CLASSIC+ARAM Spells; MAX_CORE_BUILDS=5, MAX_RUNE_PAGES=4, MAX_SUMMONER_PAIRS=3, MAX_STARTERS=3, MAX_BOOTS=3, MAX_SUPPORT_UPGRADES=3, MAX_SITUATIONAL_ITEMS=15, MAX_SKILL_MAX_ORDERS=3, BAYESIAN_PRIOR_GAMES=60, MEJAIS_ITEM_ID="3041", STABILIZE_MIN_PATCH_GAMES=1000)
│   │       ├── static-game-data.ts (+ .test.ts)  # DDragon + CDragon static-game-data.json: champions/spells (charge rechargeTime), items (Haste), skillOrders (nur SR!), itemMeta (rekursive `from`-Rezepte, Map 11+12 inkl. Guardian-Starter & aramItemBuilds-Seed), runeTrees, statShards, runeMeta, summonerSpells (CLASSIC+ARAM inkl. Snowball/32 & Clarity/13), abilityMeta (P/Q/W/E/R)
│   │       ├── riot.ts                           # Data Dragon Fetcher (Versions, Champions, ChampionsFull, Runes, Items, SummonerSpells)
│   │       ├── utils.ts
│   │       ├── storage/
│   │       │   ├── storage.ts                    # storeJsonArtifact / storeDataset (lokal bei outputDir, sonst S3_BUCKET default "shakedown")
│   │       │   └── client.ts                     # getS3Client (S3_ENDPOINT, S3_REGION default "auto", S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY)
│   │       └── lolalytics/
│   │           ├── index.ts                      # Wrapper (inkl. shouldFetchBuildItemSet)
│   │           ├── build-itemset.ts              # getLolalyticsBuildItemSet (a1.lolalytics.com/mega/?ep=build-itemset, 3 Retries, 10s Timeout)
│   │           ├── qwik.ts                       # Qwik-JSON-Extraktor für Lolalytics HTML/JSON (`requireEnemy: true` für SR, `false` für ARAM/Arena via `fetchLolalyticsModeQwikChampion`, 4 Versuche, 12s Timeout, 404 → undefined)
│   │           ├── qwik-champion2.ts             # Champion-Qwik-Payload-Parser
│   │           └── roles.ts                      # Role ↔ Lolalytics-Slug Mapping
│   └── frontend/
│       ├── package.json                          # @shakedown/frontend v1.6.2 (inkl. "tauri": "tauri", CLI 2.13.1, API 2.13.0)
│       ├── package.json.sig                      # [HYGIENE-ALTLAST] Versehentlich in `1bf79ab` committete Test-Signaturdatei (siehe BUG-032)
│       ├── src/
│       │   ├── App.tsx                           # Root-Routing & Tab-Navigation (Draft | Builds | Analysis | History), WelcomeDialog, <UpdateBanner />, Fullscreen-Wrapper (max-w-[1060px]), SR Auto-Switch (Lock-in → Builds, Loading → Analysis, In-Game → Builds)
│       │   ├── index.css                         # Obsidian-@theme-Tokens (#090a0e/#101218/#171a23/#1f2430, --font-brand: "Oswald", --font-sans: Inter, Hairlines white/[0.06]/[0.11])
│       │   ├── api/live-api.ts                   # LiveGameSnapshot / LiveRunes / LivePlayerRunes IPC-Bindings
│       │   ├── assets/
│       │   │   ├── favicon.ico                   # Browser/HTML favicon (apps/frontend/index.html:10)
│       │   │   └── shakedown-logo.png            # In-App-Logo (`App.tsx:56`, `WelcomeDialog.tsx:3`, ergänzt mit `v1.5.1`)
│       │   ├── contexts/
│       │   │   ├── DatasetContext.tsx            # TanStack Query + IndexedDB: lädt alle 11 v5-JSONs (Primary + jsDelivr/S3-Fallback; ARAM- & Arena-Queries fail-soft entkoppelt von SR isLoaded/isError; nutzt inzwischen AUX_QUERY_RETRY_COUNT=3 + auxQueryRetryDelay)
│       │   │   ├── DraftAnalysisContext.tsx      # Einzelmodell-Analyse-Kontext (ohne metaFocus/customCurve; isSrAnalysisAllowed() blockiert nicht-SR & draftOriginMode="aram")
│       │   │   ├── DraftContext.tsx              # Draft-State (allyTeam, arenaBans, TeamPick.isBravery, draftOriginMode, syncLcuSlot, clearDraftState, fixClashes mit Mirror-Schutz bei ARAM/isCustomGame, Blockade Draft→Analysis in isSrAllRandomMode)
│       │   │   ├── DraftFiltersContext.tsx
│       │   │   ├── DraftHistoryContext.tsx       # StoredDraftHistoryV2 (100/100 Cap + archivedStats), Legacy-Array-Migration, Modus-Tagging (`entry.mode ?? "sr"`), SR localChampionKey-Speicherung & Post-Game-Backfill, ARAM-/Arena-Save ohne SR-analyzeDraft, Guard gegen unsupported, modus-spezifisches clearAllHistory(mode)
│       │   │   ├── DraftSuggestionsContext.tsx
│       │   │   ├── DraftViewContext.tsx
│       │   │   ├── GameModeContext.tsx           # LCU > Live > Manual (`selectManualMode`, `toggleManualMode`), Auto-Sync manualMode, isModeLocked, isCustomGame, pickType, isSrAllRandomMode, isAramManualPickMode, champSelectBenchEnabled (unbenutzter externer Export)
│       │   │   ├── LiveGameContext.tsx           # Live-Client-State, phase, activePlayerRunes, activePlayerSummonerSpellIds, setLiveModeState
│       │   │   ├── LolClientContext.tsx          # LCU-Polling, Arena-Trio-Sync, ARAM-Bench-Sync, Idle-Poll-/Post-Game-/Dodge-Reset, Pickable-Retry, stopLolClientIntegration, blockiert shouldReconcileHistory/getMatchHistory für ARAM
│       │   │   ├── TooltipContext.tsx
│       │   │   ├── UpdaterContext.tsx            # Auto-Updater (Tauri-only, 2500ms Startup-Delay, 10s Timeout, Progress %, relaunch(), Update.close(); FALLBACK_APP_VERSION="1.5.1" stale!)
│       │   │   └── UserContext.tsx               # CURRENT_CONFIG_VERSION=5, DEFAULT_MIN_PICKRATE_PCT=0.5, shakedown-config/shakedown-favourite-picks mit einmaliger Legacy-Read-Migration (draftgap-*), blend30DaysBase: true & analyzeHovers: true gelockt, löscht legacy riotApiKey/metaFocus/customCurve/banPlacement/defaultStatsSite
│       │   ├── types/
│       │   │   ├── Aram.ts                       # AppGameMode, ManualGameMode, StoredHistoryMode, LcuModeMeta (inkl. pickType?), LolChampSelectBenchChampion, AramDataset, AramChampionStats, AramChampionBuildData, AramItemBuildsDataset, AppDraftHistoryEntry
│       │   │   ├── Arena.ts                      # Alle Arena-Typen (Dataset, CoreBuild, Augment, TrioMeta, ResolvedArenaBuild)
│       │   │   ├── Lcu.ts                        # LCU-Session-, Gameflow- und EOG-Stats-Typen
│       │   │   └── tanstack-table.d.ts
│       │   ├── utils/
│       │   │   ├── arena.ts (+ .test.ts)         # Zentrale Arena-Mathematik, Bayesian Shrinkage, 30D-Blend, Queue-1750-Trio, Hover/Ban/Bravery
│       │   │   ├── aramBench.ts (+ .test.ts)     # ARAM_MIN_PATCH_GAMES=150, ARAM_BUILD_MIN_PATCH_GAMES=1000, Log-Odds-Team-WR um avgWinrate, Skew-Penalty (0..0.02 bei 65%..85%), evaluateAramBenchDeltas (LCU-Reihenfolge, +AP/+AD, isBestPick>=0.005), toEnemyTeamDamageSummary, listSortedAramChampions, resolveAramBuild, getAramManualChampionStatus
│       │   │   ├── auxDatasetFetch.ts (+ .test.ts)# jsDelivr-Mirror für Shakedown-JSONs (15s/20s Timeout, 3 Retries, 30m staleTime)
│       │   │   ├── buildCardInput.ts             # Gemeinsamer PNG-Render-Input-Builder (`createBuildCardRenderInput`) für SR, ARAM & SR All Random
│       │   │   ├── coreBuildSort.ts (+ .test.ts) # Einheitliche PR-Sortierung & natürliche Best-WR-Vergabe (SR/ARAM/Arena)
│       │   │   ├── gameMode.ts (+ .test.ts)      # resolveDetectedGameMode, resolveGameModeState, isSrAllRandomModeResolved, isAramManualPickModeResolved, formatUnsupportedModeLabel, formatUnsupportedDebugBadge
│       │   │   ├── historyMode.ts (+ .test.ts)   # getHistoryEntryMode (`entry.mode ?? "sr"`), filterHistoryEntriesByMode, buildAramHistoryEntry, buildArenaHistoryEntry, computeArenaPlacementStats, computeSimpleWinLossStats
│       │   │   ├── situationalFilter.ts (+ .test.ts)# App-weiter Smart-Situational-Filter (isInCoreBuilds && isBuiltInLiveGame)
│       │   │   ├── srAllRandomBench.ts (+ .test.ts)# Counterfactual SR All Random Bench-Engine auf echter packages/core Draft-Engine (frische Rollenlösung pro Swap, LCU-Reihenfolge, createSrAllRandomBenchMemo)
│       │   │   ├── unowned.ts (+ .test.ts)       # Zentraler Unowned-Placement-Helper (hidden/bottom/in-place)
│       │   │   ├── aramSync.ts (+ .test.ts)      # shouldClearDraftOnIdlePoll/GameflowTransition, shouldResetDraftOnModeChange, findSlotClashTargets (Mirror-Schutz), resolveAramGameflowTeams, computeAram{Gameflow,Live}TeamSyncPlan
│       │   │   ├── liveBuildMatch.ts (+ .test.ts)# areLiveRunesEqual, areNumberArraysEqual, normalizeActivePlayerRunes, extractActivePlayerSummonerSpellIds, hasActionableLiveRuneIdentity, resolveSnapshotInventoryIds, buildSyntheticEquippedRunePage, findMatchingRunePageIndex/SummonerIndex
│       │   │   ├── liveBuildReactivity.test.ts   # Tests für verzögerte Runen-/Spell-Hydration, Item-Upgrades & Polling-Entkopplung
│       │   │   ├── loadingRoleSync.ts            # resolveDatasetChampionKey (Pick<ChampionData, "id" | "name">), buildLivePositionSignature, resolveLiveTeamSlots (Flex-Rollen-Fix & Late-Join-Hydration; blockt nicht-SR/ARAM)
│       │   │   ├── matchCallouts.ts              # TANK_CHAMPIONS, FRONTLINE_BRUISERS, HIGH_CC_CHAMPIONS, HEAVY_HEAL_CHAMPIONS, MODERATE_HEAL_CHAMPIONS
│       │   │   ├── stabilize.ts                  # Re-export LOW_SAMPLE_PATCH_GAMES_THRESHOLD=1000, getLowPatchSampleStabilizeInfo, formatStabilize30DTooltip
│       │   │   ├── buildCardCanvas.ts            # Nativer Canvas-2D-PNG-Build-Card-Export für SR & ARAM (`modeLabel: "ARAM"`, 940×500 @ 2× HiDPI, Obsidian)
│       │   │   ├── arenaBuildCardCanvas.ts       # PNG-Build-Card-Export für Arena (Boots y=76, Prismatics y=152, Core y=292)
│       │   │   ├── draftCardCanvas.ts            # Obsidian Draft-Analysis-PNG-Export (960×676 @ 2× HiDPI, Monotone-Spline 2-farbige Power Curve + 50%-Breakpoint-Tags ~XXm über 5 Zeitfenster)
│       │   │   ├── pngExport.ts                  # Geteilte Canvas-2D- & Tauri/Browser-Clipboard/Download-Helpers
│       │   │   └── (+ buildSelection [+ .test.ts: identityKey, manualRune/Summoner Locks, selectedSkillMaxIndex], clientStatus, ddragonMarkup, matchPhase [+ .test.ts: resolveEffectiveMatchPhase, matchesActiveRiotId, buildGameflowRoleSignature, computeGameflowLoadingRoleSyncPlan], mobile, rating, scalingCurve, search, sites, strings, style, toast)
│       │   └── components/
│       │       ├── common/                       # Badge, Button, ButtonGroup, ChampionCell, Chart, ContextMenu, Dialog, DropdownMenu, HoverBadge, InfoTooltip, PngActionButtons (CopyPngButton/SavePngButton), Popover, RatingText, RichGameTooltips (Item/Rune/Ability), RoleCell, ScoreBreakdownTooltip, Stabilized30DBadge, Switch, Table, Toast, UpdateBanner, ViewTabs, WinnerCell
│       │       ├── dialogs/                      # ChampionDraftAnalysisDialog, FAQDialog (thresholdLabel aus core, Open Quick Guide), SettingsDialog (inkl. Desktop Updates-Sektion, ohne CurveTuner/Meta-Presets/Riot-API-Key/Hover-Toggle), WelcomeDialog (WELCOME_SEEN_STORAGE_KEY="shakedown_welcome_seen_v1", 4 Punkte), WinrateDecompositionDialog
│       │       ├── draft/                        # LolClientStatusBadge (3-Zustands-Header-Button), DraftTable (ohne Draft Edge), BanTable, BanRow (inkl. aramDataset/staticGameData Fallback), DraftRowBreakdown (Inline-Accordion, Low sample), TeamSidebar (w-[184px] min-[1440px]:w-[214px], Bans mt-2.5 pt-2.5 unter Pick 5), TeamSelector, TeamOptions, RoleFilter, Search, FilterMenu (w-[260px], bg-[#171A23], bottom-end), Pick (Winrate-only, min-h-[86px], Dataset-Rollen-% im 5er-Popover, Team-Inferenz-Auto-Pills bei Opponent, neutrale Obsidian-Pills), ChampionContextMenu, DamageDistributionBar, MobileTeamStrip (bottom-end für Opponent, neutraler bg-zinc-200-Flex-Punkt), AllyChampSelectSidebarShell (gemeinsame Obsidian-Sidebar für ARAM Ally/Enemy & SR All Random), AramModeBadge (v1.6.2: 3-Wege-Switcher SR | ARAM | ARENA, Lock im Match + Tooltip)
│       │       ├── icons/                        # ChampionIcon (inkl. aramDataset-Fallback), LoadingIcon, roles/{Top,Jungle,Mid,Bottom,Support,Role}Icon
│       │       └── views/
│       │           ├── analysis/                 # AnalysisView, ScalingChart (yBounds [25, 75] + layout.padding), PowerCurveCard, VerdictBanner, SummaryCards, LaneBoardTable, KeyInsightsRow (dynamisch Top/Weakest Ally & Enemy Duo), MatchupResultTable, DuoResultTable, FullMatrixAccordion
│       │           ├── aram/                     # AramDraftView (Zustand A Benchmaxxing + Live-Build, Zustand C Split-View), AramManualDraftView (3200/3210/3230 Center-Grid), AramTeamSidebar (Ally/Enemy via AllyChampSelectSidebarShell)
│       │           ├── arena/                    # ArenaDraftView, ArenaBuildsView, ArenaTrioSidebar
│       │           ├── builds/                   # BuildsView (einzeilige Desktop-Leiste, entkoppelter Runen-/Spell-State, ARAM-Mode ohne Role-Switcher), ChampionBuildsView (5/7 In-Game-Reflow, disableStaticSkillFallback, Skill-Anomalien, klickbare Alt Max Orders, slim Situational-Tiles), MatchBriefCard (kompakt, h-[78px]; ARAM 2-Spalten-Modus nur Enemy Callouts + Damage), RunesAndSummonersSection (Equipped/Recommended-Chip)
│       │           ├── history/                  # DraftHistoryView (You-Badge in SR & ARAM, KPI-Pills Overall/Favored ≥50%/Underdog <50%, HISTORY_PAGE_SIZE=20 + Show more, <Portal> fixed Lane-Picker, AramHistoryCard & ArenaHistoryCard, strikter Modus-Filter)
│       │           ├── srAllRandom/              # SrAllRandomView (3120 Hybrid: Bench-Bar + live SR-Build), SrAllRandomSidebar (SR Draft Score + gelöste Rollen)
│       │           └── unsupported/              # UnsupportedModeView (formatUnsupportedDebugBadge: Mode · Queue · Map)
│       └── src-tauri/
│           ├── Cargo.toml                        # Rust-Dependencies (shakedown v1.6.2)
│           ├── Cargo.lock                        # Lockfile (v1.6.2, tauri 2.12.7 / tauri-build 2.7.6 / tauri-utils 2.10.4)
│           ├── build.rs                          # rerun-if-changed für Icons/tauri.conf.json + tauri_build::build()
│           ├── tauri.conf.json                   # Tauri v2 App-, NSIS-currentUser-, staticVCRuntime- & Updater-Config (v1.6.2)
│           ├── capabilities/desktop.json         # core:default, opener:default, window-state:default, updater:default, process:allow-restart
│           └── src/
│               ├── main.rs                       # Plugins (window_state, opener, process, updater) + 11 IPC-Commands inkl. lol-lobby/ Optional-Endpoint, get_gameflow_session (modeMeta + Lobby-Fallback), get_champ_select_session (benchChampions-Normalisierung), Windows-CF_DIB/PNG-Clipboard & rundll32 URL-Opener
│               ├── game_mode.rs                  # Strikter Mode-Classifier (3100–3140, 3200–3230, is_custom_game, pickType, map.gameMode-Fallback, normalize_champ_select_session in exakter LCU-Reihenfolge) + Rust-Arena-Trio-Resolver (18-Spieler-Block, gameName#tagLine, Bravery-Persistenz, 15 #[test]-Funktionen)
│               └── live_client.rs                # Live Client API (allgamedata, 127.0.0.1:2999, 1500ms aktiv / 3000ms idle, MAX_TRANSIENT_LIVE_FAILURES=2 gegen Flacker-Resets): Items, activePlayer.fullRunes (LiveRunes), allPlayers[].runes (LivePlayerRunes), summonerSpells (match_spell_key + DE/EN-Fallback), Arena-Riot-ID-Matching, 10 #[test]-Funktionen
```

## 2.3 Systemarchitektur & Datenflüsse

### Datenfluss A: Offline-Dataset-Pipeline
```text
Lolalytics (/lol/{champ}/arena/build/ + SR/ARAM + ep=build-itemset + patch=30)
   ──► apps/dataset/src/lolalytics/{qwik,build-itemset}.ts
                                                           │
Data Dragon (championFull, item, runesReforged, summoner)  │
CommunityDragon (cherry-augments.json, arena/en_us.json,   ▼
  lol.stringtable.json, v1/items.json, per-champ ammo) ──► apps/dataset/src/{index,item-builds,static-game-data,aram,arena}.ts
                                                           │ (SR: itemSet3..5, Mejai's-Filter, static-game-data;
                                                           │  Arena: Boot/Anvil-Strip, MAX_CORE_BUILDS=15, MAX_SITUATIONAL=18,
                                                           │  4-Stufen-Augment-Beschreibungen)
                                                           ▼
                            CI: --out datasets-out ──► Orphan-Commit auf Branch `datasets` (v5/*.json, 11 Dateien)
                            (Optional lokal ohne --out: S3/R2 Upload via @aws-sdk/client-s3)
                                                           │
                                                           ▼
                   Frontend (@tanstack/solid-query + idb-keyval; Mirror: jsDelivr für Aux-JSONs / bucket.draftgap.com für Core)
```

### Datenfluss B: Live-Match-Brücke (Champ Select $\to$ Gameflow $\to$ Live Client)
```text
LCU /lol-champ-select/v1/session (Queue 1750, myTeam=18)
   │
   ├─► Frontend (selectArenaLocalSubteam + resolveArenaSlotSelection + extractArenaAllBans)
   │      └─► DraftContext (allyTeam[0..2] in echter cellId-Order, arenaBans[0..17], isBravery)
   │             └─► ArenaTrioSidebar + ArenaDraftView (Per-Mate-Synergie, Mate-Ausschluss)
   │
   └─► Rust (game_mode.rs: 3er-Block + gameName#tagLine + gecachter Summoner-v2/v1-Lookup)
          │ (persistiert auch Bravery-Mates über puuid/summonerId; pending_champ_select_trio)
          ▼
LCU Gameflow (gameData.teamOne / teamTwo) ──► puuid/summonerId-Bridge-Join (Bravery-Reveal!)
          │
          ▼
Live Client API (allgamedata, 127.0.0.1:2999, 1500ms/3000ms) ──► live_client.rs (Items, activePlayer.fullRunes, summonerSpells, arenaVerifiedAllyRiotIds)
          │
          ▼
resolveEffectiveMatchPhase (matchPhase.ts)
   ├─► SR Loading (GameStart/InProgress + Live API offline ODER gameTime <= 0.1 ohne GameStart)
   │      └─► 1× Auto-Switch auf Analysis-Tab + syncGameflowRolesIfNeeded() (Riot-Positionen für Flex-Picks)
   ├─► SR In-Game (gameTime > 0.1 oder GameStart-Event)
   │      └─► 1× Auto-Switch auf Builds-Tab (inkl. Late-Join, Equipped-Runes/Spells, 5/7 In-Game-Reflow)
   └─► Arena / ARAM Manual (Loading/In-Game) ──► Builds-Tab | Classic ARAM ──► ARAM-Tab
          │
          ▼
LCU eog-stats-block ──► extractArenaEogPlacement (1..6) ──► History-Tab (ArenaHistoryCard)
```

### Datenfluss C: Offline-5v5-Validierungs- & Kalibrierungspipeline (`tools/validation/`, `exp/draft-validation` + `stash@{0}`)
```text
Eingefrorener Lolalytics-Snapshot (SHA-256 manifest.json) + Riot Match-V5 / League-V4 (euw1, kr, na1)
   │ PerHostRateLimiter (4 Cluster: europe, asia, americas, sea) + 1-Hop Active Seeding (depth=1, EMERALD IV = 0 Hops)
   │ Zero-Leakage Guards: queue=420, gameStartTimestamp >= snapshotTimestampMs, Patch 16.24, >=600s, Rollen-Bijection
   ▼
SQLite WAL (matches.sqlite: N=51.076 accepted, 1.999 rejected)
   │ audit (Leakage=0, Patch-Drift=0, Seed-Depth d0=9.13%/d1=90.87%, EMERALD IV depth=1 = 0)
   ▼
Stratifizierter 60/20/20-Split (SHA-256(20261212:matchId) nach (region, blue_win))
   │ Train=30.646  |  Val=10.215  |  Holdout=10.215 (HoldoutGuardError!)
   ├─► ShadowEvaluator (Parität <1e-12 vs. packages/core, <150ms/50k) ──► Hybrid-Optimierung & Ablation (Bootstrap B=2000)
   └─► Bonus-Module A–D (fitModule{B,C}OnTrain → evaluateModule{B,C}OnSplit; DDragon 16.24.1 Cache, 173 Champs)
          │
          ▼ (einmalige Read-Only-Bestätigung via --unlock-holdout; alle Fits bleiben 100% Train-only!)
report.md / metrics.json / *.csv / bonus-report.{md,json} ──► Übernahme in packages/core & apps/frontend (main @ 25f4215)
```

### Datenfluss D: Automatisierter Release- & Auto-Updater-Fluss (Stages 13 & 13B)
```text
git tag -a vX.Y.Z && git push origin vX.Y.Z
   │
   ▼
GitHub Actions (.github/workflows/release.yml, windows-latest)
   │ Node 22 + Bun 1.3.6 + Rust stable + swatinem/rust-cache@v2
   │ bun install → core/frontend typecheck → tauri-apps/tauri-action@v0
   │ (TAURI_SIGNING_PRIVATE_KEY* → NSIS currentUser + Minisign .sig + latest.json)
   ▼
GitHub Releases (/releases/latest/download/latest.json)
   │
   ▼
Desktop-App (UpdaterContext.tsx, isDesktop only)
   │ 2500ms nach Start: silent check({ timeout: 10_000 }) (swallows Offline-Fehler)
   ├─► Update gefunden → UpdateBanner.tsx ("Update & Restart" / Progress % / Notes / Retry / ×)
   └─► Download & Verify (Minisign pubkey in tauri.conf.json) → passive NSIS Install → relaunch()
```

---

# 3. Kompletter Build-, Setup- & Deployment-Prozess

## 3.1 Voraussetzungen (Leerer Rechner)
1. **Bun `1.3.6`** (Windows/macOS/Linux): `powershell -c "irm bun.sh/install.ps1 | iex"` *(Hinweis: lokal läuft auch Bun `1.4.5` kompatibel)*
2. **Rust Toolchain** (`rustc` $\ge 1.59$, `cargo`, `rustup` mit MSVC-Target `stable-x86_64-pc-windows-msvc` auf Windows)
3. **Tauri v2 System-Prerequisites:** WebView2 Runtime & Visual Studio 2022 C++ Build Tools (Workload `VCTools`) auf Windows:
   ```powershell
   winget install Microsoft.VisualStudio.2022.BuildTools --override "--quiet --wait --norestart --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"
   rustup default stable-x86_64-pc-windows-msvc
   ```
   *(Hinweis: Ohne C++ Build Tools schlägt `tauri dev` mit `linker 'link.exe' not found` fehl; bei Wechsel auf `gnu`-Toolchain ohne MinGW mit `error calling dlltool 'dlltool.exe': program not found`. Nach `winget`-Installation PowerShell neu öffnen.)*
   - **Portable Link Toolchain Alternative (Windows without full VS Build Tools):** Standalone `Shakedown.exe` (`bun --cwd apps/frontend tauri build --no-bundle`, historical `~16.59 MB`) was also built using portable tools unpacked under `scratch/`: `xwin` Windows SDK `10.0.26100` / MSVC CRT `14.44.17.14` + LLVM `23.1.7` (`clang-cl`, `lld-link`, `llvm-lib`, `llvm-rc`). During `cargo test`, `lld-link` emits non-fatal `LNK4099` missing-PDB warnings for static `xwin` CRT libs (no app warnings).
4. **Git** (Git Bash auf Windows empfohlen)

## 3.2 Lokales Setup, Entwicklung & Tests

```bash
# 1. Repository klonen & Dependencies installieren
git clone https://github.com/Sicarignus/shakedown-companion.git draftgap-main
cd draftgap-main
bun install

# 2. Frontend + Tauri Desktop-App im Dev-Modus starten (Dev-Server auf localhost:3000)
bun --cwd apps/frontend tauri dev
# (Alternativ über das package.json-Script `tauri-dev`: bun run --cwd apps/frontend tauri-dev; reiner UI-Browser-Test ohne LCU/Live-Client: bun run --filter @shakedown/frontend dev)

# 2b. Lokaler ARAM-Scraper-Smoke-Test ohne alle ~340 Requests abzufeuern
bun run apps/dataset/src/index.ts --aram-only --champions=Aatrox,Lux,Aphelios --out ./tmp-smoke
# (Weitere CLI-Flags in apps/dataset/src/index.ts: --arena-only, --dry-run, --limit=<n>)

# 3. Alle Unit-Tests ausführen
# Core-Tests (Stage 11: 69 pass, 0 fail, 619 expect() Calls über 8 Dateien)
bun --cwd packages/core test
# Dataset + Frontend (121 Tests, 861 Assertions)
bun test apps/dataset/src apps/frontend/src

# 4. Typechecks (alle Workspaces)
bun --cwd packages/core typecheck
bun run --filter @shakedown/dataset typecheck
bun run --filter @shakedown/frontend typecheck
# oder global via Turbo:
bun run typecheck

# 5. Linting & Production-Frontend-Build (muss 0 Errors / 0 Warnings liefern)
bun run --filter @shakedown/frontend lint
bun run --filter @shakedown/frontend build

# 6. Rust Check & Unit-Tests (25 #[test]-Funktionen im Code: game_mode.rs 15, live_client.rs 10; 0 Warnings; zuletzt als 23 Tests gelaufen)
cargo check --manifest-path apps/frontend/src-tauri/Cargo.toml
cargo test --manifest-path apps/frontend/src-tauri/Cargo.toml

# 7. Tauri CLI Version Alignment & Diagnose prüfen
bun --cwd apps/frontend tauri info
```

### Offline-Validierungspipeline (`tools/validation/`, auf Branch `exp/draft-validation` + `stash@{0}`)
```bash
cd tools/validation
# .env anlegen aus .env.example (RIOT_API_KEY=RGAPI-...)
# 1) Snapshot einfrieren (SHA-256 manifest.json; optional --local-current / --local-30d / --force)
bun run snapshot -- --run patch-16-24
# 2) Dry-Run zum Testen von API-Key, Rate-Limiter & Ctrl+C-Resume
bun run collect -- --run dry-run --target 30
# 3) Produktiver Lauf (Defaults: --regions euw1,kr,na1 --max-per-seed 4 --max-per-hop-seed 2; 1-Hop abschaltbar per --no-one-hop)
bun run collect -- --run patch-16-24 --target 50000 --regions euw1,kr,na1 --max-per-seed 4 --max-per-hop-seed 2
# 4) Audit, Evaluation, Kalibrierung & Bonus-Analysen (Holdout bleibt streng versiegelt!)
bun run audit -- --run patch-16-24
bun run evaluate -- --run patch-16-24
bun run calibrate -- --run patch-16-24 --method hybrid --objective logloss
bun run bonus-analysis -- --run patch-16-24
# Optional: --recalibrate, --skip-ddragon, --bootstrap 2000, --seed <n>, --game-version-prefix <prefix>
# 5) Einmalige finale Holdout-Entsiegelung (erst nach Abschluss aller Modellentscheidungen):
bun run calibrate -- --run patch-16-24 --method hybrid --objective logloss --unlock-holdout
bun run bonus-analysis -- --run patch-16-24 --unlock-holdout
# 6) Tests & Typecheck (32 pass, 0 fail, 1908 expect() Calls; nutzt direkten tsc-Pfad wegen Windows-Sandbox)
bun run typecheck
bun test
```
*(Hinweis zu Riot-Rate-Limits: Es existieren 4 unabhängige Routing-Cluster `europe`, `asia`, `americas`, `sea`. Meldungen wie `[429] ... waiting 2250ms (attempt 1/8)` sind normales Retry-After-Handling ohne Match-Verlust. Hinweis zu `--max-per-hop-seed`: In der echten `patch-16-24`-SQLite-Datenbank gilt `max(accepted_matches) = 2` für `depth=1` — konsistent zu `DEFAULT_MAX_PER_HOP_SEED = 2`.)*

## 3.3 Environment-Variablen (`.env`-Schema)

| Variable | Modul | Zweck | Status |
| :--- | :--- | :--- | :--- |
| `OUTPUT_DIR` | `apps/dataset/src/index.ts`, `.github/workflows/update-datasets.yml` | Zielpfad für lokalen JSON-Export (`--out` hat Vorrang); in CI auf `${{ github.workspace }}/datasets-out` gesetzt | `[IMPLEMENTIERT]` |
| `S3_BUCKET` | `apps/dataset/src/storage/storage.ts` | Bucket-Name für optionalen S3/R2-Upload (Default: `"shakedown"`) | `[IMPLEMENTIERT]` |
| `S3_ENDPOINT` | `apps/dataset/src/storage/client.ts` | Pflicht bei S3-Upload (z. B. Cloudflare R2 Endpoint) | `[IMPLEMENTIERT]` |
| `S3_REGION` | `apps/dataset/src/storage/client.ts` | Optionale S3-Region (Default: `"auto"`) | `[IMPLEMENTIERT]` |
| `S3_ACCESS_KEY_ID` | `apps/dataset/src/storage/client.ts` | Pflicht bei S3-Upload | `[IMPLEMENTIERT]` |
| `S3_SECRET_ACCESS_KEY` | `apps/dataset/src/storage/client.ts` | Pflicht bei S3-Upload | `[IMPLEMENTIERT]` |
| `GITHUB_TOKEN` | `.github/workflows/release.yml`, `update-datasets.yml` | Push auf `datasets`-Branch & GitHub-Release-Erstellung (`permissions: contents: write`) | `[IMPLEMENTIERT]` |
| `TAURI_SIGNING_PRIVATE_KEY` | `.github/workflows/release.yml` | Minisign-Privatschlüssel passend zum Pubkey in `tauri.conf.json` (GitHub Actions **Secret**) | `[IMPLEMENTIERT]` |
| `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | `.github/workflows/release.yml` | Passwort zum Minisign-Privatschlüssel (optional / leer bei passwortlosem Key erzeugt mit CLI `>= 2.10.1`) | `[IMPLEMENTIERT]` |
| `RIOT_API_KEY` | `tools/validation/` (nur lokal in `.env`, niemals committet/geloggt) | Riot Match-V5 / League-V4 / Summoner-V4 Datenerhebung (`redactSecrets` maskiert `RGAPI-*`) | `[IMPLEMENTIERT]` (auf `exp/draft-validation`) |
| `VALIDATION_DATA_DIR`, `VALIDATION_REPORTS_DIR`, `RIOT_REGIONS`, `COLLECT_TARGET`, `COLLECT_MAX_PER_SEED`, `COLLECT_MAX_PER_HOP_SEED` | `tools/validation/.env.example` | Optionale Pfad- & Collector-Overrides (Default relativ zu `tools/validation/`) | `[IMPLEMENTIERT]` (auf `exp/draft-validation`) |

## 3.4 Live-LCU-Diagnoseskript (Queue-1750-Debugging)

Kann in Git Bash aus jedem beliebigen Verzeichnis während einer laufenden Arena Champ Select ausgeführt werden:

```bash
NODE_TLS_REJECT_UNAUTHORIZED=0 bun -e '
import { readFileSync, existsSync } from "fs";
const lf = [
  "C:/Riot Games/League of Legends/lockfile",
  "D:/Riot Games/League of Legends/lockfile"
].find(p => existsSync(p));
if (!lf) { console.error("Lockfile nicht gefunden"); process.exit(1); }
const [, , port, pass, proto] = readFileSync(lf, "utf8").trim().split(":");
const res = await fetch(`${proto}://127.0.0.1:${port}/lol-champ-select/v1/session`, {
  headers: { Authorization: "Basic " + Buffer.from(`riot:${pass}`).toString("base64") }
});
const s = await res.json();
console.log("localCell:", s.localPlayerCellId, "myTeam:", s.myTeam?.length, "theirTeam:", s.theirTeam?.length);
console.log("myTeam:", (s.myTeam || []).map(p => ({ cell: p.cellId, subteam: p.subteamId, champ: p.championId, intent: p.championPickIntent })));
console.log("bans:", s.bans);
'
```

## 3.5 Zweistufiger Release-, Dataset- & Auto-Updater-Prozess

> **ACHTUNG / BUILD-FALLE:** Änderungen an `apps/dataset/src/arena.ts` oder `item-builds.ts` / `static-game-data.ts` (z. B. Augment-Beschreibungen, `MAX_SITUATIONAL = 18`, bootfreie Core-Builds, `itemMeta`/`runeMeta`/`abilityMeta`) werden in der Live-App **erst sichtbar**, nachdem `main` gepusht und der GitHub-Actions-Workflow **`Update Datasets`** erfolgreich auf `main` gelaufen ist (Cron: `"37 */2 * * *"`, `actions/checkout@v7`, `timeout-minutes: 25`, `concurrency: update-datasets`, Sanity-Checks inkl. `Snowball/Mark (32)` & `Guardian Orb (3112)`, erzeugt Orphan-Commit auf Branch `datasets` mit den 11 `v5/*.json`-Dateien: `current-patch`, `30-days`, `static-game-data`, `item-builds`, `aram-dataset`, `aram-dataset-30-days`, `aram-item-builds`, `arena-dataset`, `arena-dataset-30-days`, `arena-item-builds`, `arena-static-data`).
>
> **Ausfallschutz im Frontend (`auxDatasetFetch.ts`):** Shakedown-spezifische Aux-JSONs (`item-builds.json`, `static-game-data.json`, `aram-*.json`, `arena-*.json`) nutzen als Fallback den jsDelivr-Mirror `https://cdn.jsdelivr.net/gh/Sicarignus/shakedown-companion@datasets/v5` (Primary Timeout `15s`, Mirror Timeout `20s`, `AUX_QUERY_RETRY_COUNT = 3`, Backoff bis `8s`, `DATASET_STALE_TIME_MS = 30 min`), da sie nicht auf dem Legacy-Bucket `bucket.draftgap.com` liegen (Live-Befund `v1.5.3` vom `2026-12-22`: `bucket.draftgap.com` liefert `200` für `current-patch.json`/`30-days.json`, aber `404` für `item-builds.json`, `static-game-data.json`, `aram-dataset.json`, `aram-dataset-30-days.json`, `aram-item-builds.json`; jsDelivr liefert für alle 5 HTTP `200`). Zusätzlich sind die `idb-keyval`-Persister-Calls in `apps/frontend/src/index.tsx` per `.catch(...)` abgesichert. **Scope correction:** `staleTime: DATASET_STALE_TIME_MS` (`30 * 60 * 1000`) applies to **all 11** dataset queries in `apps/frontend/src/contexts/DatasetContext.tsx:307-318`, including `current-patch.json` and `30-days.json` (via `createDatasetQuery`), preventing redundant `~60 MB` refetches on startup. *(Historical contrast: prior to `v1.5.3`, default `staleTime: 0` triggered background refetches on every launch, hitting `raw.githubusercontent.com` `Cache-Control: max-age=300`.)*
>
> **Arena CI Sanity Checks (`.github/workflows/update-datasets.yml:87-105`, `apps/dataset/src/arena.ts:1577-1635`):** Alongside ARAM checks (`32`, `3112`), CI validates:
> - `assertValidArenaDatasetForPublish` on `arena-dataset.json` and `arena-dataset-30-days.json` (`mode === "arena"`, `>= 120` champions, >= 1 champion `games > 0`, valid date, plus `arena30.version === "30"`).
> - `assertValidArenaItemBuildsDataset` (`mode === "arena"`, `>= 120` champions, zero `augment.id <= 0` in `currentPatch`/`thirtyDays`, `totalPrismatics > 0`).
> - `assertValidArenaStaticData` (`mode === "arena"`, `augments > 0`, `items > 0`).
> - `test -s` existence/non-empty check on all 11 `v5/*.json` files before `git push --force`.
>
> **Rebranding & Migration-Stand (`v1.5.2`, `f0c542b`):** Alle Workspace-Scopes (`@shakedown/core`, `@shakedown/dataset`, `@shakedown/frontend`), Root-`bun.lock`, `ShakedownConfig`, S3-Fallback-Bucket `"shakedown"`, `tauri.conf.json` (`identifier: "com.shakedown.app"`, `publisher: "Shakedown"`, `installerIcon: "icons/icon.ico"`), `Cargo.toml`/`Cargo.lock` (`shakedown`), `apps/frontend/.env.example` und `AGENTS.md` sind auf `Shakedown` umgestellt. Durch den `identifier`-Wechsel von `com.draftgap` auf `com.shakedown.app` entstand beim Upgrade ein neues, leeres WebView2-Profil (`IndexedDB` `query-cache` kalt). Bewusst beibehaltene `draftgap`-Treffer (verifiziert per `git grep -in "draftgap"` auf `main` @ `27df708`): `dataset-loader.ts:6` + `dataset-loader.test.ts:69` (aktive externe Fallback-URL `bucket.draftgap.com`), `auxDatasetFetch.ts:7` (Kommentar), `FAQDialog.tsx:157–158` (Upstream-Repo `vigovlugt/draftgap`), `README.md:68` (Open-Source-Attribution), `UserContext.tsx:40–41` (`LEGACY_CONFIG_KEY`/`LEGACY_FAVOURITE_PICKS_KEY` für einmalige Lese-Migration); `LICENSE` (`Copyright (c) 2026 Vigo Vlugt`) blieb unverändert.
>
> **Versions-Dateien (`[GEKLÄRT GEGEN CODE]`):** Die 4 primären Versionsdateien sind `apps/frontend/package.json`, `apps/frontend/src-tauri/Cargo.toml`, `apps/frontend/src-tauri/Cargo.lock` (zieht bei `cargo check`/Tauri-Build nach) und `apps/frontend/src-tauri/tauri.conf.json` (alle aktuell `1.6.2`). Zusätzlich existiert in `apps/frontend/src/contexts/UpdaterContext.tsx:15` tatsächlich `const FALLBACK_APP_VERSION = "1.5.1";` — dieser Wert greift nur als Fallback, falls `getVersion()` fehlschlägt, sollte aber bei jedem Release synchron mitgebumpet werden (`BUG-033`).

1. **Schritt 1 (Code auf `main` & Dataset aktualisieren — noch kein Release):**
   * Änderungen committen, auf `main` mergen und pushen.
   * Auf GitHub: **Actions → `Update Datasets` → Run workflow** auf Branch `main` ausführen.
2. **Schritt 2 (Release taggen):**
   * Alle Versionsdateien synchron auf die neue SemVer (z. B. `1.6.2` bzw. nächstes Release inkl. Folgeänderungen) anheben, per `git diff` verifizieren, committen und auf `main` pushen.
   * Git-Tag setzen und pushen: `git tag -a v1.6.2 -m "Shakedown v1.6.2" && git push origin v1.6.2`. *(Status: `v1.6.2` ist bereits auf `7f0ceab` am 2026-12-28 getaggt und gepusht.)*
   * **Verifizierte Release-Läufe (`release.yml`):** `v1.6.0` = Run `52187902499` (`success`, `84c862e` + `2600306`), `v1.6.1` = Run `52201469655` (`success` in `8m24s`, `62edb35` + `8b4ab99`, `Shakedown_1.6.1_x64-setup.exe` `5.18 MB`), `v1.6.2` = Run `52295784920` (`success` in `5m53s`, `de22ada` + `7f0ceab`, `Shakedown_1.6.2_x64-setup.exe` `5.178.843` Bytes + `.sig` `440` Bytes + `latest.json` `1.335` Bytes). Patch Notes werden nach `tauri-action`-Erstellung per `gh release edit vX.Y.Z --title "Shakedown vX.Y.Z" --notes-file ...` gepflegt.
   * **CDragon-Stringtable-Quelle (`apps/dataset/src/arena.ts`):** `fetchArenaStaticSources()` ruft alle 4 CDragon-Quellen parallel und fail-soft mit `AbortSignal.timeout(15_000)` ab: `v1/cherry-augments.json`, `cdragon/arena/en_us.json`, `game/en_us/data/menu/en_us/lol.stringtable.json` und `v1/items.json`, um `1000+`/`2000+`-Kiwi-/Arena-Augments wie `Titan's Resolve` (`1001`) mit Beschreibungen zu versorgen.
   * GitHub Actions (`.github/workflows/release.yml`, `windows-latest`, `timeout-minutes: 45`, `actions/checkout@v4`, `setup-node@v4` Node `22`, `setup-bun@v2` `1.3.6`, `rust-toolchain@stable`, `rust-cache@v2`, `tauri-apps/tauri-action@v0` mit `projectPath: apps/frontend`, `tauriScript: bun run tauri`, `releaseDraft: false`, `generateReleaseNotes: true`, `includeUpdaterJson: true`, `updaterJsonPreferNsis: true`, `retryAttempts: 2`) baut den NSIS-Installer (`bundle.targets: ["nsis"]`, `bundle.windows.nsis.installMode: "currentUser"`, `bundle.windows.nsis.installerIcon: "icons/icon.ico"`, `build.windows.staticVCRuntime: true`, `bundle.createUpdaterArtifacts: true`) und publiziert `latest.json` für `@tauri-apps/plugin-updater`.
3. **Hinweis zur Key-Erzeugung & Rotation (Stage 13B):**
   * Auf Windows-PowerShell wird literal `~/` nicht automatisch expandiert — Keys stets mit explizitem Pfad (z. B. `C:\Users\<user>\.tauri\shakedown.key`) erzeugen und niemals innerhalb des Repositories ablegen (`BUG-032`).
   * Keys mit **leerem Passwort**, die mit `@tauri-apps/cli` `v2.9.3–v2.10.0` (u. a. `2.9.6`) erzeugt wurden, sind unlesbar (Tauri PR `#15022`) und müssen mit `bun --cwd apps/frontend tauri signer generate` (`>= 2.10.1`, aktuell `2.13.1`) neu erzeugt werden (anschließend `plugins.updater.pubkey` in `tauri.conf.json` und `TAURI_SIGNING_PRIVATE_KEY` in GitHub Secrets aktualisieren).
4. **App-Logo- & Desktop-Icon-Workflow (`v1.5.1`, Tauri v2):**
   * `tauri icon` verlangt ein **exakt quadratisches PNG** (empfohlen `1024×1024`). Eine nicht-quadratische Vorlage (z. B. `1754×1646`) lässt sich in Windows PowerShell ohne Zusatztools mit `System.Drawing` (`$IN` / `$OUT`, nicht Bash-Syntax `IN=...`!) skalieren (`[Math]::Min` = transparentes Padding ohne Beschnitt; `[Math]::Max` = zentrierter Crop bei vollflächigem Hintergrund).
   * Danach `bun run --cwd apps/frontend tauri icon "C:\Users\Jakob\Desktop\logo-1024.png"` ausführen (generiert alle `.ico`/`.icns`/`.png` in `apps/frontend/src-tauri/icons/`). Das In-App-Logo liegt in `apps/frontend/src/assets/shakedown-logo.png` (importiert in `App.tsx:56`).
   * Bei Logo-Änderungen immer ein neues Patch-Release taggen (z. B. `v1.5.1` statt den `v1.5.0`-Tag zu überschreiben), sonst erkennt der Tauri-Updater das Update nicht. Hinweis: `git grep "1.4.0"` interpretiert `.` als Regex-Wildcard (`14400`, `natural-compare@1.4.0`); echte Versionszeilen per `grep -nE '"version"|^version =' apps/frontend/package.json apps/frontend/src-tauri/tauri.conf.json apps/frontend/src-tauri/Cargo.toml` prüfen (Root `package.json` bleibt `3.3.1`).
   * **Full `v1.5.2` Icon Pipeline (17 files in `apps/frontend/src-tauri/icons/`):** Centered from `1024×960` transparent RGBA onto `1024×1024` (`Format32bppArgb`) via `bun --cwd apps/frontend tauri icon`: `32x32.png`, `64x64.png`, `128x128.png`, `128x128@2x.png`, `icon.ico`, `icon.icns`, `icon.png`, `StoreLogo.png`, `Square30x30Logo.png`, `Square44x44Logo.png`, `Square71x71Logo.png`, `Square89x89Logo.png`, `Square107x107Logo.png`, `Square142x142Logo.png`, `Square150x150Logo.png`, `Square284x284Logo.png`, `Square310x310Logo.png`.
5. **Standalone `.exe` vs. NSIS Installer & Windows Code-Signing / SmartScreen Matrix:**
   * **Portable `.exe` (`bun tauri build --no-bundle`):** Outputs single `apps/frontend/src-tauri/target/release/Shakedown.exe` (historical `~15.5–15.6 MB`; requires WebView2 on Windows 10/11). Stage 13 switched to NSIS `currentUser` for Tauri v2 auto-updates. Unsigned downloads trigger Windows *Mark of the Web* (`More info → Run anyway` or Properties → `Unblock`); self-signed certs do not help other users without manual Root-CA import.
   * **Software License:** `MIT` (`€0`, inherited from DraftGap; root `LICENSE`). Riot community tool usage is `€0` under Riot Developer Policy.

| Option | Cost | Requirements / Trade-offs |
| :--- | :--- | :--- |
| Unsigned + GitHub Actions build transparency (current) | `€0` | 1× `More info → Run anyway` on initial install (`README.md:62`); subsequent Tauri auto-updates are Minisign-signed and silent |
| SignPath Foundation | `€0` (OV, publisher `SignPath Foundation`) | Public OSI repo, 2FA, >= 1 published release, Code Signing & Privacy Policy in `README.md`, public traction (stars/forks/community), pure CI builds with manual approve; must sign NSIS installer **before** Tauri generates `.sig` & `latest.json`; SmartScreen reputation still builds per release |
| Microsoft Store (MSIX) | `€0` | Microsoft co-signs on delivery — only path to immediate 0-popup launch without reputation build-up |
| Certum Open Source | `~€49/yr` | No popularity gate (ID + OSS repo); SimplySign CI integration is cumbersome |
| Azure Artifact Signing (ex. Trusted Signing) | `~$9.99/mo` | In EU restricted to registered companies/orgs (individuals US/CA only) |
| Classic OV / EV | `$150–300/yr` (OV, hardware token/Cloud HSM since 2023) / `$400+/yr` (EV) | Microsoft abolished immediate EV SmartScreen bypass in 2024 |

## 3.6 Manifest, IPC, Caching & Tooltip Architecture Contracts
- **`apps/frontend/src-tauri/tauri.conf.json`:** `productName: "Shakedown"`, `mainBinaryName: "Shakedown"`, `bundle.category: "DeveloperTool"`, `bundle.copyright: "Copyright © 2026 Shakedown Contributors"`, `bundle.icon: ["icons/32x32.png", "icons/128x128.png", "icons/128x128@2x.png", "icons/icon.icns", "icons/icon.ico"]`, `bundle.windows`: `certificateThumbprint: null`, `digestAlgorithm: "sha256"`, `timestampUrl: ""`; `plugins.updater.endpoints: ["https://github.com/Sicarignus/shakedown-companion/releases/latest/download/latest.json"]`, `plugins.updater.windows.installMode: "passive"`, public Minisign `pubkey` (`dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IEQxNkEwQUU0NDVERkM1MDcKUldRSHhkOUY1QXBxMGJ3cVJ5RkdsdDFJUVlHNFlTbWV5MGZ5alBtZzlMeEJSblZOV1dHcG1Ec3UK`); `app.windows[0]`: `width: 1600`, `height: 850`, `resizable: true`, `fullscreen: false`, `title: "Shakedown"`, `useHttpsScheme: true`; `app.security.csp: null`.
- **`apps/frontend/src-tauri/Cargo.toml`:** `default-run = "shakedown"`, `rust-version = "1.59"`, `license = "MIT"`, `authors = ["Shakedown Contributors"]`, `features.default = ["custom-protocol"]` (do not remove); desktop plugins (`tauri-plugin-window-state`, `tauri-plugin-updater`, `tauri-plugin-process`) under `[target.'cfg(not(any(target_os = "android", target_os = "ios")))'.dependencies]`.
- **Package Scripts:**
  - `apps/frontend/package.json`: `"type": "module"`; scripts `start` (`bun x --bun vite`), `serve` (`bun x --bun vite preview`), `tauri-dev` (`tauri dev`), `format` (`bunx prettier . --write`).
  - `apps/dataset/package.json`: scripts `start` (`bun run src/index.ts`), `test` (`bun test`), `typecheck` (`tsc --noEmit`), `format` (`bunx prettier . --write`).
- **11 Registered Tauri IPC Commands (`apps/frontend/src-tauri/src/main.rs:843-855`):** `get_champ_select_session`, `get_current_summoner`, `get_pickable_champion_ids`, `get_gameflow_session`, `get_eog_stats_block`, `get_match_history` (`?begIndex=0&endIndex=9`), `get_match_details` (`lol-match-history/v1/games/{game_id}`, guard `game_id == 0 -> Null`), `copy_png_to_clipboard`, `save_png_file`, `open_external_url`, `live_client::get_live_game_snapshot`.
- **LCU Error Handling (`fetch_lcu_response`):** `404`/`204` always return `Value::Null`; `403` returns `Value::Null` only for `lol-champ-select/`, `lol-gameflow/`, `lol-lobby/`, `lol-end-of-game/`, `lol-match-history/`; `401` and network errors clear the `lcu_data` mutex for clean reconnect.
- **Pickable / Owned Fallback & Retry Throttle (`main.rs`, `LolClientContext.tsx`, `unowned.ts`):** `get_pickable_champion_ids` falls back from empty/missing `lol-champ-select/v1/pickable-champion-ids` to `lol-champions/v1/owned-champions-minimal` (`id > 0 && (ownership.owned || freeToPlay)`). While `ownedChampions().size === 0` in active Champ Select, `LolClientContext.tsx` throttles `updateUnownedChampions()` retries to `>= 3000 ms` (`lastPickableRetryAt`). `unowned.ts` treats `ownedChampions.size === 0` strictly as no-op (`isUnowned: false`).
- **LCU Polling Rates (`LolClientContext.tsx`):** `InChampSelect: 500 ms`, `MainMenu: 1000 ms`, `NotFound: 2000 ms`, `Disabled: 2000 ms`; fallback match-history reconcile throttled to `>= 20_000 ms`.
- **Native Windows PNG Helpers (`mod win_png` in `main.rs`, off-thread via `spawn_blocking`):**
  - Clipboard (`copy_png_and_dib`): writes 32-bit bottom-up `BI_RGB` `CF_DIB` (`40`-byte header + flipped BGRA rows) **and** registered `"PNG"` format (`RegisterClipboardFormatW`), up to `6×` `OpenClipboard` retry (`15 ms` pause), RAII `ClipboardGuard`.
  - Save dialog (`prompt_save_png`): Win32 `comdlg32::GetSaveFileNameW` (`OpenFileNameW` size asserted `== 152` on `x86_64`, `OFN_OVERWRITEPROMPT | OFN_NOCHANGEDIR | OFN_PATHMUSTEXIST`, `1024` UTF-16 `file_buf`, invalid filename chars → `-`).
- **CORS-Safe Canvas Export (`apps/frontend/src/utils/pngExport.ts`):** `loadRemoteBitmap` runs `fetch(url, { mode: "cors" })` (`3500 ms` timeout) → `Blob` → `createImageBitmap(blob)` (cached in `urlBitmapCache`) + initials fallback in `drawBitmapTile` (`cropInset = 0.04`) so `canvas.toBlob()` never throws `SecurityError`. Browser fallback: `navigator.clipboard.write([new ClipboardItem({ "image/png": blob })])` or `<a download>` + `URL.revokeObjectURL` after `1000 ms`.
- **Dataset Loader, Scraper Storage & Persistence Keys:**
  - `packages/core/src/dataset/dataset-loader.ts`: `timeoutMs = 6000` (fallback `bucket.draftgap.com` gets `timeoutMs * 2 = 12000`), `validateDatasetPayload(json, 1)`.
  - `apps/dataset/src/index.ts` (`resolveOutputDir`): parses `--out <dir>`, `--out=<dir>`, or `env.OUTPUT_DIR` relative to `env.INIT_CWD || process.cwd()`.
  - `apps/dataset/src/storage/storage.ts`: writes `<outputDir>/v${DATASET_VERSION}/${filename}` (`mkdirSync(..., { recursive: true })`, verifies file exists & `size > 0`), enforces `MIN_VALID_CHAMPIONS = 120`.
  - `DraftHistoryContext.tsx`: persists under `DRAFT_HISTORY_STORAGE_KEY = "shakedown-draft-history"` (serialized via `writeQueue` promise chain).
  - `UserContext.tsx:54-76` (`normalizeMinPickratePct`): `VALID_MIN_PICKRATES = new Set([0, 0.5, 1, 2])`; migrates `"auto"`, `-1`, `undefined`, `null`, non-finite/invalid values, and `savedVersion < 2 && rawValue === 0` to `DEFAULT_MIN_PICKRATE_PCT` (`0.5`, since `v5`).
- **Stage-10 Rich Tooltip & Static Game Data Pipeline:**
  - `apps/frontend/src/contexts/TooltipContext.tsx`: SolidJS `<Portal>` host (`fixed z-[9999] top-0 left-0 pointer-events-none`), `variant?: "default" | "rich"` (`max-w-[min(360px,calc(100vw-20px))]`, `rounded-xl bg-[#171A23]`), Popper `strategy: "fixed"`, `offset: [0, 8]`, `preventOverflow` (`padding: 10, altAxis: true, rootBoundary: "viewport"`), `flip` (`padding: 10, rootBoundary: "viewport"`, 8 `fallbackPlacements`), `ResizeObserver` calling `instance.update()`; closes on `window` `blur` and `pointerdown` (capture).
  - `apps/frontend/src/utils/ddragonMarkup.tsx`: token-based parser (no `innerHTML`) — strips `{{...}}`, decodes entities (`&nbsp;/&amp;/&lt;/&gt;/&quot;/&#39;/&apos;`), handles `<br>/<hr>/<li>`, ignores `<stats>/<maintext>` wrappers, maps semantic DDragon tags (`<attention>`, `<passive>`, `<active>`, `<magicdamage>`, `<physicaldamage>`, `<truedamage>`, `<healing>`, `<shield>`, `<speed>`, `<status>`, `<keyword*>`, `<rules>`, `<flavortext>`, `<ornnbonus>`) to Tailwind classes; `splitItemStatsAndBody` separates `<stats>...</stats>` from effect body.
  - `apps/dataset/src/static-game-data.ts`: `normalizeDDragonMarkup` strips `{{...}}`, `<mainText>`, `<lol-uikit-tooltipped-keyword>`, `<font>`, collapses `3+ <br>` to `<br><br>`. `buildAbilityMetaMap` reads clean DDragon `spell.description` (never `spell.tooltip` with `{{ e1 }}`/`{{ totaldamage }}`), pulls CDragon `ammoRechargeTime` (`rechargeBurn`) for charge spells, and drops `"0"`/`"0/0/0"` via `normalizeBurnStat`.
  - `DEFAULT_STAT_SHARDS` (7 shard IDs across 9 slots; real code differs from early Stage-10 prompt): `5001` (`+10-180 Health (based on level)`), `5005` (`+10% Attack Speed`), `5007` (`+8 Ability Haste`), `5008` (`+9 Adaptive Force`), `5010` (`+2.5% Move Speed`, not `+2%`), `5011` (`+65 Health`), `5013` (`+15% Tenacity and Slow Resist`, not `+10%`).
  - `DatasetContext.tsx` IndexedDB query keys: `"v4"` for `static-game-data` and `item-builds` (Stage-10 bump); `"v1"` for `aram`, `aram-item-builds`, `arena`, `arena-item-builds`, `arena-static-data`.
  - Stage-10 pipeline reference (`%TEMP%\shakedown-stage10-out`, `43s` runtime): `static-game-data.json` = `607,606` B (`593.37 kB`; `itemMeta: 413`, `0` missing `from` components; `abilityMeta: 173`, `0` `{{` placeholders; `runeMeta: 69` = `62` tree runes + `7` shard IDs across 9 slots). Kai'Sa Bot (`145`, role `3`, `75,022g`): `#1 MOST_POPULAR` `Kraken → Guinsoo → Terminus` (`28,230g, 49.83% PR, 54.02% WR`), `#2 HIGHEST_WR` `Yun Tal → IE → PD` (`561g, 0.99% PR, 58.65% WR` via `games >= 300`), `#3 ALT_POPULAR` `Kraken → Guinsoo → Nashor` (`13,250g, 23.39% PR, 53.79% WR`), `#4 ALT_STYLE` `Statikk → Guinsoo → Nashor` (`4,479g, 7.91% PR, 55.3% WR`), `#5 ALT_STYLE` `Statikk → Guinsoo → Terminus` (`1,687g, 2.98% PR, 54.24% WR`).
- **Archive Note (`OG_Teil_01.md` Trash-Icon / OP.GG Freeze Prompt):** Transcript contains only the user prompt with no agent answer or root-cause log (OP.GG link was subsequently removed in Stage 12 per `ADR-032`); no speculative fix was recorded.

---

