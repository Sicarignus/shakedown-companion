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

## 1.2 Sacred Invariants (Do-Not-Break-Regeln)

> **ACHTUNG / INVARIANTEN:** Jede der folgenden Regeln ist **nicht verhandelbar**. Zukünftige Refactorings oder Features dürfen keine dieser Invarianten verletzen.

1. **`packages/core` ist schreibgeschützt (`READ-ONLY`):** Sämtliche Arena-Logik, UI-Anpassungen und Scraper-Erweiterungen verbleiben in `apps/frontend` und `apps/dataset`. Keine Änderungen an `packages/core`.
   > **[KONFLIKT – BITTE PRÜFEN]:** Bestehende Doku sagt: *`packages/core` ist schreibgeschützt (`READ-ONLY`), keine Änderungen an `packages/core` (ursprünglich als Schutzregel während der Arena-3v3-Entwicklung definiert).* | Dieser Chat & realer Code-Stand sagen: *Stage 11 (Commit `25f4215`, bereits auf `main` vor Tag `v1.6.2` `7f0ceab` gemergt) hat `packages/core` gezielt für die 51k-Match-Kalibrierung der 5v5-SR-Draft-Engine geändert (`scoring.ts`, `risk-level.ts`, `Config.ts`, `analysis.ts`, `suggestions.ts`, `analysis-view.ts`). Zudem wurden in Stages 6–12 geteilte Build-/Damage-Module (`packages/core/src/builds/*`, `packages/core/src/damage-distribution/*`) angelegt. Während der Entwicklung von `tools/validation/` und des Obsidian-UI-Reworks galt striktes Read-Only auf `packages/core`.* – bitte klären, ob Invariante 1 künftig präzisiert als „`packages/core` ist für Arena-Features, UI-Reworks und `tools/validation/` read-only; Änderungen an der SR-Scoring-Mathematik erfordern Out-of-Sample-Validierung“ gelten soll.
