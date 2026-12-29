# 6. Design Choices & Architectural Decision Records (ADRs)

### ADR-001: Frozen SR Core Math & Mode Isolation in `packages/core`
* **Context:** Non-SR features (Arena 3v3, Classic ARAM), Obsidian UI reworks, and `tools/validation/` required new data structures, filters, and sorting logic without risking regressions in the SR-5v5 draft engine.
* **Decision (Binding Freeze — Sacred Invariant #1):** The empirically calibrated SR-5v5 draft scoring, calibration, and risk math inside `packages/core` (Stage-11 weights, priors, `scoring.ts`, `calibration.ts`, `analysis.ts`, `risk-level.ts`, `analysis-view.ts`) is **FROZEN / READ-ONLY** — never alter these formulas, weights, or thresholds unless the user explicitly authorizes a recalibration or mathematically proven bugfix. Non-SR modes (Arena, ARAM) remain isolated in `apps/frontend` and `apps/dataset` and must never leak into or modify SR scoring in `packages/core`. Non-math utility/history/schema changes in `packages/core` require explicit task scope and must pass all core unit tests.
* **Historical Exception:** The Stage-11 calibration (Commit `25f4215`, merged into `main` prior to tag `v1.6.2` `7f0ceab`, validated on $N = 51.076$ matches) was the **only** deliberate, validated exception modifying the SR-5v5 scoring math (alongside shared non-scoring build/damage modules added in Stages 6–12: `packages/core/src/builds/*`, `packages/core/src/damage-distribution/*`). Effective immediately, the freeze applies strictly.
* **Rejected Alternative:** Allowing ad-hoc Arena/ARAM/UI logic or unvalidated tweaks inside `packages/core` SR scoring — rejected to guarantee zero regression risk to the empirically calibrated SR-5v5 model.

### ADR-002: Kein Bayesian Shrinkage auf angezeigten SR-Winrates
* **Kontext:** Arena nutzt Bayesian Shrinkage ($m=80/120$) gegen RNG-Outlier.
* **Entscheidung:** SR-Winrates bleiben ungeschrumpft (Raw WR).
* **Verworfene Alternative:** Globales Shrinkage in SR — verworfen, da Spieler in SR exakte Raw-Statistiken erwarten und große Sample-Sizes vorliegen.
* **Quantified Sion-Jungle Example (`OG_Teil_07.md`):** At mean core WR `58.0%` and `m = 80`, shrinkage damps a `20`-game Lethality outlier (`70.0% -> 60.4%`) but also flattens a genuine OTP path (`80g, 64.0% -> 61.0%`; standard Tank `250g, 61.5% -> 60.7%`), hiding new patch tech. Meanwhile, the real SR `Highest WR` issue — high-sample **snowball/win-more items** (Mejai's, Hubris, Rabadon 2nd with hundreds–thousands of games, `70%+ WR` from buying at `6/0`) — is not solved by shrinkage at all.

### ADR-003: Kein OP.GG-Zweitscraper & keine synthetischen 3-Item-Cores
* **Kontext:** Lolalytics Arena liefert in `builtItemSet3` nur `[Boots, Item 1, Item 2]`. Nach Boot-Stripping bleiben 2 Items.
* **Entscheidung:** Ehrliche 2-Item-Cores (boot- & anvilfrei, über Boots aggregiert) + Erhöhung der Arena-Situational-Items von 6 auf **9** (3×3-Grid, 18er-Pool).
* **Verworfene Alternativen:**
  1. *OP.GG als Zweitquelle für `coreBuilds`:* Vom Nutzer explizit abgelehnt (Cloudflare-/Wartungsrisiko, keine zweite Scraping-Abhängigkeit gewünscht).
  2. *Global beliebtestes `item4` an 2-Item-Cores anhängen:* Verworfen, da es unterschiedliche Archetypen (z. B. Crit vs. Lethality bei Jayce) vermischt und falsche Kombi-Winrates vortäuscht.

### ADR-004: Natürliche PR-Sortierung mit `Best WR` an PR-Position in allen 3 Modi
* **Kontext:** SR/ARAM pinnten `Best WR` früher künstlich auf Zeile 2, während Arena nach PR sortierte.
* **Entscheidung:** Einheitliche strikte PR-Sortierung in SR, ARAM, Arena und PNG-Exports (`coreBuildSort.ts`); `Best WR` sitzt an seiner natürlichen PR-Position (bzw. `Popular · Best WR` in Zeile 1).
* **Verworfene Alternative:** `Best WR` in Arena ebenfalls auf Zeile 2 pinnen — vom Nutzer explizit abgelehnt, da die natürliche PR-Position intuitiver ist.

### ADR-005: 3-Tab-Arena-Struktur wie SR (`Draft | Builds | History`)
* **Kontext:** Zwischenzeitlich wurde ein 2-Tab-ARAM-Split-View (Tierlist + Build nebeneinander) getestet.
* **Entscheidung:** Klare Trennung in `Draft | Builds | History` wie in SR, mit Auto-Switch zu `Draft` in Champ Select und `Builds` ab Loading/In-Game.
* **Verworfene Alternative:** 2-Tab-Split-View — verworfen, weil während der stressigen Champ Select nur Draft-/Synergie-Infos im Fokus stehen sollen.

### ADR-006: Einheitliches 1-Rahmen-UI & Kaufreihenfolge `Boots → Prismatics → Core → Situational`
* **Kontext:** Arena hatte doppelte Rahmen („Box in einer Box“) und Boots unterhalb von Core Builds.
* **Entscheidung:** Maximal 1 Rahmen-Ebene (flache `divide-y`-Zeilen in Cards; Situational ohne äußeren Rahmen). Rechte Spalte: `Boots → Prismatics → Core → Situational` (entspricht SR/ARAM + Arena-Runden 2/3/4+). Skill Order links unter Augments.
* **Verworfene Alternative:** Einzel-Pillen pro Boot/Augment und Boots am unteren Rand — verworfen wegen visueller Unruhe und Inkonsistenz zu SR/ARAM.

### ADR-007: Deterministische 3er-Block-`cellId`-Gruppierung statt `ORDER`/`CHAOS`
* **Kontext:** Queue `1750` liefert 18 Spieler in `myTeam` mit `team: 1` und `subteamId: undefined`.
* **Entscheidung:** `Math.floor(cellId / 3)` bei 18 Spielern (`15, 16, 17`), `Math.floor(cellId / 2)` bei 16 Spielern, strikter Solo-Fail-Safe bei unbekannter Größe.
* **Verworfene Alternative:** `ORDER`/`CHAOS`-Matching im Live Client — verworfen, da es Gegner ins eigene Trio mischt.

### ADR-008: Klickbarer Header-Status-Button synchron zum Settings-Toggle
* **Entscheidung:** `Connected` / `Not connected` im Header toggelt per Klick direkt `disableLeagueClientIntegration` (roter Zustand `Integration disabled`) und entsperrt sofort den Mode-Switch.

### ADR-009: Präziser Smart-Situational-Filter (`Core && Built`)
* **Entscheidung:** Ein Item verschwindet nur dann aus Situational Items, wenn es **sowohl** in den angezeigten Core Build Paths steht **als auch** live gebaut wurde.
* **Verworfene Alternative:** Alle gebauten Items aus Situational entfernen — verworfen, weil gebaute reine Situational-Items unten als bestätigt sichtbar bleiben sollen.

### ADR-010: Neutrale `Pick 1–3`-Labels im manuellen Modus vs. echte `cellId`-Position live
* **Entscheidung:** Live-Champ-Select zeigt echte `cellId`-Order mit `YOU`-Badge; der manuelle Modus zeigt neutrale `Pick 1 / Pick 2 / Pick 3`-Slots ohne `Picking`-Pill und berechnet Synergie immer gegen `index !== activeSlotIndex`.

### ADR-011: Kontextabhängige Sortierung (ohne `1st%`, `Avg`, `A–Z`)
* **Entscheidung:** Ohne Mates nur `Top-3 WR`; mit $\ge 1$ Mate `Best Pick | Synergy | Top-3 WR` inkl. Tooltips. `1st%` und `Avg` bleiben in jeder Zeile sichtbar (kein Datenverlust).

### ADR-012: Entfernung von Augment-`Δ`-Sort-Button & `+X.X%`-Delta-Spalte
* **Entscheidung:** Da `adjustedWr - baseWr` für denselben Champion streng monoton zu `adjustedWr` ist, war `Sort by Δ` mathematisch identisch zu `WR`. Sowohl der `Δ`-Button (`WR | PR`) als auch die mittlere `+X.X%`-Spalte wurden entfernt.

### ADR-013: Einheitliches kalibriertes SR-Modell ohne Presets & Custom-Slider (Stage 11)
* **Kontext:** Die 51k-Match-Validierung zeigte, dass `meta` signifikant schlechter war als `balanced` ($p = 0.0035$ Holdout) und manuelle Erhöhungen von `pickrateRefPct` / `metaPresenceBonus` den Log-Loss streng monoton verschlechtern.
* **Entscheidung:** Ersatz aller Presets (`meta`, `balanced`, `pocket`, `custom`) und Entfernung von `CurveTuner.tsx` durch ein einziges kanonisches `CALIBRATED_DRAFT_PARAMS`-Modell (Stage 11: `CURRENT_CONFIG_VERSION = 4`; aktueller `main`-Stand seit Stage 12 `8310617` / `v1.6.2`: **`CURRENT_CONFIG_VERSION = 5`**, `DEFAULT_MIN_PICKRATE_PCT = 0.5`, `riotApiKey` entfernt).
* **Verworfene Alternative:** Beibehaltung manueller Kalibrierungs-Slider — verworfen, da Nutzer damit eine auf `0.28–0.43 pp` ECE geeichte Engine versehentlich verschlechtern könnten.

### ADR-014: Konservative Temperatur `1.00` & Beibehaltung von `interactionDamping = 0.8`
* **Kontext:** `shadow_pure_prediction_opt` fand $T = 1.0934$ auf Train, zeigte aber auf Validation bereits Slope `0.9376` (Holdout `0.9060`).
* **Entscheidung:** Rundung auf `GLOBAL_LOGIT_TEMPERATURE = 1.00` ($1.0934 \times 0.9376 \approx 1.025$, ohne Holdout-Retuning) unter Beibehaltung von `interactionDamping = 0.8` neben `1.33 / 1.13`.
* **Verworfene Alternative:** Weglassen von `interactionDamping = 0.8` — verworfen, da `ShadowEvaluator` die Gewichte exakt *mit* `0.8` optimierte (ohne `0.8` lägen Matchups/Synergien $+24\,\%$ über dem Optimum).

### ADR-015: Option A (UX-Safe) Empfehlungs-Heuristiken & `blindPickRiskWeight = 0.35`
* **Kontext:** Reines statistisches Optimum (`pure_opt`: alle Heuristiken `0`) erzielt `0.68523` Holdout-Log-Loss, `full_opt` (`0.25%` / `-3.00 ELO` / `+0.25`) erzielt nahezu identische `0.68534`.
* **Entscheidung:** Option A (`pickrateRefPct = 0.25%`, `lowPickratePenalty = 3.0`, `metaPresenceBonus = 0.25`) schützt Champ-Select-Empfehlungen vor `< 0.2%`-PR-Ausreißern bei minimalem Log-Loss-Tradeoff (`+0.0001`). `blindPickRiskWeight` bleibt unverändert auf `0.35` (echter `balanced`-Wert auf `main`, da in fertigen 5v5-Matches nicht prüfbar).

### ADR-016: Always-On `30D Stabilize` (`blend30DaysBase = true`) mit passiven Badges
* **Kontext:** `blend30DaysBase = true` verbessert Log-Loss hochsignifikant auf Val (`-0.00034`) und Holdout (`-0.00040`, $p = 0.0005$) und greift ohnehin nur unter `< 1.000` Patch-Spielen.
* **Entscheidung:** `blend30DaysBase` fest auf `true` gesperrt; `LowSampleStabilizeBanner.tsx` und Header-Toggle entfernt; passive `30D Blend`/`30D DATA`-Badges für Transparenz beibehalten.

### ADR-017: Keine 5-Mann-Teamkompositions-Features in der SR-Winrate-Formel
* **Kontext:** 11 objektive 5-Mann-Features (Full-AD/AP vs. Tanks, fehlende Frontline, Range, CC, Healing, Scaling) wurden per L2-Residual-Regression getestet.
* **Entscheidung:** Nicht in die Winrate-Formel aufnehmen; bestehende UI-Callouts bleiben rein informativ.
* **Begründung:** Alle 11 Features waren einzeln und kombiniert reines Rauschen (Val $p = 0.3813$, Holdout $p = 0.8171$), da die 25 Matchups + 20 Synergien diese Effekte implizit abbilden.

### ADR-018: Kalibrierte Game-Length-Kurve ($\gamma_t$) mit $\alpha_t = 0, \beta_t = 1$
* **Kontext:** Modul B zeigte, dass `computeSmoothedScalingCurve` im Early- (`0–20m`, Slope `3.23–3.31`) und Late-Game (`35+m`) stark unterdimensioniert war.
* **Entscheidung:** Anwendung von `SCALING_BUCKET_GAMMA = [4.6, 3.319, 0.327, 2.63, 2.844]` im Logit-Raum bei fixer Null-Symmetrie ($\alpha_t = 0$) und neutraler Verankerung ($\beta_t = 1$).
* **Verworfene Alternative:** Übernahme des empirischen Late-Game-$\beta_t \approx 0.4$ — verworfen, weil es bei neutralem Scaling im UI-Graphen fälschlich wie gegnerisches Outscaling aussähe.

### ADR-019: Strikte Isolation von `tools/validation/` & Bun-native Zero-Dependency-Architektur
* **Kontext:** Die Out-of-Sample-Validierung durfte weder `packages/core`, `apps/`, Root-Manifests noch Lockfiles verändern.
* **Entscheidung:** Komplett isoliertes Paket `@shakedown/validation` unter `tools/validation/` (eigene `package.json`, `tsconfig.json`, `.gitignore`, `.env.example`), 0 externe Dependencies (nur `bun:sqlite`, `fetch`, `Bun.CryptoHasher`, `Bun.file`/`Bun.write`, `bun:test`), direkter Read-Only-Import über `src/core-bridge.ts` + paritätsgeprüfter `ShadowEvaluator` (`< 1e-12`).
* **Verworfene Alternative:** Integration ins Root-Workspace oder native Node-SQLite-Addons — verworfen wegen Lockfile-Drift und Plattform-Problemen unter Windows.

### ADR-020: Begrenztes 1-Hop Active Seeding (`depth=1`) mit Platin-Drift-Guard
* **Kontext:** Reines `depth=0`-League-V4-Sampling traf im Live-Betrieb auf sehr viele geparkte/inaktive Accounts ohne Post-Snapshot-Matches (`18.391` `depth=0`-Seeds → nur `1.947` aktiv = `10,6 %`).
* **Entscheidung:** Aus akzeptierten Matches aktiver `depth=0`-Seeds werden die 9 anderen Teilnehmer als `depth=1`-Seeds eingereiht (`maxPerHopSeed = 2`, `INSERT OR IGNORE`, **strikt ohne** `depth=2`-Rekursion und **strikt ohne** Hops aus `EMERALD IV`). Ergebnis: `25.278 / 29.805` `depth=1`-Seeds aktiv (`84,8 %`), `EMERALD IV depth=1 = 0`.
* **Verworfene Alternative:** Unbegrenztes Graph-Crawling über Match-Teilnehmer — verworfen wegen Schneeball-/ELO-Cluster-Bias und Platin-Drift.

### ADR-021: Strikte Train-Fit/Read-Only-Eval-Trennung & zweistufiger `HoldoutGuardError` für `--unlock-holdout`
* **Kontext:** Die Erweiterung `bonus-analysis` musste anfangs das Holdout strikt sperren, später aber eine einmalige read-only Holdout-Bestätigung ohne jegliche Re-Optimierung ermöglichen.
* **Entscheidung:** Refactoring in `fitModuleBOnTrain` / `evaluateModuleBOnSplit` und `fitModuleCOnTrain` / `evaluateModuleCOnSplit`. Standard bleibt `unlockHoldout: false` (wirft bei entsperrtem Split); `unlockHoldout: true` auf einem versiegelten Split wirft `HoldoutGuardError`. Nur wenn beide Flags wahr sind, wird `holdoutConfirmation` einmalig berechnet — beweisbar bit-identische Train-Fits selbst bei mutiertem Holdout.
* **Verworfene Alternative:** Separates Holdout-Skript mit kopierter Logik — verworfen wegen Drift-Risiko zwischen Val- und Holdout-Auswertung.

### ADR-022: Additive Shapley-Slot-Zerlegung (Modul D) & Einmal-Cache für Riot Data Dragon
* **Kontext:** Für die Champ-Select-Validierung einzelner Rollen (Modul D) müssen Matchup-/Synergie-Paare ohne Doppelzählung einem Slot zugeordnet werden; Modul C benötigt echte `tags` & `attackrange` statt geratener Werte.
* **Entscheidung:** Exakte additive Shapley-Aufteilung (`direct lane = 1.0`, `cross = 0.5`, `duo = 0.5`, `base = 1.0`, $\sum_r \text{slotDiff}_r = z_{\text{total}} - \alpha_{\text{blue}}$, Fehler $\le 4.44 \times 10^{-16}$) sowie Einmal-Caching von Data Dragon `16.24.1` (`173` Champions) unter `data/<run-id>/ddragon-champions.json` mit nicht-persistiertem Offline-Fallback für Unit-Tests.

### ADR-023: Non-destruktive SQLite-Migration & `MIN_MATCH_DURATION_SECONDS = 600`
* **Kontext:** Bestehende Live-Datenbank `data/patch-16-24/matches.sqlite` musste ohne Datenverlust um `depth`/`seed_depth` erweitert werden; zudem schloss Commit `cdc0138` frühe 5–10-Minuten-Sonderfälle aus.
* **Entscheidung:** `PRAGMA table_info(...)` prüft vor `ALTER TABLE`; Altzeilen behalten `DEFAULT 0`. `MIN_MATCH_DURATION_SECONDS` wurde in `tools/validation/src/config.ts` (`cdc0138`) von initial `300` auf `600` verschärft (`short_duration`: `1.548` verworfene Matches).

### ADR-024: Tab-Reihenfolge `Draft · Builds · Analysis · History`
* **Kontext:** Nach dem Lock-In in Champ Select bleiben nur 20–30 s zum Einstellen von Runen & Summoner Spells, während die 5v5-`Analysis` entspannt im Loading Screen geprüft wird.
* **Entscheidung:** Umstellung von `Draft · Analysis · Builds · History` auf `Draft · Builds · Analysis · History` (Desktop-Header & mobile Bottom-Nav). Links liegen die beiden zeitkritischen Live-Tabs, rechts die beiden Auswertungs-Tabs.

### ADR-025: Fullscreen-Maximalbreiten & Bans direkt unter Pick 5
* **Kontext:** Auf 1920×1080/1440p+ dehnte sich die `Draft`-Tabelle extrem breit aus (schwarzes Loch zwischen Champion-Namen und Zahlen), und `mt-auto` isolierte die Bans am unteren Fensterrand.
* **Entscheidung:** Zentrierte Maximalbreite `max-w-[1060px] mx-auto w-full` für Toolbar + Tabelle im `Draft`-Tab sowie Platzierung von `BanRow` direkt unter Pick 5 (`mt-3 pt-3 border-t border-white/[0.06]`).

### ADR-026: Native Canvas-2D-PNG-Exports & einheitliche Icon-Buttons (`PngActionButtons.tsx`)
* **Kontext:** Alte Text-Buttons (`Copy PNG`, `Save PNG`) nahmen unnötig Platz ein; `draftCardCanvas.ts` hatte veraltetes Styling ohne echte Power Curve, und `Builds` besaß keinen Discord-Export.
* **Entscheidung:** Einheitliche kompakte Icon-Buttons (`CopyPngButton` mit 1,5s-Emerald-`✓` + `SavePngButton`) ohne externe Screenshot-Libraries; native 2× HiDPI Canvas-2D-Renderer (`draftCardCanvas.ts` mit 2-farbiger Power Curve & `buildCardCanvas.ts` für 1-Klick-Discord-Sharing).

### ADR-027: Lokale Live-Runen & Summoner Spells via `127.0.0.1:2999` (ohne Riot API Key)
* **Kontext:** Spieler, die Off-Meta-Runen/-Spells spielen, sahen In-Game fälschlich die #1-Empfehlung (z. B. Electrocute statt Phase Rush).
* **Entscheidung:** Auslesen von `activePlayer.fullRunes` und `allPlayers[].summonerSpells` direkt aus der bereits genutzten lokalen Live Client Data API (`127.0.0.1:2999/liveclientdata/allgamedata`) mit sprachunabhängigem `rawDisplayName`-Mapping (funktioniert auch bei deutschen Clients, z. B. „Blitz“ → `SummonerFlash` → ID `4`).

### ADR-028: Balanciertes `5 / 7`-In-Game-2-Spalten-Grid bei eingeklappten Runen (`v1.4.1`)
* **Kontext:** Im In-Game-Modus lief der `Builds`-Tab auf 1080p vertikal über, weil `Runes & Spells` + `Skill Order` über allen Items gestapelt wurden und die Top-Bar zweizeilig umbrach.
* **Entscheidung:** Einzeilige `lg:flex-nowrap`-Steuerleiste und balanciertes `5 / 7`-Grid (`max-w-[1360px]`) auch bei `runesExpanded === false` (`Runes-Chip → Skill Order → Starter/Boots` links; `Core → Situational` rechts), das unter `< 1024px` automatisch auf `grid-cols-1` umbricht.

### ADR-029: Empirische SR-3-Legendary-Builds via Lolalytics `ep=build-itemset` (Stage 7B)
* **Kontext:** `builtBootSet3` + slot-basierte Heuristiken verschluckten reale empirische 3-Item-Kombis (z. B. Malzahars `Blackfire Torch → Rylai's → Liandry's`).
* **Entscheidung:** Direkter Abruf von `ep=build-itemset` (`itemSet3..5`) mit Aggregation in exakter Kaufreihenfolge, Ausschluss von Mejai's (`3041`) und Beschränkung auf echte Riot-Shop-`MUTUAL_EXCLUSION_GROUPS` (`lifeline`, `armor_pen`, `blight`, `tear`, `hydra`, `immolate`).
* **Verworfene Alternative:** Künstliche „pure-AP / pure-defense“-Pairing-Guards — verworfen, weil sie echte Hybrid-Builds wie AP+HP zensierten.
* **Additional Rejected Stage-7/8 Fallbacks (`OG_Teil_04.md`):**
  - *Glass-Cannon / Pure-AP Slot-3 synthesis guard:* rejected as symptom patching (same global `item3` multiplication error hit Lethality vs. On-Hit Varus, AD vs. AP Shaco, Tank vs. AP Shyvana); fixed at root via empirical `ep=build-itemset`.
  - *Force >= 1 `ALT_STYLE` build blindly:* rejected because on mandatory-1st-item champs (Irelia BotRK, Ezreal Trinity, Rumble Liandry's) it would inject `0.2%` troll builds into Top 5.
  - *`ALT` / `ALT STYLE` text labels (Stage 8 Option A):* rejected as too similar; replaced by minimal `#N` rank badges alongside `Popular` / `Best WR`.

### ADR-030: Bayesian Prior `60` & `(≥1% PR || ≥300 Games)` für SR-`HIGHEST_WR` (Stages 7–10)
* **Kontext:** Ein zu schwacher Prior (`35`) ließ `0.4%`/40g-Ausreißer gewinnen; eine starre `>= 1%`-PR-Hürde sperrte dagegen auf extrem populären Champions valide High-Sample-Builds aus (z. B. Kai'Sa `0.994%` / 555g / `58.9%` WR).
* **Entscheidung:** Bayesian Prior `60`, tiered `minHighestWrGames` (`15/20/30`), `(rawWeight >= 0.01 || games >= 300)` und strikte Pflicht `round4(winrate) > round4(mostPopular.winrate)`.
* **Rejected Threshold Alternatives (`OG_Teil_04.md`, `OG_Teil_05.md`):**
  - *`BAYESIAN_PRIOR_GAMES = 35` (too soft):* let `0.4% / 40g` double-Lost-Chapter Malzahar (`Blackfire → Malignance → Rylai's` @ `70.0% WR`) and `80g` Ahri `Rabadon's 2nd` win.
  - *`BAYESIAN_PRIOR_GAMES = 120` + `pickrate >= 0.015` / `games >= 40` (overcorrection):* crushed legitimate `~1%` sleeper builds (e.g. Malphite `Thornmail → Sunfire → Frozen Heart`, `1.01% / 130g / 67.69% WR`).
  - *Lowering global floor to `>= 0.8%` PR (Stage 10):* rejected in favor of `(rawWeight >= 0.01 || games >= 300)` (`apps/dataset/src/item-builds.ts:1129`) to keep `40–150`-game outliers blocked while not penalizing high-popularity champions with `300+` real games.

### ADR-031: Einheitliche `LOW_SAMPLE_PATCH_GAMES_THRESHOLD = 1000` (Stage 9B)
* **Kontext:** Uneinheitliche `600`-Game-Literale zwischen Dataset-Scraper, Build-Resolver, Draft-Badges und UI-Texten führten zu Inkonsistenzen an Patch-Day 1–2.
* **Entscheidung:** Eine einzige exportierte Konstante `LOW_SAMPLE_PATCH_GAMES_THRESHOLD = 1000` in `packages/core/src/builds/itemBuilds.ts`, importiert von Dataset und Frontend.

### ADR-032: Entfernung von Enemy Cooldowns, Riot `spectator-v5` API Key, `INGAME`-Tab & OP.GG-Link (Stage 12)
* **Kontext:** Enemy Cooldowns erforderten einen externen Riot API Key für Runen-Lookup (`spectator-v5` mit 24h-Dev-Key-Ablauf) und vergrößerten Wartungsfläche sowie UI-Komplexität (`4` Tabs).
* **Entscheidung:** Vollständige Entfernung von Cooldown-Engine (`packages/core/src/cooldowns/`), `riot_api.rs`, Settings-API-Key, `INGAME`-Tab und OP.GG-Link; Bündelung von `MatchBriefCard` im `Builds`-Tab; Beibehaltung von 100 % lokaler LCU- & `127.0.0.1:2999`-Integration.

### ADR-033: Lv 1–11 Skill-Sequenzen, automatische Anomalien & klickbare Alt Max Orders (Stage 12)
* **Kontext:** Eine reine Lv-1–6-Leiste verdeckt klassische Split-Max-Pfade (z. B. `3× Q → W Max`, `4/4/1`-Splits) sowie alternative Max-Orders mit abweichender Winrate.
* **Entscheidung:** Auswertung von `qwik.skill15` (11 Stufen), rein deterministische Erkennung in `packages/core/src/builds/skillAnomalies.ts` und bis zu `3` klickbare `skillMaxOrders` (`skillOrder.ts`), jeweils mit eigener passender Level-Sequenz.

### ADR-034: Rich Tooltips über `static-game-data.json` (Stage 10)
* **Kontext:** Reine Icon-Namen ohne Gold-/Rezept-/Effekt-Infos zwingen Spieler zum Alt-Tabben während der Kaufphase.
* **Entscheidung:** Rekursiv aufgelöste `from`-Komponenten in `itemMeta`, vollständige Runen-/Shard-Beschreibungen in `runeMeta` (inkl. 9 Stat Shards) und bereinigte `P/Q/W/E/R`-Details in `abilityMeta` direkt aus DDragon in `static-game-data.json` (`RichGameTooltips.tsx` + `ddragonMarkup.tsx`).

### ADR-035: Tauri v2 Auto-Updater mit NSIS `currentUser` & Minisign-Signierung (Stage 13)
* **Kontext:** Manuelles Austauschen der portablen `Shakedown.exe` aus GitHub Releases erzeugte Reibung und Upload-Probleme.
* **Entscheidung:** `tauri-plugin-updater` + `tauri-plugin-process`, NSIS `installMode: "currentUser"` (kein Admin nötig), `plugins.updater.windows.installMode: "passive"`, `createUpdaterArtifacts: true`, nicht-blockierender Startup-Check (`2500ms`) und automatische Tag-Pipeline (`.github/workflows/release.yml`).

### ADR-036: Zwingendes Tauri-v2-Version-Alignment (`@tauri-apps/cli@2.13.1` ↔ `tauri-utils@2.10.4`, Stage 13B)
* **Kontext:** `@tauri-apps/cli@2.9.6` wich von `tauri 2.12.7` / `tauri-build 2.7.6` / `tauri-utils 2.10.4` ab und verursachte `__TAURI_BUNDLE_TYPE`-Patch-Fehler, `STATIC_VCRUNTIME`-Deprecations und das Empty-Password-Signer-Risiko (`v2.9.3–v2.10.0`).
* **Entscheidung:** Update auf `@tauri-apps/cli@^2.13.1` & `@tauri-apps/api@^2.13.0` und explizites `"build": { "windows": { "staticVCRuntime": true } }` in `tauri.conf.json`.

### ADR-037: Winrate-Only Sidebar-Karten (`Pick.tsx`) & Lane-Board-Farbsemantik
* **Kontext:** Individuelle Draft Scores direkt auf den Sidebar-Karten (`"50.17% WR · 53.16"`) überfrachteten die Seitenleisten; zudem widersprach eine alte Farbgebung bei Enemy-Werten im `LaneBoardTable` der Intuition.
* **Entscheidung:** Sidebar-Karten zeigen nur noch `% WR` (+ optionales `30D`-Badge; voller Score-Breakdown im Hover-Tooltip). In `LaneBoardTable.tsx` wurde die Darstellung zunächst auf strikte Team-Perspektive (`Blue`/`Red`) umgestellt und im Obsidian-Rework `v1.3.0` auf Performance-Farben (`Emerald` = `+` / `Rose` = `-` auf beiden Seiten, `Blue`/`Red` im Center `Lane 1v1`) vereinheitlicht.

### ADR-038: Unabhängige Dataset-Rollen-Anteile im 5-Rollen-Popover vs. Team-Inferenz auf Auto-Pills
* **Kontext:** Im 5-Rollen-Popover blendete die team-bedingte Inferenz echte Haupt-/Flex-Rollen (z. B. Dr. Mundo Jungle neben Rengar/Ivern) als `—` (`0 %`) aus — genau dort, wo der Nutzer die Team-Inferenz manuell übersteuern will.
* **Entscheidung:** Auto-Pills direkt auf ungelockten Opponent-Kacheln behalten die team-bedingte Inferenz (`opponentSlotRoleProbabilities()`), während das 5-Rollen-Popover (`RoleProbabilitySelector`) immer die unabhängigen Dataset-Rollen-Anteile (`statsByRole[r].games / totalGames`, `<1%` bei `0 < share < 0.01`, `—` nur bei `0` Spielen) zeigt.

### ADR-039: Neutrale Obsidian-Rollen-Pills ohne Team-Tints & ohne Auto/Lock-Farbwechsel
* **Kontext:** Rote Opponent-Auto-Pills wirkten wie Warnungen/Fehler und sprangen beim Locken abrupt auf Grau um; auch der blaue Flex-Punkt auf Opponent-Portraits in `MobileTeamStrip` wirkte wie ein Ally-Color-Leak.
* **Entscheidung:** Alle Rollen- und Wahrscheinlichkeits-Pills (Ally & Opponent, Auto & Gelockt) nutzen dieselben ruhigen Obsidian-Neutraltöne (`bg-white/[0.08] border-white/[0.16] text-zinc-100` aktiv/gelockt, `bg-white/[0.03] border-white/[0.08] text-zinc-400` sekundär). Blau/Rot bleibt strikt auf Team-Header, Akzentlinien und Auswahlrahmen begrenzt.

### ADR-040: Einmaliger `WelcomeDialog` mit eigenem Storage-Key (`shakedown_welcome_seen_v1`)
* **Kontext:** Neue Nutzer sollten den automatischen Match-Flow, die kalibrierten `50%`-Draft-Scores und das automatische `30D`-Safety-Net in `< 10 s` verstehen, ohne bestehende User-Settings zu resetten.
* **Entscheidung:** Eigener `localStorage`-Key `shakedown_welcome_seen_v1` in `WelcomeDialog.tsx`; Schließen (`Get Started`, `×`, `Escape`, Backdrop) persistiert dauerhaft `true`; jederzeit wieder aufrufbar über `Open Quick Guide` im `FAQDialog`.

### ADR-041: Sprachunabhängiges `rawDisplayName`-Substring-Mapping + DE/EN-Fallbacks in `live_client.rs`
* **Kontext:** Nicht-englische League-Clients liefern lokalisierte `displayName`s (z. B. `„Blitz“` statt `„Flash“`); zudem nutzen Unleashed Teleport (`S12_SummonerTeleportUpgrade`) und Jungle-Pet-Smites (`SummonerSmiteAvatar*`) erweiterte Keys.
* **Entscheidung:** Case-insensitives Substring-Matching primär auf `rawDisplayName` (`match_spell_key`), mit englisch/deutschem Fallback auf `displayName` (`match_spell_display_name`).

### ADR-042: Zweistufiges Loading-Screen-Signal (`resolveEffectiveMatchPhase`) statt reinem LCU-`GameStart`
* **Kontext:** LCU springt oft in `< 1 s` durch `GameStart` direkt nach `InProgress`, wodurch ein Polling-Intervall `GameStart` verpasst und kein automatischer Wechsel auf `Analysis` stattfindet.
* **Entscheidung:** `loading` wird robust über `LCU ∈ {GameStart, InProgress}` **und** (`liveApiOffline` oder `gameTime <= 0.1` ohne `GameStart`-Event) definiert; `App.tsx` schaltet pro Match genau `1×` auf `Analysis` und `1×` auf `Builds`.

### ADR-043: Lolalytics Qwik-HTML (`/aram/build/`) statt `mega`-Endpoints für Classic ARAM (`v1.5.0`)
* **Kontext:** Live-Tests zeigten, dass `a1.lolalytics.com/mega/?ep=build-team` und `ep=build-itemset` `queue=450` stillschweigend ignorieren (auch bei `lane=all`) und Ranked-SR-Daten liefern; zudem existiert keine 170×170-ARAM-Matchup-/Synergie-Matrix.
* **Entscheidung:** Genau 1 Request pro Champion gegen `https://lolalytics.com/lol/<slug>/aram/build/?tier=emerald_plus&region=all&patch=<patch>` (`patch=30` für 30D) mit `requireEnemy: false` und `coreBuilds` aus `builtBootSet3` + `item1`–`item5`; unkalibrierte echte ARAM-WR ohne `removeRankBias(...)`.

### ADR-044: Strikte Allowlist inkl. `3100–3140`/`3200–3230` & `queue.category == "CUSTOM"` (`v1.5.0`)
* **Kontext:** Eine reine Blocklist lässt künftige Rotating-/Tutorial-Modi auf Map 11/12 durchfallen; andererseits vergibt Riot seit dem Custom-Games-Update positive `queueId`s (`3100–3140`, `3200–3230`) statt `0`/`-1` und teils leere `queue.gameMode`-Strings.
* **Entscheidung:** Striktes Allowlist-Modell in `game_mode.rs` erweitert um `3100–3140` (SR Custom), `3200–3230` (ARAM Custom), `is_custom_game` (inkl. `queue.category == "CUSTOM"`), `map.gameMode`-Fallback und Custom-ARAM auf allen Maps (bei expliziter Sperrung von `2400` Mayhem, `KIWI`, `480`, `490`, `830..=899`, `900`/`1900`, `1400`, `2300`, TFT).

### ADR-045: Vereinheitlichter 2-Tab-ARAM-Flow (`ARAM` | `History`) & exakte Client-Reihenfolge (`v1.5.0`)
* **Kontext:** In ARAM Champ Select passieren Pick/Swap und Runen/Spells gleichzeitig; ein Umsortieren der Bank kostet wertvolle Sekunden beim Augen-Abgleich mit dem League Client.
* **Entscheidung:** Classic ARAM (`450`, `720`) & Custom ARAM All Random (`3220`) verschmelzen Draft & Builds auf `ARAM` + `History`; sowohl `AramTeamSidebar` (`myTeam`) als auch Bench-Bar (`benchChampions`) spiegeln strikt die exakte LCU-Client-Reihenfolge (kein Umsortieren; `Best`-Akzent statt Neuanordnung).

### ADR-046: Log-Odds-zentrierte ARAM-Team-WR, stetige Skew-Penalty & Counterfactual-Bench-Deltas (`v1.5.0`)
* **Kontext:** Unzentrierte Emerald+-Winrates blasen Teams künstlich auf ~54 % auf; ungewichtete Schadens-Mittelwerte lassen Low-Damage-Tanks das Team-Profil verzerren; statische Bank-Scores waren nicht konsistent zur Sidebar-Zahl.
* **Entscheidung:** Rohwert-Summen für `damageProfile`, Log-Odds-Zentrierung um `avgWinrate` (Fallback `0.50`), stetige Skew-Penalty (`0` bis `65%`, linear bis `-2.0%` ab `>= 85%`) und echte Counterfactual-Swap-Deltas (`EstWR(swap) - EstWR(curr)`) auf `localPlayerSlotIndex` mit `balanceTag` (`+AP`/`+AD`) und `isBestPick >= +0.5%`.

### ADR-047: Custom-Hybride via `pickType` statt neuem Top-Level-Modus (`v1.5.0`)
* **Kontext:** Custom SR All Random (`3120`) braucht SR-Draft-Mathe mit ARAM-Optik; Custom ARAM Blind/Draft/Tournament (`3200`/`3210`/`3230`) braucht SR-Draft-Layout mit ARAM-Daten.
* **Entscheidung:** Beibehaltung der kompakten Modus-Architektur plus `LcuModeMeta.pickType` (`BLIND_PICK`, `DRAFT_MODE`, `TOURNAMENT_DRAFT`, `ALL_RANDOM`), abgeleiteten Signals (`isSrAllRandomMode`, `isAramManualPickMode`) und geteilter `AllyChampSelectSidebarShell.tsx`; Counterfactual-Swaps in `srAllRandomBench.ts` lösen alle 5 SR-Rollen immer frisch (`role: undefined` auf getauschtem Slot).

### ADR-048: Fail-Soft-ARAM-Loading, `skillOrders`-Isolation & EOG-only-History (`v1.5.0`)
* **Kontext:** Neue `v5/aram-*.json`-Dateien können bei fehlendem Workflow-Lauf `404` liefern; `BuildsView`/`ChampionBuildsView` fallen bei fehlender Rolle auf `Object.values(skillOrders).find(Boolean)` zurück; `shouldReconcileHistory` pollt alle 20 s `getMatchHistory()`.
* **Entscheidung:** ARAM-Queries sind von SR `isLoaded()`/`isError()` entkoppelt (seit `v1.6.2` zusätzlich mit `AUX_QUERY_RETRY_COUNT = 3` + jsDelivr-Mirror); ARAM-Skill-Orders bleiben aus `staticGameData.skillOrders` ausgeschlossen (`disableStaticSkillFallback`); ARAM-Win/Loss wird ausschließlich lokal via `getEogStatsBlock()` ohne LCU-Match-History-Poll aufgelöst.

### ADR-049: Verzicht auf aggressives Refactoring (`"remove as much as possible"`) vor `v1.5.0`
* **Kontext:** Vor dem Release stand zur Debatte, per offenem Cleanup-Prompt Code zu kürzen.
* **Entscheidung:** Abgelehnt zugunsten eines reinen Read-Only Dead-Code-Audits. Defensive Fallbacks (LCU, Lobby, 30D, Mirror, Post-Game-Reset, Fail-Soft-UI) bleiben tabu; rein kosmetische Helper-Duplikate (4 kleine UI-Formatter) werden nicht kurz vor einem live-getesteten Release über 6 Views angefasst.

### ADR-050: Separates Logo-Patch-Release `v1.5.1` statt Tag-Überschreiben
* **Kontext:** Nach `v1.5.0` wurde das neue App-Logo (`1754×1646` → `1024×1024` via PowerShell `System.Drawing` + `tauri icon`) eingebunden.
* **Entscheidung:** Eigenes SemVer-Patch-Release `v1.5.1` statt `v1.5.0`-Tag zu force-pushen, damit der Tauri-v2-Auto-Updater bestehende `1.5.0`-Installationen zuverlässig aktualisiert.

### ADR-051: Persistenter `DraftContext.buildSelection`-State mit manuellen Lock-Flags statt lokaler Component-Signals (`v1.5.2`)
* **Kontext:** Lokale `createSignal(0)` in `BuildsView.tsx`, `AramDraftView.tsx` und `SrAllRandomView.tsx` wurden durch LCU-Tab-Wechsel (`select()`), `hydrateLiveTeams` (`resetBuildState()`), fehlende `manual*Selected`-Locks und flackernde Live-API-Misses bei jedem Poll bzw. Champ-Select→In-Game-Übergang zurückgesetzt.
* **Entscheidung:** Zentraler `buildSelection`-State in `DraftContext.tsx` (`apps/frontend/src/utils/buildSelection.ts`) mit primitivem Identity-Key `${mode}:${championKey ?? "none"}:${role ?? "none"}`, `manualRuneSelected`/`manualSummonerSelected`, `selectedSkillMaxIndex`, `runesExpandedInGame`, `equals`-Memos, `updateView`-Guard in `LolClientContext.tsx` und `MAX_TRANSIENT_LIVE_FAILURES = 2` in `live_client.rs`.
* **Verworfene Alternative:** Nur `createEffect(on(...))` innerhalb `BuildsView.tsx` flicken — verworfen, weil Unmounts beim Tab-Wechsel oder Übergang `AramDraftView → BuildsView` lokalen State weiterhin vernichten.

### ADR-052: Vollständiges `DraftGap → Shakedown`-Rebranding mit Erhalt externer URLs & Legacy-Migration (`v1.5.2`)
* **Kontext:** Interne Scopes (`@draftgap/*`), `DraftGapConfig`, `com.draftgap`, `Cargo.toml` (`name = "app"`), `localStorage`-Keys (`draftgap-*`) und S3-Fallbacks zeigten noch Reste des Ursprungsprojekts.
* **Entscheidung:** Vollständige Umstellung auf `Shakedown` / `@shakedown/*` / `com.shakedown.app` / `shakedown` inkl. einmaliger Lese-Migration (`readMigratedStorageItem`) für `shakedown-config` und `shakedown-favourite-picks`. Bewusste Ausnahme: aktive externe URLs (`https://bucket.draftgap.com/datasets/v5`, `https://github.com/vigovlugt/draftgap`), Open-Source-Attribution (`README.md:68`) und unveränderte MIT-`LICENSE` (`Copyright (c) 2026 Vigo Vlugt`).
* **Verworfene Alternative:** Blindes Suchen-&-Ersetzen aller `draftgap`-Strings — verworfen, weil es laufende externe Fallback-URLs und Lizenz-/Attribution-Pflichten zerstören würde.

### ADR-053: jsDelivr-Mirror, `retry: 3` & `staleTime: 30 min` für Aux-JSONs statt `bucket.draftgap.com` (`v1.5.3`)
* **Kontext:** Live-Prüfung ergab, dass `bucket.draftgap.com` für alle 5 Shakedown-spezifischen JSONs HTTP `404` liefert, während `retry: 0` + `6000ms`-Timeout gegen den parallelen `57.89 MB` raw / `10.14 MB` gzip `30-days.json`-Download (plus leere WebView2-IndexedDB nach `com.shakedown.app`) User dauerhaft in `"Item Builds Unavailable"` hängte.
* **Entscheidung:** `apps/frontend/src/utils/auxDatasetFetch.ts` mit `AUX_MIRROR_DATASET_BASE_URL` (`cdn.jsdelivr.net/gh/Sicarignus/shakedown-companion@datasets/v5`, verifiziert HTTP `200` auf allen 5 Aux-Files), `15s`/`20s`-Timeouts, `console.warn`-Logging, `AUX_QUERY_RETRY_COUNT = 3`, `DATASET_STALE_TIME_MS = 30 * 60 * 1000`, `.catch(...)`-geschütztem `idb-keyval`-Persister, SR-Ladezustand und Retry-Buttons + `staticDataError`-Warnleiste — bei 100 % strikter SR/ARAM-Trennung.
* **Verworfene Alternative:** Fallback auf SR-Builds in ARAM oder unbegrenztes Ignorieren von `staticGameData`-Fehlern — verworfen wegen Modus-Kontamination bzw. stummer kaputter Tooltips/Runen.

### ADR-054: Konsistentes Skill-Sequence-Matching (`full → first`) & klickbare `Alt Max`-Auswahl (`v1.5.4`)
* **Kontext:** `extractEarlySkillOrder` wählte unabhängig von `skillMaxOrders[0]` die einzelne meistgespielte 11-Level-Sequenz aus `qwik.skill15`, wodurch bei Champions mit breiten Start-Permutationen (Shaco JGL `110.053g`, Kog'Maw MID `12.486g`, Urgot alle 5 Rollen) widersprüchliche `Lv 1–11`-Pfade unter `Skill Max` erschienen.
* **Entscheidung:** Gemeinsamer Helper `packages/core/src/builds/skillOrder.ts` (`full`-Match `firstMax + secondHint`, dann `first`-Match, sonst `undefined`; Udyr `R`-first unterstützt), optionales `earlySkillOrder` pro `SkillMaxOrderEntry` in `apps/dataset/src/item-builds.ts` (SR & ARAM), persistentes `selectedSkillMaxIndex` in `buildSelection.ts`, klickbare `Alt Max`-Pills inkl. `Main`-Badge und Legacy-Dataset-Guard in `ChampionBuildsView.tsx` & `buildCardCanvas.ts`.
* **Verworfene Alternative:** Global `skill15`-Top-Zeile beibehalten und nur den Text darüber ändern — verworfen, weil es die schwächere statt der aggregiert meistgespielten Max-Order bewerben würde.

### ADR-055: Getrenntes `100 / 100`-History-Cap mit `archivedStats`-Lifetime-Zählern (`v1.5.4`)
* **Kontext:** Der bisherige gemeinsame `200`-Einträge-Cap löschte ältere Matches inklusive ihrer Wirkung auf `Overall`, `Favored` und `Underdog`; zudem fehlten im Header die Winrate-Prozente, und ARAM-Sessions konnten SR-Drafts verdrängen.
* **Entscheidung:** `MAX_HISTORY_ENTRIES_PER_MODE = 100` (SR & ARAM getrennt) + `StoredDraftHistoryV2` mit `archivedStats` (`foldEntryIntoArchivedStats`, `pruneModeEntriesWithArchive`), sodass Winrates selbst nach `300+` Spielen exakt über alle je entschiedenen Matches bleiben; UI zeigt `20` initial + `Show more` und kompakte KPI-Pills (`Overall`, `Favored ≥50%`, `Underdog <50%`) ohne `Expected WR` / `Ø Draft Score` und ohne `X / 100`-Cap-Anzeige (beides explizit vom Nutzer ausgeschlossen).
* **Verworfene Alternative:** Alle `1.000+` Match-Karten unbegrenzt im DOM/Storage halten — verworfen wegen Performance- und Übersichtlichkeitsverlust.

### ADR-056: `<Portal>` + `position: fixed` für den Draft-History-Lane-Picker (`v1.5.4`)
* **Kontext:** Der bisherige `absolute top-full`-Lane-Picker lag innerhalb `<div class="overflow-x-auto">` und `<article class="... overflow-hidden">`, weshalb CSS vertikales Scrollen erzwang und das Overlay in der `Opp`-Zeile abschnitt.
* **Entscheidung:** SolidJS `<Portal>` mit `position: fixed; z-index: 50`, berechnet über `getBoundingClientRect()`, automatischem Flip nach oben bei knappem Platz unterhalb, Viewport-Clamping (`ROLE_PICKER_WIDTH = 178`, `ROLE_PICKER_HEIGHT = 40`) und Schließen bei Außenklick, `Escape`, `scroll` oder `resize`.
* **Verworfene Alternative:** `overflow-x-auto` entfernen — verworfen, weil schmale Fenster das 5-Rollen-Raster dann horizontal abschneiden.

### ADR-057: CDragon `lol.stringtable.json` als 4. Stufe der Augment-Beschreibungs-Kaskade (`v1.6.2`)
* **Kontext:** `v1/cherry-augments.json` enthält `600` Augments (alle mit leerer `summaryDescription`), `cdragon/arena/en_us.json` aber nur `225` (zudem nutzen `115` Augments `1000+`-Offset-IDs). `260` Kiwi-/Mayhem-/Arena-Augments inkl. `Titan's Resolve` (`1001`, `ARAM_ImTheJuggernaut`) fehlten dort vollständig — auch auf PBE.
* **Entscheidung:** Fail-soft Einbindung von `https://raw.communitydragon.org/latest/game/en_us/data/menu/en_us/lol.stringtable.json` (`139.980` Einträge) nach `legacyById` $\to$ `legacyByName` $\to$ `summaryDescription` (`_summary` bevorzugt vor `_tooltip`, `%i:...%`-Stripping und vorsichtige Glättung fehlender `@Key@`-Tokens). Hebt die Abdeckung von `225/600` (`37,5 %`) auf `576/600` (`96,0 %`, `+351`).
* **Verworfene Alternativen:**
  1. *Wechsel auf PBE-`arena/en_us.json`:* Verworfen — live geprüft, `PBE legacy titan count: 0`.
  2. *Scraping von Augment-Beschreibungen aus Lolalytics-HTML:* Verworfen — live geprüft, `Titan's Resolve` taucht im HTML nicht als Beschreibungstext auf.
  3. *Leere Beschreibungen bei 375/600 Augments belassen:* Verworfen, weil Nutzer bei der 3-Karten-Auswahl In-Game den Effekt direkt im Tooltip sehen müssen.

### ADR-058: Zentrale `scalingCurve.ts`-Utility mit `<20m`–`35m+` & 50%-Breakpoint-Interpolation (`v1.6.0`)
* **Kontext:** Rohe `"0-20"`-Bucket-Labels waren erst beim Hover verständlich und über `ScalingChart`, `PowerCurveCard`, `MatchBriefCard`, `DraftHistoryView` und `draftCardCanvas.ts` uneinheitlich implementiert.
* **Entscheidung:** Zentrale Utility `apps/frontend/src/utils/scalingCurve.ts` mit festen Bucket-Mittelpunkten `[17.5, 22.5, 27.5, 32.5, 37.5]`, einheitlichen X-Achsen-Labels (`<20m` bis `35m+`) und linear interpolierten 50%-Schnittpunkten (`~XXm` Marker + Header-Badge).
* **Verworfene Alternative:** Lokale Label-Strings in jeder Chart-Komponente — verworfen wegen Drift-Risiko zwischen Live-UI, History und PNG-Exporten.

### ADR-059: Arena `Top-3` Win Definition (Rejecting `Top-2` / `Top-4`)
* **Context:** Arena winrate always equals finishing in the top half of the lobby (`50.0%` baseline).
* **Decision:** Use **`Top-3`** exclusively (Patch `26.10`, Queue `1750`, 6 teams × 3 players, places `1–6`, baseline `50.0%`, avg `#3.5`).
* **Rejected Alternatives:** `Top-2` (legacy `2v2v2v2` 4-team format only); `Top-4` (legacy 8-team/16-player format still shown at `~67–75%` by some trackers like Blitz).

### ADR-060: No On-Screen Arena Augment OCR / Overlay / Overwolf SDK
* **Context:** `https://127.0.0.1:2999/liveclientdata/allgamedata` exposes no offered Arena augment or Prismatic anvil selection cards.
* **Decision:** Fast inline search (`/`, `Ctrl+K`, `Ctrl+F`) + rarity filter (`All · Prismatic · Gold · Silver`) in `ArenaBuildsView` — works on any monitor and display mode.
* **Rejected Alternatives:**
  - *Overwolf Game Events SDK:* rejected to avoid Overwolf bloat and external SDK dependency.
  - *Local screen capture + `Windows.Media.Ocr` + Jaro-Winkler fuzzy matching (2nd-monitor panel or click-through transparent Tauri overlay):* technically feasible (`0 MB` installer overhead, `30–80 ms`, `1–2 Hz`/hotkey) but rejected because it works only in Borderless Windowed mode (not exclusive fullscreen) and violates **Riot Developer Policy** banning Arena augment/item winrates in third-party apps/overlays (public release / Production API key blocker).

### ADR-061: Full Arena Anvil Exclusion (Rejecting `Anvil-Cap (max 1)`)
* **Context:** Early Arena iteration capped Anvil gamba paths (`220002`, etc.) at `1` entry per champion (`Boots → Anvil → Anvil`) so low-sample champions retained rows.
* **Decision:** Exclude all Anvil/Voucher placeholders (`220000–220011`) in `apps/dataset/src/arena.ts`, combine with boot stripping + aggregation across boots (`MAX_CORE_BUILDS = 15`) and `>= 25g / >= 0.25% PR`.
* **Rejected Alternative:** `Anvil-Cap (max 1)` — nobody looking at `Core Build Paths` wants "buy two random anvils".

### ADR-062: No Automated Bi-Weekly Patch-Day-2 SR 5v5 Re-Calibration Workflow
* **Context:** Considered running an automated GitHub Actions workflow 2 days after every patch to fetch `~100k` matches and refit Stage-11 weights.
* **Decision:** Keep Stage-11 structural weights static (`T = 1.00`, `0.85/1.33/1.13`, priors `180/500/1400`); update champion meta strengths via 2h `Update Datasets`.
* **Statistical Rejection:** Day-2 pair tables are thin/noisy (optimizer inflates `K_LANE`/`K_CROSS`, hurting days `5–14`); blind auto-deploy risks hotfix/B-patch/scrape outages and forces bi-weekly app releases while weights live in `packages/core`.
* **Technical Rejection:** 24h dev key expires (needs Riot Personal API key); at `~1.4` calls/match and `100 req / 2 min` (`~2,000 matches/h`), `100k` matches take `~50–60 h`, exceeding GitHub Actions' hard `6 h` job cap; marginal gain past `51k` is tiny (`-0.00308` Val vs `-0.00300` Holdout LL).
* **Preferred Roadmap Path:** Lightweight `10k–15k` drift check (`~5–6 h`, day `5–7`) only after major system patches (`2–3×/yr`) via manual `workflow_dispatch`/local orchestrator with hard safety gate (`AUDIT PASSED`, Holdout LL gain $p < 0.01$, slope drift `< 0.90` or `> 1.10`); optional future `calibration.json` on `datasets` branch with Stage-11 code fallback.

### ADR-063: Obsidian Draft UI Choices (No "Pick Champion", Inline Accordion, English-Only, No `Draft Edge`)
* **Decisions & Rejected Alternatives:**
  1. *No prominent "Pick Champion" button in breakdown:* users pick in League Client (LCU syncs automatically); row click for manual theorycrafting stays in `DraftTable.tsx`.
  2. *Inline accordion (`DraftRowBreakdown.tsx`) instead of right slide-over:* avoids eye/context jump and works on narrow portrait 2nd monitors (`1080×1920`).
  3. *English-only (`en_US`):* removed language selector; `apps/frontend/src/contexts/UserContext.tsx:29, 105` hardcodes `language: "en_US"` (overrides legacy config) to trim maintenance surface.
  4. *No `140px` `Draft Edge` column with spark bars:* although mathematically distinct from `Draft Score` ($\text{Draft Score} - \text{Base WR}$), it consumed too much portrait width; sorting on `champion`, `winrate`, `pickrate`, `draftScore` retained (`DraftTable.tsx:448-547`).

### ADR-064: Superseded Early Planning Proposals (Mayhem `2400` on Classic ARAM & "Skip Arena Entirely")
* **Historical Context (`OG_Teil_06.md`):**
  - *Proposal 1 — Run `ARAM: Mayhem` (`2400`/`KIWI`) on Classic ARAM data (hide runes/Exhaust, ignore augments):* **not enabled** on `main` — `game_mode.rs:104` and `gameMode.ts:114` strictly block `2400`/`KIWI` as `unsupported` (Invariant #20; future options A/B tracked in `07` §10 #9).
  - *Proposal 2 — Drop Arena entirely (~20% reuse, Top-4/2v2 break, Prismatic/Anvil complexity):* **superseded** — shipped as full Arena 3v3 mode (`1700/1710/1750`) in `v1.6.0–v1.6.2`.

### ADR-065: `tools/validation/` Isolation Outside `main` & Explicit Product Non-Goals
* **Decisions (`OG_Teil_05.md`):**
  - *Keep `tools/validation/` off `main` (on `exp/draft-validation` / `stash@{0}`):* keeps `main` a lean production repo and avoids core-refactor friction on research tests (`git ls-files tools/validation` empty on `main`).
  - *Explicit product non-goals:* no in-game overlays, no CS/gold curves, no live teammate scouting (`"45% WR, Losing Streak"`), and no React UI libraries in the SolidJS frontend.
  - *(Note: Stage-10 rejection of global `0.8%` PR `HIGHEST_WR` floor logged directly under `ADR-030`.)*

### ADR-066: No Mathematical `Current + 30D` Blending for SR/ARAM Builds & No Item↔Rune Coupling
* **Decisions (`OG_Teil_04.md`):**
  1. *Discrete snapshot switch (`currentPatch` vs. `thirtyDays`) in SR/ARAM (`resolveRoleBuild` / `resolveAramBuild`), unlike Arena's `blendArenaBuildSnapshots`:* (a) Lolalytics 30D already contains the current patch — summing would double-count; (b) after a Patch-Day-1 buff/rework (e.g. `Blackfire Torch` on Ahri), a 30D blend promotes the nerfed/old build for two weeks.
  2. *No DeepLoL-style coupling of item builds to individual rune pages:* Lolalytics exposes items and runes as separate tables, not a cross-table ("items for Grasp vs Comet"); DeepLoL computes that from millions of raw Riot `match-v5` files.

### ADR-067: No `VS THIS COMP` / "Secret Sauce" Adaptive Counter-Build Engine & Removed `CoreBuildPathStrip`
* **Rejected Alternatives (`OG_Teil_04.md`):**
  1. *`VS THIS COMP` adaptive build engine:* purely statistical approach requires `~30,000` matchup requests/patch, hits single-digit samples, and suffers severe **selection bias** (defensive items like `Randuin's` are bought while behind vs `9/0` Yasuo → artificially low raw WR). Hybrid "constrained re-ranking" using DDragon tags + live enemy items was also explicitly rejected by user.
  2. *Horizontal `CoreBuildPathStrip` + clickable core builds (Stage 5/6, removed Stage 7):* Lolalytics lacks minute-level component stats, so the strip merely reflected Riot's arbitrary `from[]` array order (with boots stuck between item 1 & 2) and wasted space. Ruby-Crystal-safe recipe (`evaluateItemRecipe`) lives solely in per-item hover tooltips.

### ADR-068: Data Source & Riot API Model (Lolalytics vs. `match-v5`/U.GG/OP.GG, Personal vs. Production Key)
* **Rejected Alternatives (`OG_Teil_03.md`):**
  1. *Riot `match-v5` for draft stats:* no aggregated WR/matchup/synergy endpoint (`1 req = 1 match`). Personal key (`20 req/s`, `100 req / 2 min`) caps at `~70k req/day` (`~30k matches/day` w/ crawling) — far too slow for `~173 champs × 5 roles × cross-lane pairs` inside a 14-day patch. Production key still requires 24/7 crawler, hundreds of GB DB, and aggregation servers.
  2. *U.GG / OP.GG for draft math:* expose mostly direct lane matchups only (Top vs Top). Lolalytics uniquely provides full 5v5 cross-role matchups, team synergies, and game-length curves in a `~1 min` workflow (accepted trade-off: unofficial JSON/HTML contract).
  3. *Riot Production API key / embedded key in `.exe`:* Production key requires custom domain with `riot.txt`, ToS/Privacy pages, backend proxy, and `2–4 wk` review (GitHub repo URLs explicitly rejected by Riot). Personal keys cannot ship inside `.exe` (exposed keys get revoked). Public apps would need a server proxy (e.g. Cloudflare Worker, `100k req/day` free tier).
  4. *Live scraping of Porofessor / OP.GG:* aggressive Cloudflare bot protection and frequent HTML churn — too fragile for live matches.

### ADR-069: Rejected Review & Cooldown Sub-Ideas (Spread Inflation, Time Decay, Pro-Jail Lowering, Cooldown Extras)
* **Rejected Alternatives (`OG_Teil_03.md`):**
  1. *Artificial SR draft score spread inflation:* critique that `52.55%` vs `51.35%` (`1.2 pp`) over 18 meta junglers was "too tight" came from DraftGap's unregularized `58–63%` double-counting (base + duo + 4 cross-lane matchups). A single 5th pick moves a real 5v5 by `~1–2 pp`, not `6 pp`.
  2. *Exponential time decay for patch lag:* Lolalytics provides no daily time series; early-patch noise uses 30D fallback/blend instead (`LOW_SAMPLE_PATCH_GAMES_THRESHOLD = 1000`, `blend30DaysBase = true`).
  3. *Lowering base WR for "pro-jail" champions (e.g. K'Sante `46.5%`, Orianna `47.4%`):* SoloQ sample stays more accurate for random opponents than arbitrary manual down-weighting. *(Chronology: `~49%` base note predated Stage 11, which fitted `0.850 / 1.064 / 0.904`, lifting Matchup/Base `0.80 -> 1.25`.)*
  4. *Early cooldown sub-ideas (rejected even before Stage-12 removal `ADR-032`):* no ally cooldowns, no summoner spell timers, no auto key-spell detection, no clickable countdown timers/audio pings, no extra stats (attack range / move speed).

### ADR-070: Rejected 5v5 Variance-Inflation Audit Fixes & Historical `GLOBAL_LOGIT_TEMPERATURE = 0.55` Milestone
* **Read-Only Audit (`OG_Teil_02.md`, Patch `16.24.1`, `35.7k`/role, 30D `5.85M`/role):**
  - Zero hardcoded ally bias: team swap `(A,B)` vs `(B,A)` over 20 drafts: `max|wrAB + wrBA - 1| = 2.22e-16` (`balanced`), `4.44e-16` (`blend30d`); role tier avg `49.900%–50.125%` (`16.24.1`) / `49.966%–50.034%` (30D).
  - Stretched legacy scale (`T = 1.0`, old weights, `300` random meta drafts `PR >= 1%`): mean `49.65–49.78%`, **SD `5.70–5.90%`** (30D `6.34%`, `>55%: 16–18%`, `>58%: 5.7–6.7%`). Variance decomposition (`Var = 26.73`, `Corr(Base, MU) = -0.048`): `Base 48.6%`, `Lane 1v1 22.5%`, `Cross-Role 20.1%`, `Duos 14.0%`.
  - Selection-bias sim (`100` drafts, `balanced + blend30d`): `0` app picks `50.19%` → `1` top-3 `53.13%` → `2` top-3 `57.63%` → `5` greedy top-1 `68.86%` (max `78.81%`).
  - `14:53` example (`GP/Sylas/Akshan/Aurora/Nami vs Darius/Shyvana/Xerath/Tristana/Blitzcrank`, `blend30d`): `57.53%` (`Base -3.63`, `MU +8.56` [`Sylas vs Shyvana` `+5.639` pts on `8,050g`], `Duo +2.60` [`Aurora+Nami` `+1.504` pts on `415g`]).
* **3 Rejected Audit Proposals:** (1) halve cross-role weights (`0.70–0.85 -> 0.30–0.45`), (2) boost pair shrinkage (`450/1500 -> 1000/3500`), (3) cut `interactionDamping` to `0.50` & relax `risk-level.ts` clamp `[0.5, 1] -> [0.2, 1]` — rejected because they break the `~50% Base / ~50% Interaction` balance (turning app into a WR list on a `0–4` sample).
* **Interim Pre-Stage-11 Choice (`GLOBAL_LOGIT_TEMPERATURE = 0.55`):** strictly monotonic, `0` rank changes over `49` top candidates; `300`-draft mean `50.01%`, SD `3.02%`, `>55%: 4.3%`, `>58%: 0.7%`; `14:53` match `57.5279% -> 54.1624%` (`Base -2.01 · MU +4.73 · Duo +1.44`, symmetry error `0.000e+0`). Later replaced empirically by Stage 11 (`T = 1.00`, `0.85/1.33/1.13`, `[0.5, 1]` clamp removed).

### ADR-071: No `"Show/Hide Off-Meta"` Toggle, Damage/Tempo Deduplication, 3-Zone Lane Board & Standalone Public Repo
* **Decisions (`OG_Teil_02.md`):**
  1. *No `"Show/Hide Off-Meta"` toggle:* duplicated existing `MINIMUM PICKRATE` filter (`All | 0.5% | 1% | 2%` in `FilterMenu.tsx`); removed for single filter source (explicit search still surfaces hidden picks).
  2. *No standalone `TEAM DAMAGE PROFILE`, `DAMAGE PROFILE`, or `TEMPO & SCALING` insight cards in `DRAFT ANALYSIS`:* damage bars live permanently in both sidebars; tempo summary sits in `PowerCurveCard.tsx` header; frees width for 2 `KeyInsightsRow` cards (stops `VEL'K... + THRE...` truncation), with a compact `VerdictBanner` warning badge only when `>= 65%` AD/AP.
  3. *3-zone Lane Board instead of 9 mirrored numeric columns:* replaced `BASE | 5V5 MU | DUO | NET | LANE 1V1 | NET | DUO | 5V5 MU | BASE` (`45` competing numbers) with `1` prominent `IMPACT` badge + subtle `Base · 5v5 MU · Duo` micro-row per champion around central `LANE 1V1`.
  4. *Standalone public GitHub repo (`Sicarignus/shakedown-companion`) instead of forking `vigovlugt/draftgap`:* forks only fit upstream PRs; standalone public repo keeps clean history/Actions, unauthenticated `raw.githubusercontent.com` fetches, unlimited free Actions minutes, and preserves `LICENSE` + attribution.

### ADR-072: Rejected Scoring Heuristics (`Sylas` Boost, `negBlend`, `bonusFloor`, PR Blend, `AUTO` Filter) & Split SR Datasets
* **Rejected Alternatives (`OG_Teil_01.md`):**
  1. *Cross-map outlier boost (`|deltaLogit| > 0.08 && rel >= 0.7 -> 0.25 -> 0.75`):* whack-a-mole for Sylas vs Malphite; replaced by structural role weights (`1.0 / 0.85 / 0.70`), `K_lane = 500` / `K_cross = 1400`, and state-dependent `interactionDamping` (`1.0 -> 0.80`). *(Historical pre-fix: `Sylas Top vs Malphite Top` `17,254g, 54.41% vs 47.76% exp` lost 58% via `0.80×0.6563×0.80=0.42`; `Sylas Mid vs Malphite Top` `15,997g, 52.93% vs 47.02% exp` lost 86% via `0.20×0.8822×0.80=0.14`, ranks `#23`/`#78`.)*
  2. *Piecewise `bayesRating > 0` / `bonusFloor` curve & `negBlend = sigmoid(-x / 0.035)`:* first had hard kinks (`-(3.5 + 0.35 * min(25, PR))`); `negBlend` can dip non-monotonically near `0`. Replaced by `softplus` integral (`TRUST_SMOOTHING_LOGIT = 0.02`, $C^\infty$, strictly monotonic).
  3. *Pickrate blending inside `blend30DaysBase`:* pickrates stabilize `~20×` faster than winrates on Day 1 (`10,000` lane games, `2%` PR champ `200g`: WR `±3.5 pp`, PR `±0.14 pp`; `0` games already falls back to 30D).
  4. *Overweighting global ban rates:* high ban rates mix in **frust-bans** (Yasuo `~26% BR @ 49.8% WR`, Zed `~23% BR @ 48.5% WR`, Morgana `~24% BR @ 50.5% WR`); `~90%` of champs sit at `1–8%` BR. Kept mild via `effectivePR` + `banPresenceWeight = 0.35` (contrast to PBI tierlists).
  5. *Split SR datasets (`current-patch` without matchup/synergy matrices + `30-days` with full matrices):* retained — base WR tracks buffs/nerfs immediately while kit counters stay stable over two patches, preserving sample size and small `current-patch.json`.
  6. *`AUTO (1%)` pickrate filter option:* redundant beside explicit `1%`; replaced by `All | 0.5% | 1% | 2%` in `FilterMenu.tsx` (legacy migration in `UserContext.tsx:54-76`).

---

