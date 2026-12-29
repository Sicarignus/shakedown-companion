# 6. Design Choices & Architectural Decision Records (ADRs)

### ADR-001: `packages/core` bleibt zu 100 % unangetastet
* **Kontext:** Arena-Features erforderten neue Datenstrukturen, Filter und Sortierlogiken.
* **Entscheidung:** Alle Arena- und UI-Logik liegt ausschließlich in `apps/frontend` und `apps/dataset`.
* **Verworfene Alternative:** Erweiterung von `packages/core` — verworfen, um null Risiko für bestehende SR-Core-Verträge zu garantieren.
> **[KONFLIKT – BITTE PRÜFEN]:** Bestehende Doku sagt: *`packages/core` bleibt zu 100 % unangetastet (Arena-Scope).* | Dieser Chat & realer Code-Stand sagen: *Stage 11 (Commit `25f4215`, bereits auf `main` gemergt in `v1.6.2`) ändert `packages/core` gezielt für die wissenschaftlich validierte SR-5v5-Kalibrierung; Stages 6–12 ergänzten zudem `packages/core/src/builds/*` und `damage-distribution/*`.* – bitte klären, ob ADR-001 explizit auf „Arena-Features, UI-Reworks & `tools/validation/`“ eingegrenzt wird.

### ADR-002: Kein Bayesian Shrinkage auf angezeigten SR-Winrates
* **Kontext:** Arena nutzt Bayesian Shrinkage ($m=80/120$) gegen RNG-Outlier.
* **Entscheidung:** SR-Winrates bleiben ungeschrumpft (Raw WR).
* **Verworfene Alternative:** Globales Shrinkage in SR — verworfen, da Spieler in SR exakte Raw-Statistiken erwarten und große Sample-Sizes vorliegen.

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

### ADR-030: Bayesian Prior `60` & `(≥1% PR || ≥300 Games)` für SR-`HIGHEST_WR` (Stages 7–10)
* **Kontext:** Ein zu schwacher Prior (`35`) ließ `0.4%`/40g-Ausreißer gewinnen; eine starre `>= 1%`-PR-Hürde sperrte dagegen auf extrem populären Champions valide High-Sample-Builds aus (z. B. Kai'Sa `0.994%` / 555g / `58.9%` WR).
* **Entscheidung:** Bayesian Prior `60`, tiered `minHighestWrGames` (`15/20/30`), `(rawWeight >= 0.01 || games >= 300)` und strikte Pflicht `round4(winrate) > round4(mostPopular.winrate)`.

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

---