2. **Niemals `ORDER`/`CHAOS` oder $> 3$ Spieler für das Arena-Trio vertrauen:** In Arena haben Teams im Live Client generische Team-Flags, die Gegner einschließen können. Das Arena-Trio darf **ausschließlich** über verifizierte LCU-`subteamId`, deterministische `cellId`-Blöcke ($\lfloor \text{cellId}/3 \rfloor$ bei 18 Spielern) oder verifizierte Rust-Riot-IDs aufgelöst werden — hart gekappt auf maximal `3` Spieler, mit striktem Fail-Safe auf den lokalen Spieler allein bei jeder Mehrdeutigkeit.
3. **Keine synthetischen 3-Item-Kombi-Winrates & kein OP.GG-Zweitscraper:** Lolalytics liefert für Arena ausschließlich `builtItemSet3` (`[Boots, Item 1, Item 2]`). Es werden niemals gefälschte 3-Item-Kombi-Winrates aus `item4` generiert und keine zweite Drittanbieter-Quelle (OP.GG, U.GG, MetaSRC) eingebunden.
4. **Kein Bayesian Shrinkage auf angezeigten SR-Winrates:** Bayesian Shrinkage gilt für Arena-Metriken (Augments, Prismatics, Core Builds, Boots, Situational, Paar-Synergien), **nicht** zur Verfälschung der angezeigten Raw-Winrates in Summoner's Rift. *(Hinweis aus Stage 11: Die interne SR-Draft-Scoring-Engine nutzt weiterhin Empirical-Bayes-Priors `basePriorGames = 180`, `PAIR_RELIABILITY_K_LANE = 500`, `PAIR_RELIABILITY_K_CROSS = 1400` für die 5v5-Logit-Berechnung, während angezeigte Raw-WRs unangetastet bleiben. Ebenso nutzt `apps/dataset/src/item-builds.ts` Bayesian Score $m = 60$ ausschließlich intern zum Ranken des `HIGHEST_WR`-Kandidaten — gespeichert und angezeigt wird stets die echte Raw-Winrate.)*
5. **Natürliche Pickrate-Sortierung der Core Build Paths in ALLEN 3 Modi (+ PNG-Exports):** Core Builds werden in SR, ARAM und Arena strikt nach Pickrate absteigend sortiert. `Best WR` wird **niemals** künstlich auf Zeile 2 gepinnt, sondern markiert das beste qualifizierte Build an seiner natürlichen PR-Position (bzw. `Popular · Best WR` in Zeile 1).
6. **Echte LCU-Draft-Reihenfolge (`cellId` aufsteigend):** Der lokale Spieler sitzt im Live-Champ-Select an seiner tatsächlichen Position (`0`, `1` oder `2`), niemals künstlich auf Index `0` gezwungen. Sämtliche Logik (Synergie, Hover, Lock-In, Bravery) nutzt `localSlotIndex` bzw. `activeSlotIndex`.
7. **Maximal 1 Rahmen-Ebene im UI („Keine Box in einer Box“):** Boots, Augments, Prismatics und Core Builds nutzen jeweils eine äußere Obsidian-Card mit flachen Zeilen (`divide-y` + Hover-Highlight). Situational Items haben **keinen** äußeren Card-Rahmen, sondern liegen als direktes Mini-Card-Grid auf dem Hintergrund.
8. **Bravery-Isolation:** Bravery-Picks (`-3` oder abgeschlossene Picks mit unbekannter/negativer ID) führen immer `isBravery: true` und `championKey: undefined`, werden in Synergien neutral ignoriert (kein `NaN`), bleiben aber in Rust über `puuid`/`summonerId` im Trio erhalten, bis der Gameflow den echten Champion enthüllt.
9. **Idle-Poll-Schutz für manuelle Drafts:** Wiederholte LCU-Polls außerhalb einer aktiven Champ Select (`None`, `Lobby`, `Matchmaking`, `ReadyCheck`), Offline-`catch`-Polls sowie `stopLolClientIntegration()` dürfen manuelle Arena-/ARAM-Picks **niemals** löschen. Nur ein echter Zustandsübergang aus Champ Select / Match räumt auf.
10. **Präzise Smart-Situational-Regel:** Ein Situational-Item wird app-weit (SR, ARAM, Arena) **ausschließlich dann** vor dem Display-Slice ausgeblendet, wenn gilt: `isInCoreBuilds(id) && isBuiltInLiveGame(id)`. Reine Situational-Items, die gebaut wurden, bleiben unten sichtbar; Core-Items oben bleiben immer sichtbar.
11. **Zero Regression auf SR & ARAM:** Arena nutzt ein eigenes `arenaBans`-Signal (lässt SRs 5-Slot-`bans` unangetastet), SR & ARAM bleiben bei 6 angezeigten Situational Items (Arena: 9), und ARAM behält seine Bench-Bar-Client-Reihenfolge bei.
12. **Zero-Sum-Symmetrie & `interactionDamping = 0.8` in der SR-5v5-Engine:** `blueSideOffsetLogit` bleibt exakt `0.00` (empirische Blue-WR = $49{,}70\,\%$ über $N = 51.076$). `interactionDamping = 0.8` darf **nicht** entfernt werden, solange `MATCHUP_COMPONENT_WEIGHT = 1.33` und `SYNERGY_COMPONENT_WEIGHT = 1.13` aktiv sind (sonst +24 % Übersteuerung; siehe Kapitel 4.8 und `BUG-016`).
13. **Zero-Leakage, Holdout-Siegel & Secret-Hygiene in `tools/validation/`:**
    * Jedes gesammelte Match erfüllt strikt `gameStartTimestamp >= manifest.snapshotTimestampMs` (0 Pre-Snapshot-Matches) und `extractMajorMinor(gameVersion) === manifest.patchMajorMinor`.
    * `1-Hop Active Seeding` löst **niemals** Rekursion (`depth=2`) und **niemals** Hops aus `EMERALD IV` aus (Platin-Drift-Guard = `0`).
    * Das Holdout-Set (`20%`, $N = 10.215$) ist hinter `HoldoutGuardError` versiegelt; selbst bei explizitem `--unlock-holdout` in `bonus-analysis` erfolgen **alle** Fits (`pureOptConfig`, `fullOptConfig`, Train-$\gamma_t$, Train-EB-Scaling-Index $k=50$, Train-z-Standardisierung, L2-Comp-Gewichte) zu 100 % ausschließlich auf Train ($N = 30.646$).
    * `RIOT_API_KEY` wird niemals geloggt, gespeichert oder committet (`tools/validation/.gitignore` schließt `.env`, `data/`, `reports/`, `*.sqlite*` aus; Fehlermeldungen laufen durch `redactSecrets`).
14. **Kein externer Riot API Key in der Desktop-App:** Sämtliche Live-Match-Daten (inkl. gekaufter Items, `activePlayer.fullRunes` und `allPlayers[].summonerSpells`) stammen ausschließlich lokal aus LCU und der lokalen Live Client Data API (`https://127.0.0.1:2999/liveclientdata/allgamedata`) mit defensiver `#[serde(default)]` / `Option<...>`-Deserialisierung in Rust.
15. **Strikte Live-Polling-Entkopplung im `Builds`-Tab:** Live-Client-Polls (`itemIds`, `kills`, `gameTime`, `creepScore`) dürfen eine manuell gewählte Runen-Seite (`selectedRunePage`), Summoner-Spell-Kombination (`selectedSummoner`) oder `Alt Max`-Skill-Order (`selectedSkillMaxIndex`) **niemals** zurücksetzen. Seit `v1.5.2` liegt die Auswahl persistent in `DraftContext.buildSelection` (`buildSelection.ts`) mit expliziten manuellen Lock-Flags (`manualRuneSelected`, `manualSummonerSelected`) und `updateView`-Guard in `LolClientContext.tsx` (plus `MAX_TRANSIENT_LIVE_FAILURES = 2` in `live_client.rs`); ein Reset auf Index `0` erfolgt ausschließlich bei echtem Wechsel des primitiven Identity-Keys `${mode}:${championKey ?? "none"}:${role ?? "none"}` (oder explizitem Draft-Reset). Gleichzeitig müssen `equals`-Memos (`modeDetails`, `liveModeState`, `lcuModeMeta`, `allyPicks`, `activeAllyPick`, `displayedTarget`, `resolvedBuild`, `activePlayerRunes` via `areLiveRunesEqual`, `activePlayerSummonerSpellIds` & `activeInventoryIds` via `areNumberArraysEqual`) jede echte Item-, Runen- und Spell-Änderung sofort ohne Tab-Wechsel propagieren (verzögerte Hydration darf nie blockiert werden).
16. **Reine empirische SR-3-Legendary-Builds (`ep=build-itemset`) & Mejai's-Ausschluss (`3041`):** SR-Core-Builds dürfen **niemals** durch künstliche AP-/Tank-/Defense-Synthese-Heuristiken zensiert werden. Sobald `ep=build-itemset` (`itemSet3..5`) ausreichend Daten liefert (`>= minPathGames`), dient es als alleinige Quelle in exakter Kaufreihenfolge; Mejai's Soulstealer (`3041`) bleibt in allen Core-Build-Pfaden ausgeschlossen, und es greifen ausschließlich die 6 echten Riot-Shop-`MUTUAL_EXCLUSION_GROUPS` (`lifeline`, `armor_pen`, `blight`, `tear`, `hydra`, `immolate`).
17. **Einheitliche Low-Sample-Schwelle `LOW_SAMPLE_PATCH_GAMES_THRESHOLD = 1000`:** Definiert als Single Source of Truth in `packages/core/src/builds/itemBuilds.ts` und konsumiert von `apps/dataset/src/item-builds.ts` (`STABILIZE_MIN_PATCH_GAMES`), `resolveRoleBuild`, `stabilize.ts`, `aramBench.ts`, `AramDraftView.tsx`, `SrAllRandomView.tsx`, `BuildsView.tsx` und `FAQDialog.tsx`. Keine magischen `600`-Literale mehr einführen.
18. **Signierte Auto-Updates, Minisign-Key-Hygiene & Tauri-v2-Alignment:** Der private Minisign-Signierschlüssel (`shakedown.key`) darf **niemals** gelesen, geloggt, committet oder in Vite-Bundles (`envPrefix` ohne `TAURI_`) exponiert werden; `TAURI_SIGNING_PRIVATE_KEY*` existiert ausschließlich in GitHub Actions Secrets. `@tauri-apps/cli` und die Rust-Crates (`tauri`, `tauri-build`, `tauri-utils`) bleiben im v2-Release-Zug aligned (`>= 2.10.0`), um `__TAURI_BUNDLE_TYPE`-Fehler, `STATIC_VCRUNTIME`-Deprecations und den Empty-Password-Signer-Bug (PR `#15022`) auszuschließen.
19. **Keine `mega`-Endpoints für Classic ARAM (`queue=450`):** `a1.lolalytics.com/mega/?ep=build-team` und `ep=build-itemset` ignorieren `queue=450` stillschweigend (auch bei `lane=all`) und liefern Ranked-SR-Daten zurück. ARAM wird ausschließlich aus genau 1 Request pro Champion gegen `https://lolalytics.com/lol/<slug>/aram/build/?tier=emerald_plus&region=all&patch=<patch>` (`patch=30` für 30D) im `<script type="qwik/json">` (`requireEnemy: false`) gewonnen; `aram-dataset.json` erhält **kein** `removeRankBias(...)`.
20. **Strikte Mode-Allowlist, exakte Client-Reihenfolge, Post-Game-Isolation & EOG-only ARAM-History:**
    * Unbekannte positive `queueId`s und rotierende `gameMode`-Strings dürfen niemals über Map-Fallbacks (`11`/`12`) fälschlich in SR/ARAM landen (`2400` Mayhem / `KIWI`, `480` Swiftplay, `490` Quickplay, `830..=899`, `900`/`1900`, `1400`, `2300`, TFT bleiben strikt `unsupported`).
    * In `myTeam` und `benchChampions` bleibt die exakte LCU-Client-Reihenfolge (links → rechts, keine Umsortierung der Bank) in Rust (`normalize_champ_select_session`) und Frontend erhalten.
    * SR-Rollenzuweisung (`setSlotRole`, `DraftAnalysisContext`, `loadingRoleSync.ts`, `matchPhase.ts`) wird bei `effectiveMode() !== "sr"` oder `draftOriginMode === "aram"` strikt blockiert; nach Spielende/Dodge/Moduswechsel greift der 3-fache Reset (`shouldClearDraftOnGameflowTransition` + `draftOriginMode` + harte Guards).
    * Im `aram`-Modus und `unsupported`-Modus erfolgen **niemals** LCU-Match-History-Polls (`shouldReconcileHistory`, `getMatchHistory()`, `getMatchDetails()`); ARAM Win/Loss wird ausschließlich lokal aus `getEogStatsBlock()` aufgelöst. Im `unsupported`-Modus ist `saveAutoDraft` gesperrt.
21. **ARAM-Skill-Order-Isolation & Fail-Soft-Dataset-Start:** ARAM-Skill-Orders dürfen **niemals** in `staticGameData.skillOrders` gemischt werden (sonst leaken sie über `Object.values(orders).find(Boolean)` in SR); `ChampionBuildsView` nutzt im ARAM-Modus `disableStaticSkillFallback`. Fehler oder `404` bei `v5/aram-*.json` dürfen SR `isLoaded()` / `isError()` niemals blockieren.

## Modul-Routing-Tabelle

| Datei | Größe (KB) | Enthaltene Themen & Schlüsselbegriffe | Wann lesen? |
| :--- | ---: | :--- | :--- |
| `01_META_OVERVIEW_INVARIANTEN.md` | 49.80 KB | Präambel, KI-Briefing, Metadaten, Changelog (`v1.0.0`–`v1.6.11`), Workflow, 21 Sacred Invariants + §1.3 Domain/Policy | Historischer Kontext, Versionsstand, Release-/Branch-Herkunft |
| `02_ARCHITEKTUR_BUILD.md` | 63.98 KB | Tech-Stack, Dateibaum, Datenflüsse, Setup/Build/Tests, `.env`, Queue-1750-Diagnose, Release-/Dataset-/Updater-Pipeline | Neue Dateien, IPC/LCU/Tauri, Build, CI, Signing, Env |
| `03_MATHEMATIK_ALGORITHMEN.md` | 96.95 KB | Glossar, Bayesian Shrinkage, Arena Boot-/Anvil-Strip & Trio-Synergie, 30D-Blend, Queue-1750, SR-Stage-11 (`N=51.076`), `tools/validation/`, `ep=build-itemset`, Skill-Anomalien, ARAM Benchmaxxing | Formeln, Scoring, Builds, Runen, Matching, Scraping |
| `04_FEATURES.md` | 22.75 KB | Vollständiger Feature-Katalog (Ist-Zustand `#1–#49`), Status-Tags, Dateien & Edge Cases | Feature-Checks, Scope-Klärung, Duplikate vermeiden |
| `05_ADRS_DESIGN.md` | 52.89 KB | `ADR-001`–`ADR-072`: Entscheidungen, Begründungen & verworfene Alternativen | Vor Architektur-, Datenquellen-, UI-/Scoring-Entscheidungen |
| `06_BUG_GRAVEYARD.md` | 41.92 KB | `BUG-001`–`BUG-077`: Symptom, Root Cause, Fix & Regressionsschutz | Debugging (LCU, Live-Client, Reaktivität, Datasets, Tauri) |
| `07_UI_TEST_ROADMAP_SCHEMAS.md` | 55.67 KB | Obsidian-Tokens, Layouts, UI-Zustandsmatrix, Tests, Grenzen, Roadmap & JSON-/SQLite-Schemata (`11.1–11.9`) | UI/CSS/Canvas, Tests, Limits, offene Tasks, Payloads |

<!-- AUTO-INDEX:START -->
## Auto-generierter Detail-Index (7 Module, 383.96 KB gesamt)
*(Automatisch via `python scripts/rebuild_blueprint_index.py` — nicht manuell editieren.)*

### Modulgrößen & Abschnitte (`##` + eigenständige `#`, 46)
**`01_META_OVERVIEW_INVARIANTEN.md`** (49.80 KB):
- L14 `##` 0.1 Projekt-Metadaten
- L29 `##` 0.2 Changelog-Tabelle
- L69 `##` 1.1 Zweck, Kernproblem & End-to-End-Workflow
- L87 `##` 1.2 Sacred Invariants (Do-Not-Break-Regeln)
- L122 `##` 1.3 Domain, Policy & External API Constraints
**`02_ARCHITEKTUR_BUILD.md`** (63.98 KB):
- L3 `##` 2.1 Vollständiger Tech-Stack
- L61 `##` 2.2 Projektstruktur (Ordner & Schlüsseldateien)
- L245 `##` 2.3 Systemarchitektur & Datenflüsse
- L335 `##` 3.1 Voraussetzungen (Leerer Rechner)
- L347 `##` 3.2 Lokales Setup, Entwicklung & Tests
- L413 `##` 3.3 Environment-Variablen (`.env`-Schema)
- L429 `##` 3.4 Live-LCU-Diagnoseskript (Queue-1750-Debugging)
- L452 `##` 3.5 Zweistufiger Release-, Dataset- & Auto-Updater-Prozess
- L498 `##` 3.6 Manifest, IPC, Caching & Tooltip Architecture Contracts
**`03_MATHEMATIK_ALGORITHMEN.md`** (96.95 KB):
- L3 `##` 4.1 Variablen- und Einheiten-Glossar
- L22 `##` 4.2 Bayesian Shrinkage für Arena-Metriken
- L59 `##` 4.3 Arena Core-Build-Aggregation (Boot- & Anvil-Stripping)
- L102 `##` 4.4 Arena Trio-Synergie & `Best Pick` (`computeArenaTrioSynergyScore`)
- L146 `##` 4.5 Automatischer 30-Tage-Build-Blend (`resolveArenaBuild` & `blendArenaBuildSnapshots`)
- L168 `##` 4.6 Deterministische Queue-1750-Trio-Auflösung (`selectArenaLocalSubteam`)
- L185 `##` 4.7 Hover-/Lock-/Bravery-Prioritätsautomat & Smart-Situational-Filter
- L205 `##` 4.8 Kalibrierte 5v5 SR Draft-Engine & Game-Length-Kurve (Stage 11, Validiert auf $N = 51.076$)
- L315 `##` 4.9 Validierungs-Methodik, 1-Hop Active Seeding & Bonus-Analysen A–D (`tools/validation/`)
- L404 `##` 4.10 Empirische SR/ARAM Item-Builds, Runen, Summoners & Skill-Anomalien (Stages 4A–12)
- L471 `##` 4.11 Lokale Match-Phasen-Erkennung, Live-Spell-Mapping, Runen-Matching & Unabhängige Rollen-Anteile
- L515 `##` 4.12 Classic ARAM Pipeline, Benchmaxxing-Mathematik, SR All Random Hybrid & Custom-Game-Allowlist (`v1.5.0`)
- L569 `##` 4.13 Persistente `buildSelection`-Zustandsmaschine & Draft-History-Archiv-Mathematik (`v1.5.2` / `v1.5.4`)
- L602 `##` 4.14 Einheitliche Scaling Curve (`scalingCurve.ts`) & 50%-Breakpoint-Interpolation (`v1.6.0`+)
**`04_FEATURES.md`** (22.75 KB):
- L1 `#` 5. Feature-Katalog (Ist-Zustand)
**`05_ADRS_DESIGN.md`** (52.89 KB):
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
