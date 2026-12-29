# 4. Vollständige Mathematik, Algorithmen & Logik

## 4.1 Variablen- und Einheiten-Glossar

| Symbol | Bedeutung | Datentyp | Einheit / Bereich |
| :--- | :--- | :--- | :--- |
| $n$ | Anzahl beobachteter Spiele (`games`) | `number` (int) | $[0, \infty)$ |
| $w_{\text{raw}}$ | Rohe beobachtete Winrate (`rawWinrate`, Top-3-Rate in Arena) | `number` (float) | $[0, 1]$ |
| $w_{\text{prior}}$ | Prior-Winrate (Champion Base-WR oder gewichtetes Gruppenmittel) | `number` (float) | $[0, 1]$ |
| $w_{\text{adj}}$ | Bayesian-geschrumpfte Winrate (`adjustedWr`) | `number` (float) | $[0, 1]$ |
| $m$ | Prior-Gewicht / Pseudocount (`priorWeight`) | `number` (int) | Arena: $\{80, 120\}$; SR `HIGHEST_WR`-Ranking: $60$ |
| $p$ | Pickrate (`pickrate`, `pr`) | `number` (float) | $[0, 1]$ |
| $\Delta_{\text{raw}}$ | Rohes Paar-Synergie-Delta (`team.middle` `delta1` aus Lolalytics) | `number` (float) | $[-1, 1]$ |
| $\Delta_{\text{shrunk}}$ | Bayesian-geschrumpftes Paar-Synergie-Delta gegen $0$ | `number` (float) | $[-1, 1]$ |
| $S_{\text{trio}}$ | Kombinierter Trio-Synergie-Score (`synergyScore` / `Best Pick`) | `number` (float) | $[0.01, 0.99]$ |
| $c$ | LCU `cellId` eines Spielers in Champ Select | `number` (int) | $[0, 17]$ (Queue `1750`) |
| $T$ | `GLOBAL_LOGIT_TEMPERATURE` der SR-5v5-Engine | `number` (float) | `1.00` (Stage 11; zuvor `0.55`) |
| $\gamma_t$ | Train-kalibrierter Zeit-Bucket-Multiplikator für `computeSmoothedScalingCurve` | `number` (float) | `[4.6, 3.319, 0.327, 2.63, 2.844]` |
| $k_{\text{EB}}$ | Empirical-Bayes-Prior für den Train-Scaling-Index (`lateMinusEarlyLogit`) | `number` (int) | `50` Spiele |
| $\lambda_{\text{comp}}$ | L2-Regularisierung pro Sample in Modul C (`1.0 / trainN`) | `number` (float) | `3.26e-5` bei $N_{\text{train}} = 30.646$ |

## 4.2 Bayesian Shrinkage für Arena-Metriken

### Formel (`computeBayesianWinrate`)
$$
w_{\text{adj}} = \frac{n \cdot w_{\text{raw}} + m \cdot w_{\text{prior}}}{n + m}
$$

### Exakte Prior-Gewichte & Priors (`apps/frontend/src/utils/arena.ts`)
* **Augments:** $m = 120$ (`ARENA_AUGMENT_PRIOR_WEIGHT`), $w_{\text{prior}} = w_{\text{champ}}$ (Champion Base Top-3 WR).
* **Prismatic Items:** $m = 120$ (`ARENA_PRISMATIC_PRIOR_WEIGHT`), $w_{\text{prior}} = w_{\text{champ}}$ (Fallback: gewichtetes Gruppenmittel).
* **Core Build Paths:** $m = 80$ (`ARENA_CORE_PRIOR_WEIGHT`), $w_{\text{prior}} = \bar{w}_{\text{group}}$ (gewichtetes Mittel aller bereinigten Core Builds dieses Champions).
* **Situational Items & Boots:** $m = 80$ (`ARENA_SITUATIONAL_PRIOR_WEIGHT`), $w_{\text{prior}} = \bar{w}_{\text{group}}$.

### Gruppenmittel gegen Survivorship Bias (`computeWeightedMeanWinrate`)
$$
\bar{w}_{\text{group}} = \frac{\sum_{i} n_i \cdot \text{clamp}(w_i, 0, 1)}{\sum_{i} n_i}
$$
**Intuition:** Wer 2 Legendaries (Core Build) oder späte Situational Items fertigstellt, hat bereits mehrere Runden überlebt (Survivorship Bias $\Rightarrow \bar{w}_{\text{group}} > w_{\text{champ}}$). Würde man Core Builds gegen $w_{\text{champ}}$ schrumpfen, würden seltene Builds künstlich bestraft. Das Schrumpfen gegen $\bar{w}_{\text{group}}$ hält alle Core Builds auf demselben fairen Niveau.

### Durchgerechnetes Zahlenbeispiel (Bayesian Shrinkage)
Gegeben: Ein Arena-Core-Build-Pool eines Champions mit Gruppenmittel $w_{\text{prior}} = 0.570$ ($57.0\,\%$) und $m = 80$.
* **Fall A (Solides Meta-Build):** $n = 1644$, $w_{\text{raw}} = 0.585$ ($58.5\,\%$).
  $$
  w_{\text{adj}} = \frac{1644 \cdot 0.585 + 80 \cdot 0.570}{1644 + 80} = \frac{961.74 + 45.60}{1724} = \frac{1007.34}{1724} \approx 0.5843 \quad (58.4\,\%)
  $$
* **Fall B (Kleiner RNG-Ausreißer):** $n = 20$, $w_{\text{raw}} = 0.800$ ($80.0\,\%$).
  $$
  w_{\text{adj}} = \frac{20 \cdot 0.800 + 80 \cdot 0.570}{20 + 80} = \frac{16.0 + 45.6}{100} = 0.616 \quad (61.6\,\%)
  $$
  *(Statt trügerischer $80.0\,\%$ wird der Ausreißer auf $61.6\,\%$ gedämpft; zudem greift `isLowSample` bei $n < 25$.)*

### Low-Sample-Schwellen & Tooltip-Regel
* **Standard (Augments, Prismatics, Boots, Situational):** `isLowSample = true`, falls $n < 40$ (`ARENA_LOW_SAMPLE_MIN_GAMES`) oder $p < 0.004$ (`ARENA_LOW_SAMPLE_MIN_PR`).
* **Core Builds:** `isLowSample = true`, falls $n < 25$ (`ARENA_CORE_LOW_SAMPLE_MIN_GAMES`) oder $p < 0.0025$ (`ARENA_CORE_LOW_SAMPLE_MIN_PR`).
* **Tooltip-Anzeigeschwelle:** Der gelbe `Raw XX.X% (N games)`-Shrinkage-Hinweis im Tooltip erscheint **nur**, wenn `isLowSample === true` oder $|w_{\text{adj}} - w_{\text{raw}}| \ge 0.02$ ($\ge 2.0\text{ pp}$).
* **Numerische Stabilität:** Alle Eingaben werden mit `Number.isFinite` geprüft, Winrates auf $[0, 1]$ geclampt; bei $n + m \le 0$ wird $w_{\text{prior}}$ zurückgegeben (keine Division durch $0$). Laufzeit: $O(1)$ pro Eintrag, $O(K)$ für Gruppenmittel.

## 4.3 Arena Core-Build-Aggregation (Boot- & Anvil-Stripping)

Für jeden rohen `builtItemSet3`-Eintrag $c$ mit Item-Sequenz $I_c$:
1. Verwerfe $c$, falls $|I_c| < 2$, $n_c \le 0$ oder $\exists\, \text{id} \in I_c : \text{isArenaAnvilItemId}(\text{id})$ (IDs `220000`–`220011` sowie Regex auf `anvil`, `voucher`, `legendary ... item`, `prismatic item`, `stat bonus`).
2. Strippe alle Boots: $I'_c = [\text{id} \in I_c \mid \neg \text{isArenaBootItemId}(\text{id})]$. Behalte nur Sequenzen mit $2 \le |I'_c| \le 3$.
3. Gruppiere alle Einträge mit identischem Schlüssel $k = \text{join}(I'_c, \text{"\_"})$ über alle Boots-Varianten hinweg:
   $$
   n_k = \sum_{c \in G_k} n_c, \qquad p_k = \min\!\left(1, \sum_{c \in G_k} p_c\right), \qquad w_k = \frac{\sum_{c \in G_k} n_c \cdot w_c}{n_k}
   $$

### Durchgerechnetes Beispiel (Boot-Aggregation)
Ein 2-Item-Core `Voltaic Cyclosword → Hellfire Hatchet` tritt mit zwei Boot-Varianten auf:
* Mit Ionian Boots: $n_1 = 1000$, $p_1 = 0.045$, $w_1 = 0.590$
* Mit Plated Steelcaps: $n_2 = 644$, $p_2 = 0.0282$, $w_2 = 0.577$
$$
n_k = 1644, \qquad p_k = 0.0732\ (7.32\,\%), \qquad w_k = \frac{1000 \cdot 0.590 + 644 \cdot 0.577}{1644} = \frac{590 + 371.588}{1644} \approx 0.5849\ (58.5\,\%)
$$

## 4.4 Arena Trio-Synergie & `Best Pick` (`computeArenaTrioSynergyScore`)

In 3v3 Arena (6 Teams) ist ein „Win“ ein **Top-3-Finish** (Plätze 1–3, Baseline $50.0\,\%$, Durchschnitts-Platzierung $\#3.5$). Für einen Kandidaten $x$ und bis zu 2 reguläre Teammates $M = \{m_1, \dots, m_k\}$ ($k \in \{1, 2\}$, ohne Bravery und mit Guard $m_i \neq x$):

1. **Geschrumpftes Paar-Delta** für jeden Mate $m_i$ mit Paar-Spielen $n_i$ und rohem Delta $\Delta_{\text{raw},i}$ ($m_{\text{syn}} = 80$, `ARENA_SYNERGY_PRIOR_GAMES`):
   $$
   \Delta_{\text{shrunk}, i} = \Delta_{\text{raw}, i} \cdot \frac{n_i}{n_i + 80}
   $$
2. **Kombiniertes Delta** (Kalibrierungsfaktor $0.75$ bei 2 Mates gegen Überzählung korrelierter Paar-Effekte):
   $$
   \Delta_{\text{comb}} =
   \begin{cases}
   \Delta_{\text{shrunk}, 1} & \text{falls } k = 1 \\
   0.75 \cdot (\Delta_{\text{shrunk}, 1} + \Delta_{\text{shrunk}, 2}) & \text{falls } k = 2
   \end{cases}
   $$
3. **`Best Pick`-Score:**
   $$
   S_{\text{trio}}(x) = \text{clamp}\!\left(w_{\text{base}}(x) + \Delta_{\text{comb}},\; 0.01,\; 0.99\right)
   $$
4. **Geschätzte Trio-Top-3-Winrate (`estimateArenaTrioWinrate`):** Für $v \in \{1, 2, 3\}$ valide Champions im Trio mit allen $\binom{v}{2}$ Paaren $P$:
   $$
   \hat{w}_{\text{trio}} = \text{clamp}\!\left(\frac{1}{v}\sum_{i=1}^{v} w_i + \frac{1}{|P|}\sum_{(a,b)\in P} \Delta_{\text{shrunk}}(a,b),\; 0.01,\; 0.99\right)
   $$
5. **Farbcodierung des Synergie-Deltas (`getArenaSynergyDeltaClass`):**
   * $\Delta \ge +0.015$ ($+1.5\text{ pp}$): `text-emerald-400`
   * $-0.015 < \Delta < +0.015$: `text-zinc-400`
   * $\Delta \le -0.015$ ($-1.5\text{ pp}$): `text-rose-400`

### Durchgerechnetes Beispiel (2 Teammates)
Kandidat Ahri ($w_{\text{base}} = 0.540$) mit Mate 1 Zyra ($\Delta_{\text{raw},1} = +0.032$, $n_1 = 320$) und Mate 2 Garen ($\Delta_{\text{raw},2} = +0.020$, $n_2 = 80$):
$$
\Delta_{\text{shrunk},1} = 0.032 \cdot \frac{320}{320 + 80} = 0.0256, \qquad \Delta_{\text{shrunk},2} = 0.020 \cdot \frac{80}{80 + 80} = 0.0100
$$
$$
\Delta_{\text{comb}} = 0.75 \cdot (0.0256 + 0.0100) = 0.0267\ (+2.7\,\%), \qquad S_{\text{trio}} = 0.540 + 0.0267 = 0.5667\ (56.7\,\%)
$$

## 4.5 Automatischer 30-Tage-Build-Blend (`resolveArenaBuild` & `blendArenaBuildSnapshots`)

* **Champion-Stats:** Fallback auf 30-Tage-Dataset, sobald `currentPatch.games < 150` (`ARENA_MIN_PATCH_GAMES`).
* **Build-Snapshots:** Sobald `currentPatch.games < 2500` (`ARENA_BLEND_MIN_PATCH_GAMES`) und beide Snapshots Daten enthalten, werden Augments, Prismatics, Starters, Boots, Core Builds, Situational Items und Skill Max Orders **sample-gewichtet** gemischt:
  $$
  w_{\text{blend}} = \frac{n_{\text{cur}} w_{\text{cur}} + n_{30} w_{30}}{n_{\text{cur}} + n_{30}}, \qquad p_{\text{blend}} = \min\!\left(1, \frac{n_{\text{cur}} + n_{30}}{N_{\text{cur}} + N_{30}}\right)
  $$

## 4.6 Deterministische Queue-1750-Trio-Auflösung (`selectArenaLocalSubteam`)

Gegeben `myTeam` und `localPlayerCellId` $c_{\text{local}}$ (Sortierung der Ausgabe stets strikt nach `cellId` aufsteigend):
1. Falls `subteamId` / `playerSubteamId` $\in [1, 16]$ gesetzt ist und $1 \le |\text{matched}| \le 3$: wähle genau diese Gruppe.
2. Sonst, falls $|\text{myTeam}| \le 3$: wähle `myTeam`.
3. Sonst, falls $|\text{myTeam}| = 18$ (Queue `1750`, 6×3 Arena): berechne $g = \lfloor c_{\text{local}} / 3 \rfloor$ und wähle exakt $\{m \in \text{myTeam} \mid \lfloor c_m / 3 \rfloor = g\}$.
   * *Live-Verifikation:* $c_{\text{local}} = 15 \implies g = 5 \implies \{15, 16, 17\}$.
4. Sonst, falls $|\text{myTeam}| = 16$ (8×2 Arena): analog $g = \lfloor c_{\text{local}} / 2 \rfloor$.
5. **Fail-Safe:** Bei jeder anderen Lobby-Größe ausschließlich `[localMember]` zurückgeben.

## 4.7 Hover-/Lock-/Bravery-Prioritätsautomat & Smart-Situational-Filter

* **Slot-Auflösung (`resolveArenaSlotSelection`):**
  1. Abgeschlossene `pick`-Action (`completed === true`): prüfe Bravery (`champId <= 0` oder unbekannt in `knownChampionData`) $\to$ `locked: true`.
  2. Unvollendete `pick`-Action mit `championId > 0` oder Bravery (`< -1`) — **auch wenn `isInProgress === false`** (Ban-Phase!) $\to$ `hovered: true`.
  3. `championPickIntent` (`> 0` oder `< -1`) $\to$ `hovered: true`.
  4. `championId` (`> 0` oder `< -1`) $\to$ `hovered` falls Pick-Actions existieren, sonst `locked`.
* **18-Ban-Extraktion (`extractArenaAllBans`):** Sammelt `myTeamBans`, `theirTeamBans` und abgeschlossene `ban`-Actions, ignoriert strikt `cid <= 0` (insbesondere `-1` = „No Ban“), dedupliziert in stabiler Reihenfolge, Cap bei `ARENA_MAX_BANS = 18`.
* **Smart-Situational-Filter (`situationalFilter.ts`):**
  * Normalisiert Item-IDs via `normalizeOwnedItemId` (`@shakedown/core`, inkl. Ornn `baseItemId`) plus Arena-ID-Mapping (`22xxxx` $\leftrightarrow$ Basis-ID unter Ausschluss von Anvils `220000`–`220011`).
  * Filterprädikat vor `.slice(0, limit)` (`limit = 6` in SR/ARAM, `limit = 9` in Arena):
    $$
    \text{keep}(item) \iff \neg\Big(\text{isInCoreBuilds}(item) \land \text{isBuiltInLiveGame}(item)\Big)
    $$

## 4.8 Kalibrierte 5v5 SR Draft-Engine & Game-Length-Kurve (Stage 11, Validiert auf $N = 51.076$)

### 5v5 Logit-Aggregation (`packages/core/src/draft/scoring.ts` & `analysis.ts`)
Für einen vollständigen 5v5-Draft skaliert die Engine die drei Komponenten Basis-Winrate ($z_{\text{base}}$), 25 paarweise Matchups ($z_{\text{matchup}}$) und 20 paarweise Synergien ($z_{\text{synergy}}$) mit strikter Zero-Sum-Symmetrie ($\alpha_{\text{blue}} = 0$):
$$
z_{\text{total}} = T \cdot \Big(w_{\text{base}} \cdot z_{\text{base}} + w_{\text{matchup}} \cdot d_{5\text{v}5} \cdot z_{\text{matchup}} + w_{\text{synergy}} \cdot d_{5\text{v}5} \cdot z_{\text{synergy}}\Big)
$$
mit den in Stage 11 auf `CALIBRATED_DRAFT_PARAMS` festgelegten Parametern:
* **Temperatur:** $T = \texttt{GLOBAL\_LOGIT\_TEMPERATURE} = 1.00$ *(vorher `0.55`; konservative Rundung des Train-Optimums `1.0934` zur Korrektur des leicht zu steilen Validation-Slopes `0.9376` bzw. Holdout-Slopes `0.9060`)*.
* **Komponenten-Gewichte & Damping:** $w_{\text{base}} = 0.85$, $w_{\text{matchup}} = 1.33$, $w_{\text{synergy}} = 1.13$, $d_{5\text{v}5} = \texttt{interactionDamping} = 0.80$.
  * **Effektive 5v5-Gesamt-Multiplikatoren:** Base $= 0.850$, Matchup $= 1.33 \times 0.80 = 1.064$, Synergy $= 1.13 \times 0.80 = 0.904$ (Verhältnis Matchup/Base steigt von `0.80` auf `1.25`; Synergy/Base von `0.80` auf `1.06`).
  * **Mathematische Parität zur Post-Hoc-Regression:** Die 4-Parameter-Post-Hoc-Regression auf `balanced_30d` ($T = 0.55, d = 0.80$) ergab $\beta_{\text{base}} = 1.4677, \beta_{\text{matchup}} = 2.6779, \beta_{\text{synergy}} = 2.2726 \implies$ effektive Gewichte $0.807 / 1.178 / 1.000$. `shadow_pure_prediction_opt` ($T = 1.0934$) mit $d = 0.80$ trifft dies exakt ($0.929 / 1.165 / 0.993$); ohne $d = 0.80$ lägen Matchups/Synergien $+24\,\%$ zu hoch.
* **Bayesian & Reliability Priors:** `basePriorGames = 180`, `PAIR_RELIABILITY_K_LANE = 500` (vorher `450`), `PAIR_RELIABILITY_K_CROSS = 1400` (vorher `1500`).
* **Option-A-Empfehlungs-Heuristiken (UX-Safe):** `pickrateRefPct = 0.25%` (vorher `2.30%`), `lowPickratePenalty = 3.0` (`-3.00 ELO`, vorher `3.5`), `metaPresenceBonus = 0.25` (vorher `2.8`), `blindPickRiskWeight = 0.35` (unverändert), `blend30DaysBase = true` (immer aktiv bei `< 1.000` Games; `BLEND_30_DAYS_PRIOR_GAMES = 3000`).

### Kalibrierte Game-Length-Kurve (`computeSmoothedScalingCurve`, `analysis-view.ts`)
Für jedes der 5 Spielzeit-Buckets $t \in \{\text{0–20}, \text{20–25}, \text{25–30}, \text{30–35}, \text{35+}\}$ mit den auf Train geschätzten und auf Holdout bestätigten Faktoren $\gamma_t = [4.600,\; 3.319,\; 0.327,\; 2.630,\; 2.844]$:
$$
\text{rawShiftLogit}_t = \text{logit}\!\left(\text{clamp}\!\left(p_{\text{base}} + \frac{\text{rawDiffPct}_t}{100},\; 0.05,\; 0.95\right)\right) - \text{logit}(p_{\text{base}})
$$
$$
p_{\text{cal}, t} = \sigma\!\Big(\text{logit}(p_{\text{base}}) + \gamma_t \cdot \text{rawShiftLogit}_t\Big)
$$
mit Anzeigegrenzen `[25%, 75%]` (`MIN_ANCHORED_WINRATE_PCT = 25`, `MAX_ANCHORED_WINRATE_PCT = 75`) und proportional skalierten Tooltip-Shifts (`allyTempoShiftPct - enemyTempoShiftPct === tempoShiftPct`). Bewusste Fixierung $\alpha_t = 0$ (Zero-Sum-Symmetrie) und $\beta_t = 1$ (flache Verankerung bei neutralem Scaling).

### Empirische Validierungsergebnisse (`patch-16-24`, $N = 51.076$, Holdout $N = 10.215$)
* **Hauptmodell (`shadow_pure_prediction_opt` vs. `shakedown_prod_balanced`):**
  * **Validation ($N = 10.215$):** Log-Loss $0.68725 \to 0.68417$ ($\Delta\text{LL} = -0.00308$, $p = 0.0005$), ROC-AUC $0.5688 \to 0.5745$, ECE $2.30\,\text{pp} \to 0.34\,\text{pp}$.
  * **Versiegelter Holdout ($N = 10.215$):** Log-Loss $0.68822 \to 0.68523$ ($\Delta\text{LL} = -0.00300$, $p = 0.0005$), Brier Skill Score $+0.0098 \to +0.0157$, ROC-AUC $0.5615 \to 0.5715$ ($+1.00\,\text{pp}$), Trefferquote $54.52\,\% \to 55.35\,\%$ (`full_opt`: $55.48\,\%$), ECE $2.00\,\text{pp} \to 0.28\,\text{pp}$, Calibration Slope $1.696 \to 0.906$.
* **Ablation (Holdout):** Matchups abschalten $+0.00275$ ($p = 0.0005$), Synergien abschalten $+0.00096$ ($p = 0.0005$), `+ 30D Stabilize` $-0.00040$ ($p = 0.0005$), `prod_meta` signifikant schlechter als `balanced` ($+0.00008$, $p = 0.0035$).
* **Bonus-Module A–D (Holdout-bestätigt):**
  * *Modul A:* `pickrateRefPct` und `metaPresenceBonus` verschlechtern Log-Loss streng monoton; `pure_opt` schlägt `prod_balanced` in allen Kai'Sa- (`WR < 50%, PR >= 15%`) und Sion-Slices (`WR >= 51.5%, PR < 1%`).
  * *Modul B:* Bedingter Holdout-Log-Loss sinkt von $0.68523$ (`static_pure_opt`) auf $0.67897$ (`cal_curve`; `0–20m` AUC $0.6454$, `35+m` AUC $0.5771$).
  * *Modul C:* Alle 11 getesteten 5-Mann-Comp-Features sind `NOISE` (Holdout kombiniert: $\Delta\text{LL} = +0.00005$, $p = 0.8171$).
  * *Modul D:* Extrem-Tails präzise kalibriert (`<40%`: Pred $36.88\,\%$ vs. Emp $38.38\,\%$; `>=60%`: Pred $63.03\,\%$ vs. Emp $62.16\,\%$); Shapley-Rollen-Ranking (`Max-Fehler 3.33e-16`) verbessert alle 5 Rollen einzeln (ALL AUC $0.5287 \to 0.5335$, Q5–Q1 Spread $+7.36\,\text{pp} \to +8.37\,\text{pp}$).

## 4.9 Validierungs-Methodik, 1-Hop Active Seeding & Bonus-Analysen A–D (`tools/validation/`)

### A) Snapshot-, Collector- & Rate-Limiter-Architektur
* **Snapshot (`snapshot.ts`):** Lädt `current-patch.json` und `30-days.json` über `fetchDatasetWithFallback` aus `packages/core/src/dataset/dataset-loader.ts` (Primary: GitHub raw `datasets/v5`, Fallback: `bucket.draftgap.com`), berechnet `SHA-256` per `Bun.CryptoHasher`, friert `snapshotTimestampMs = Date.now()` *nach* Download ein und verweigert Überschreiben ohne `--force`.
* **Per-Host Rate-Limiter (`src/riot/rate-limiter.ts`):** Unabhängige Queue pro Host (`europe`, `asia`, `americas`, `sea`). Parst `X-App-Rate-Limit(-Count)` und `X-Method-Rate-Limit(-Count)`, wartet proaktiv mit `computeSafetyReserve(limit)`. Bei `429`: `Retry-After` + `250 ms` Jitter (`maxRateLimitRetries = 8`). Bei `5xx`/Timeout (`15.000 ms`): exponentieller Backoff (`maxServerRetries = 5`). Bei `401`/`403`: sofortiger Abbruch.
* **Stratifiziertes Seed-Sampling + begrenztes 1-Hop Active Seeding (`collector.ts`, `db.ts`):**
  * **Tier-Gewichte (`STRATIFIED_SEED_BUCKETS`):** `EMERALD` (IV–I) `65%` (`16.25%` je Division), `DIAMOND` (IV–I) `27%`, Apex (`MASTER`/`GRANDMASTER`/`CHALLENGER`) `8%`. Verwendet `entry.puuid` direkt; `/lol/summoner/v4/summoners/{summonerId}` nur als Fallback.
  * **4 strikte 1-Hop-Auslöse-Regeln:** Ein akzeptiertes Match reiht die 9 anderen Lobby-PUUIDs genau dann via `INSERT OR IGNORE` als `depth = 1` ein (unter Übernahme von `region`, `tier`, `division` des Ursprungs-Seeds), wenn: (1) `oneHopEnabled === true`, (2) `seed.depth === 0` (keine `depth=2`-Rekursion), (3) `!(seed.tier === "EMERALD" && seed.division === "IV")` (**Platin-Drift-Guard**), (4) Match akzeptiert wurde.
  * **Anti-Grinder-Caps & Scheduling:** `pending` `depth=1`-Seeds werden zuerst konsumiert (max. `--max-per-hop-seed`, Default `2`); anschließend frische `depth=0`-League-V4-Seeds (max. `--max-per-seed`, Default `4`).
  * **Match-Filter:** `info.queueId === 420`, `info.gameStartTimestamp >= manifest.snapshotTimestampMs`, `extractMajorMinor(info.gameVersion) === manifest.patchMajorMinor`, `info.gameDuration >= MIN_MATCH_DURATION_SECONDS` (`600` auf `cdc0138`; initial `300`), kein `gameEndedInEarlySurrender`, exakt 5 Blue + 5 Red mit bijektiver Rollenzuordnung `{TOP, JUNGLE, MIDDLE, BOTTOM, UTILITY}`, alle 10 `championId`s in `current-patch.json`, konsistente `win`-Flags.

### B) Verifiziertes `patch-16-24`-Audit (`matches.sqlite`, Read-Only-Abfrage)
| Kennzahl | Exakter Wert |
| :--- | :--- |
| Akzeptierte / Abgelehnte Matches | `51.076` akzeptiert / `1.999` abgelehnt (`96,23 %` Accept-Rate) |
| Top Reject-Reasons | `short_duration`: `1.548`, `pre_snapshot_leak`: `441`, `invalid_role_bijection`: `7`, `aborted_game`: `3` |
| Zeitspanne (UTC) & Build | `2026-12-12T10:43:33.020Z` .. `2026-12-13T18:14:20.930Z` (~31,5 Std.); 1 einziger Build `16.24.846.9498` (`0` B-Patch-Drift) |
| Match-Dauer | `600 s` – `3.649 s` (Mittelwert `1.711,30 s` = `28,52 min`) |
| Blue-Side-WR (Gesamt / Regionen) | Gesamt: `49.70%` \| `euw1`: `18.285` (`48.33%`), `kr`: `17.570` (`50.98%`), `na1`: `15.221` (`49.85%`) |
| Seed-Tier-Verteilung (Matches) | `EMERALD`: `27.079` (`53.02%`), `DIAMOND`: `12.836` (`25.13%`), `MASTER`: `10.135` (`19.84%`), `CHALLENGER`: `537` (`1.05%`), `GRANDMASTER`: `489` (`0.96%`) |
| Seed-Depth (Matches) | `depth=0`: `4.663` (`9.13%`), `depth=1`: `46.413` (`90.87%`) |
| Seeds (Total / Aktiv / Max / Avg) | `depth=0`: `18.391` / `1.947` / Max `4` / Avg `2.39` \| `depth=1`: `29.805` / `25.278` / Max `2` / Avg `1.84` \| Gesamt aktiv: `27.225` (Avg `1.88`) |
| Leakage / Patch / Platin-Drift-Guard | Pre-Snapshot: `0` (PASS) \| Patch-Mismatch: `0` (PASS) \| `EMERALD IV depth=1` Seeds: `0` (OK) |

### C) Train-Kalibrierte Shadow-Parameter (`report.md`, Hybrid Powell + Nelder-Mead, Objective Log-Loss)
* **`shadow_pure_prediction_opt` (`969` evals, `33.876 ms`, Train `0.68687 → 0.68316`, Val `0.68721 → 0.68417`):**
  `blend30DaysBase=true`, `temperature=1.0934`, `baseWeight=0.8498`, `matchupWeight=1.3314`, `synergyWeight=1.1352`, `basePriorGames=179.2`, `pairReliabilityKLane=501.2`, `pairReliabilityKCross=1396.3`, `blueSideOffsetLogit=+0.0046` *(Empfehlungs-Heuristiken aus)*.
* **`shadow_full_opt` (`1.410` evals, `30.903 ms`, Train `0.68706 → 0.68321`, Val `0.68725 → 0.68426`):**
  `blend30DaysBase=true`, `temperature=1.1083`, `baseWeight=0.8244`, `matchupWeight=1.3175`, `synergyWeight=1.1175`, `basePriorGames=201.3`, `pairReliabilityKLane=501.2`, `pairReliabilityKCross=1396.3`, `blueSideOffsetLogit=+0.0046`, `usePickrateDamping=true`, `pickrateRefPct=0.250`, `lowPickratePenalty=3.008`, `metaPresenceBonus=0.228`.
* **Post-Hoc 4-Parameter-Regression (Train):** `balanced` ($\alpha=+0.0039$, $\beta_{\text{base}}=1.4484$, $\beta_{\text{matchup}}=2.6758$, $\beta_{\text{synergy}}=2.2849$) | `balanced_30d` ($\alpha=+0.0041$, $\beta_{\text{base}}=1.4677$, $\beta_{\text{matchup}}=2.6779$, $\beta_{\text{synergy}}=2.2726$).
* **Split-Metadaten:** Deterministischer SHA-256(`seed:matchId`) Split (`DEFAULT_SPLIT_SEED = 20261212`), stratifiziert nach `(region, blue_win)`: Train `30.646`, Val `10.215` (Emp Blue WR `49.68%`), Holdout `10.215` (Emp Blue WR `49.71%`).

### D) Bonus-Analysen A–D: Vollständige Val- & Holdout-Ergebnisse (`bonus-report.md`)
*(Sämtliche Fits ausschließlich auf Train $N = 30.646$; `--unlock-holdout` evaluiert `holdoutConfirmation` einmalig read-only mit `fitModule{B,C}OnTrain` → `evaluateModule{B,C}OnSplit`.)*

#### Modul A — Archetypen (`Kai'Sa` vs. `Sion`) & 1D-Sweeps (`shadow_full_opt`)
| Slice | Split | $N$ | Emp WR [95% Wilson] | `prod_bal` (Pred / LL / AUC) | `pure_opt` (Pred / LL / AUC) |
| :--- | :--- | ---: | --- | --- | --- |
| Kai'Sa (`WR<50%, PR>=15%`) | Val | `2.837` | `47.09%` `[45.26%, 48.93%]` | `48.54%` (`+1.45 pp`) / `0.68662` / `0.5627` | `47.82%` (`+0.73 pp`) / `0.68447` / `0.5652` |
| Kai'Sa (`WR<50%, PR>=15%`) | Holdout | `2.852` | `49.16%` `[47.33%, 50.99%]` | `48.36%` (`-0.80 pp`) / `0.68746` / `0.5639` | `47.52%` (`-1.64 pp`) / `0.68404` / `0.5756` |
| `PR>=12% & WR<48.5%` | Val | `903` | `46.62%` `[43.39%, 49.88%]` | `48.32%` (`+1.69 pp`) / `0.68317` / `0.5890` | `47.45%` (`+0.83 pp`) / `0.67762` / `0.5921` |
| `PR>=12% & WR<48.5%` | Holdout | `952` | `46.85%` `[43.70%, 50.02%]` | `48.05%` (`+1.20 pp`) / `0.68499` / `0.5725` | `46.99%` (`+0.14 pp`) / `0.67750` / `0.5911` |
| Sion (`WR>=51.5%, PR<1.0%`) | Val | `1.044` | `51.44%` `[48.41%, 54.46%]` | `49.49%` (`-1.94 pp`) / `0.68744` / `0.5745` | `51.20%` (`-0.24 pp`) / `0.68386` / `0.5798` |
| Sion (`WR>=51.5%, PR<1.0%`) | Holdout | `1.076` | `49.26%` `[46.28%, 52.24%]` | `49.41%` (`+0.15 pp`) / `0.68905` / `0.5498` | `50.99%` (`+1.73 pp`) / `0.68538` / `0.5683` |
| Sion (`WR>=52.0%, PR<2.0%`) | Val | `946` | `50.74%` `[47.56%, 53.92%]` | `49.49%` (`-1.25 pp`) / `0.68654` / `0.5693` | `51.53%` (`+0.79 pp`) / `0.68239` / `0.5769` |
| Sion (`WR>=52.0%, PR<2.0%`) | Holdout | `939` | `53.25%` `[50.05%, 56.42%]` | `49.73%` (`-3.52 pp`) / `0.68684` / `0.5752` | `52.14%` (`-1.10 pp`) / `0.67805` / `0.5908` |

*(Hinweis: `WR<50% & PR>=20%` hatte `N=0` im Patch.)*
* **1D-Sweep `pickrateRefPct` (`[0, 0.25, 0.5, 1.0, 1.5, 2.3]`):** Global Log-Loss steigt monoton Val `0.68418 → 0.68450` (AUC `0.5745 → 0.5729`, Sion-Residual `-0.29 pp → -2.08 pp`), Holdout `0.68524 → 0.68539` (AUC `0.5715 → 0.5710`).
* **1D-Sweep `metaPresenceBonus` (`[0, 0.25, 0.5, 1.0, 2.0, 2.8]`):** Global Log-Loss steigt Val `0.68426 → 0.68444`, Holdout `0.68531 → 0.68590`.

#### Modul B — Game-Length-Kurve & Train-Only EB-Scaling-Index ($k = 50$)
$$
\text{lateMinusEarlyLogit}_{c,r} = \text{logit}\!\left(\frac{W_{\ge 30\text{m}} + 25}{G_{\ge 30\text{m}} + 50}\right) - \text{logit}\!\left(\frac{W_{< 25\text{m}} + 25}{G_{< 25\text{m}} + 50}\right)
$$
* **Gesamt-Log-Loss (`computeSmoothedScalingCurve`, `statsByTime[0..4]`):**
  * **Validation:** `prod_balanced` `0.68725 → 0.68518` (`prod_curve`) | `pure_opt` `0.68417 → 0.68226` (`pure_opt_curve`) → **`0.67955`** (`cal_curve` mit Train-$\gamma_t$).
  * **Holdout:** `prod_balanced` `0.68822 → 0.68562` (`prod_curve`) | `pure_opt` `0.68523 → 0.68279` (`pure_opt_curve`) → **`0.67897`** (`cal_curve`).
* **5 feine Zeit-Buckets (Train $\gamma_t$ & `cal_curve` LL / AUC):**
  * `0–20m`: $\gamma_t = +4.600$ | Val `0.65928 / 0.6487` | Holdout `0.65789 / 0.6454`
  * `20–25m`: $\gamma_t = +3.319$ | Val `0.67056 / 0.6158` | Holdout `0.66883 / 0.6220`
  * `25–30m`: $\gamma_t = +0.327$ | Val `0.68281 / 0.5810` | Holdout `0.68097 / 0.5909`
  * `30–35m`: $\gamma_t = +2.630$ | Val `0.68736 / 0.5636` | Holdout `0.68893 / 0.5576`
  * `35+m`: $\gamma_t = +2.844$ | Val `0.68292 / 0.5764` | Holdout `0.68373 / 0.5771`
* **Kreuztabelle (`teamScalingDiff` Q1 vs. Q5 × Dauer):**
  * **Val:** Q1 (`-0.8521`) fällt von `57.88%` (`<25m`, `n=565`) auf `35.09%` (`>=35m`, `n=285`); Q5 (`+0.8392`) steigt von `42.64%` (`<25m`, `n=537`) auf `53.10%` (`>=35m`, `n=290`).
  * **Holdout:** Q1 (`-0.8435`) fällt von `58.60%` (`<25m`, `n=558`) auf `39.66%` (`>=35m`, `n=295`); Q5 (`+0.8665`) steigt von `42.04%` (`<25m`, `n=540`) auf `56.52%` (`>=35m`, `n=299`).

#### Modul C — 5-Mann-Comp-Residual-Test (DDragon `16.24.1`, `173` Champions + Repo-Tags)
* **11 Features** (Train-z-standardisiert, L2 `3.26e-5` pro Sample, Paired Bootstrap $B=2000$): `fullAdVsTank`, `fullApVsTank`, `damageImbalance`, `frontlineDiff`, `repoFrontlineDiff`, `noFrontlineFlag`, `rangeDiff`, `rangedCountDiff`, `scalingDiff`, `highCcDiff`, `healScoreDiff` (wobei Repo-Tags `TANK_CHAMPIONS`, `FRONTLINE_BRUISERS`, `HIGH_CC_CHAMPIONS`, `HEAVY_HEAL_CHAMPIONS`, `MODERATE_HEAL_CHAMPIONS` aus `apps/frontend/src/utils/matchCallouts.ts` stammen).
* **Ergebnis:** **11/11 Einzelfeatures + COMBINED = `NOISE` auf Validation UND Holdout.**
  * **Validation COMBINED:** `LL 0.68436`, `ΔLL = +0.00019 [-0.00023, +0.00061]`, `p = 0.3813`, `ΔAUC = -0.0001`.
  * **Holdout COMBINED:** `LL 0.68528`, `ΔLL = +0.00005 [-0.00037, +0.00049]`, `p = 0.8171`, `ΔAUC = -0.0003`.

#### Modul D — 12-Bucket-Tail-Kalibrierung & Additive Shapley-Rollen-Zerlegung
* **Extrem-Buckets (`shadow_pure_prediction_opt`):**
  * `<40%`: Val (`N=880`) Pred `36.65%` vs. Emp `38.41%` (`+1.76 pp`) | Holdout (`N=826`) Pred `36.88%` vs. Emp `38.38%` (`+1.49 pp`, CI `[35.12%, 41.74%]`).
  * `>=60%`: Val (`N=740`) Pred `63.20%` vs. Emp `63.51%` (`+0.32 pp`) | Holdout (`N=703`) Pred `63.03%` vs. Emp `62.16%` (`-0.87 pp`, CI `[58.52%, 65.67%]`).
* **Shapley-Slot-Attribuierung:** `slotDiff_r` teilt Direct-Lane (`1.0 × M(B_r, R_r)`), Cross-Matchups (`0.5 × sum`), Duos (`0.5 × sum`) und Base (`1.0 × diff`) exakt additiv auf ($\sum_{r=0}^4 \text{slotDiff}_r = z_{\text{total}} - \alpha_{\text{blue}}$, Max-Fehler Val `4.44e-16` / Holdout `3.33e-16`):

| Rolle | Val `prod` AUC | Val `pure_opt` AUC (Spread) | Holdout `prod` AUC | Holdout `pure_opt` AUC (Spread) |
| :--- | ---: | --- | ---: | --- |
| `TOP` | `0.5282` | `0.5333` (`+8.47 pp`) | `0.5283` | `0.5352` (`+9.35 pp`) |
| `JGL` | `0.5328` | `0.5333` (`+7.34 pp`) | `0.5258` | `0.5290` (`+6.51 pp`) |
| `MID` | `0.5380` | `0.5463` (`+11.26 pp`) | `0.5279` | `0.5311` (`+8.71 pp`) |
| `BOT` | `0.5408` | `0.5424` (`+11.11 pp`) | `0.5288` | `0.5346` (`+8.91 pp`) |
| `SUP` | `0.5225` | `0.5256` (`+5.78 pp`) | `0.5331` | `0.5382` (`+8.86 pp`) |
| **`ALL`** (`51.075`) | `0.5325` (`+8.31 pp`) | **`0.5362`** (`+9.04 pp`) | `0.5287` (`+7.36 pp`) | **`0.5335`** (`+8.37 pp`) |

## 4.10 Empirische SR/ARAM Item-Builds, Runen, Summoners & Skill-Anomalien (Stages 4A–12)

### A) Empirische 3-Legendary-Aggregation (`apps/dataset/src/item-builds.ts` & `lolalytics/build-itemset.ts`)
1. **Endpoint:** `https://a1.lolalytics.com/mega/?ep=build-itemset&v=1&patch=${patch}&c=${slug}&lane=${lane}&tier=emerald_plus&queue=ranked&region=all` (3 Retries mit `250 * 2^attempt + jitter`, `10s` Timeout; 30D-Fetch nur bei `needsThirtyDayBuildSnapshot`).
2. **Aggregation (`itemSet3 + itemSet4 + itemSet5`):**
   * Exakte Kaufreihenfolge (`a_b_c`, **niemals** alphabetisch sortiert); Ornn-IDs (`7000..7049`) auf Basis-ID normalisiert; Tear-Familie über `TEAR_FAMILY_MAP` (`3040→3003`, `3042→3004`, `3121→3119`).
   * Strippt Boots, Support-Quest-Items (`3865..3877`, `from.includes("3867")`, `GoldPer && Lane`) und Items `< 1500g` (`MIN_CORE_ITEM_GOLD`).
   * Verwirft jede Kombi mit Mejai's (`3041`) oder Verletzung der 6 `MUTUAL_EXCLUSION_GROUPS` (`lifeline`, `armor_pen`, `blight`, `tear`, `hydra`, `immolate`).
   * Fallback auf `builtBootSet3` + Slot-Synthese nur, falls `ep=build-itemset` keinen Pfad mit `games >= minPathGames` (`15` bei `< 500` Games, sonst `25`) liefert.

### B) `extractCoreBuilds`-Schwellen, Bayesian `HIGHEST_WR` & Display-Order-Hinweis
* **`MAX_CORE_BUILDS = 5`**, **`BAYESIAN_PRIOR_GAMES = 60`**, **`BAYESIAN_PRIOR_WR = 0.5`**:
  $$
  \text{bayesianScore}(n, w) = \frac{n \cdot w + 60 \cdot 0.5}{n + 60}
  $$
* **`HIGHEST_WR` (Popularity-Penalty-Fix, Stage 10):** Kandidat $\neq$ `MOST_POPULAR` gewinnt nur bei:
  * `(rawWeight >= 0.01 || games >= 300)` **AND** `games >= minHighestWrGames` (`15` / `20` / `30` bei `totalCoreGames < 500` / `< 1000` / `>= 1000`) **AND** `round4(winrate) > round4(mostPopular.winrate)`.
  * Rankt per `bayesianScore` absteigend; gespeichert und angezeigt wird immer die echte Raw-Winrate.
* **`ALT_STYLE` (unterschiedliches 1. Item):** `(rawWeight >= 0.008 || games >= 0.1 * mostPopular.games)` **AND** `games >= minAltStyleGames` (`15` / `25` / `40`). Keine harte Obergrenze für die Anzahl der `ALT_STYLE`-Einträge innerhalb der 5 Builds.
* **Same-1st-Item Cap:** Sobald mindestens 1 `ALT_STYLE`-Build existiert, werden Pfade mit `items[0] === mostPopular.items[0]` auf maximal **`3`** Zeilen gekappt; Same-1st-Item-Floor: `games >= minPathGames && (rawWeight >= 0.02 || games >= 0.15 * mostPopular.games)`.
* **Wichtige Schicht-Trennung (Dataset vs. Frontend):** `item-builds.ts` gibt `[0: MOST_POPULAR, 1: HIGHEST_WR?, ...tail sortiert nach games desc]` aus. Die **UI-Anzeige** in SR/ARAM (`apps/frontend/src/utils/coreBuildSort.ts`, seit `v1.6.1`) sortiert alle 5 Zeilen **strikt nach Pickrate absteigend** und platziert `Best WR` an seiner natürlichen PR-Position (bzw. `Popular · Best WR` in Zeile 1).

### C) Weitere Build-Extraktionsregeln (`item-builds.ts`)
* **Starters (`MAX_STARTERS = 3`) & Boots (`MAX_BOOTS = 3`):** `#1` immer (Boots `>= 5g`), `#2–#3` nur bei `pickrate >= 0.03 && games >= 20` (bzw. `0.04 && 10` bei `totalGames < 400`). Duplikat-Potions bleiben in `itemIds` für den Stack-Badge erhalten.
* **Support Upgrades (`MAX_SUPPORT_UPGRADES = 3`):** `#1` bei `>= 5% PR && >= 15g` (`10g` bei `< 400`), `#2–#3` bei `>= 4% PR && >= 20g` (`5% / 10g` bei `< 400`). Support-Slot-Shifting (`s1..s3 → s2..s4`) bei `s1.questPr >= 0.25 || (validPr1 < 0.15 && validPr2 >= 0.25)`.
* **Situational Items (`MAX_SITUATIONAL_ITEMS = 15`):** Rankt per `pickrate * (0.55 + Math.max(0, winrate - 0.45))` (Ausschluss von `coreBuilds[0]` + Nachfüllen über `popularItem`).
* **Rune Pages (`MAX_RUNE_PAGES = 4`):** Streng DDragon-validiert (Keystone, Primary-Slots 1–3, Secondary aus anderem Tree/2 verschiedenen Slots, 3 gültige Shard-Reihen); `#2–#4` nur bei `(pickrate >= 0.05 && games >= 50) || (games >= 0.15 * firstPage.games && games >= 30)`.
* **Summoner Pairs (`MAX_SUMMONER_PAIRS = 3`):** Flash (`"4"`) wird immer an Position 0 sortiert; `#2–#3` bei `pickrate >= 0.02 && games >= minPairGames` (`min(20, max(5, round(totalGames * 0.015)))`).
* **30D-Snapshot-Regel (`needsThirtyDayBuildSnapshot` & `resolveRoleBuild`):** Dual-Snapshot (`thirtyDays`) wird gespeichert und genutzt, wenn `currentPatch` fehlt, `< 1000` Games (`LOW_SAMPLE_PATCH_GAMES_THRESHOLD`) hat oder `coreBuilds.length === 0` bzw. (im Scraper) `runePages.length === 0` (`MIN_PATCH_SNAPSHOT_GAMES = 15`, `FALLBACK_MIN_ROLE_GAMES = 30`).

### D) Rezept-Evaluation, Lv 1–11 Skill-Anomalien & Alternative Max Orders (`packages/core/src/builds/`)
* **`evaluateItemRecipe` (`itemBuilds.ts`):** Matcht zuerst **direkte** Komponenten gegen das Live-Inventar (verhindert, dass ein bereits fertiges Epic-Item von losen Basis-Items umgangen wird), danach rekursiv `consumeSubcomponentGold` für `remainingGold`, `requiredCount` und `ownedCount`.
* **`analyzeSkillOrder` (`skillAnomalies.ts`):** Benötigt `sequence.length >= 7` (bevorzugt `qwik.skill15` mit **11 Einträgen**, Fallback `skill10`/`skill6`):
  * `early_split`: Basis-Skill $\neq$ `firstMaxSlot` erreicht Rank `2..4` mit mindestens einem freiwilligen Rank-Up (`ranksBefore[firstMaxSlot] < Math.min(5, Math.ceil(level / 2))`) vor `firstMaxLevel` → Badge `{pausedRank}× {candidate} → {firstMaxSlot} MAX` (UI: `Max`), Pivot-Level markiert.
  * `4/4/1`-Split-Fallback: Wenn bis Lv 10–11 kein Basis-Skill Rank 5 erreicht und `ranks.R < 3`, gilt der letzte Rank-4-Skill als `firstMaxSlot`.
  * `early_double` (sekundär): 2. Punkt in einen Basis-Skill auf Lv 3 vor Freischalten des 3. Basis-Skills auf Lv 4 → Badge `2× {slot} @ LV3`.
* **`skillMaxOrders` & `resolveActiveSkillOrderView` (`item-builds.ts`, `skillOrder.ts`, `ChampionBuildsView.tsx`):** Bis zu `MAX_SKILL_MAX_ORDERS = 3` distinct Max Orders, jede gepaart mit eigener passender `earlySkillOrder` (`findBestSkillSequenceInRows`). Matching-Kaskade in `doesSkillSequenceMatchMaxOrder` / `inferSkillOrderFromSequence`: (1) `full`-Match (`firstMax === order[0]` **und** `secondHint === order[1]` falls eindeutig; Udyr `R`-Stance zählt bei `counts.R === 5` bzw. `>= 3` ebenfalls als gültige `firstMax`/`secondHint`), (2) `first`-Match (`firstMax === order[0]`), (3) sonst `undefined` statt widersprüchlicher Sequenz. `resolveActiveSkillOrderView` schützt im Frontend auch Legacy-Datasets (blendet `snapshot.earlySkillOrder` bei Nicht-Übereinstimmung aus und zeigt es erst bei Klick auf die passende `Alt Max`-Order).
  * *Verifiziertes Live-Audit (`16.24.1`, `v1.5.4`, vor Scraper-Fix):* **12 / 859** SR First-Max-Widersprüche (u. a. **Shaco JGL** `110.053g`: `W>E>Q` `36.5% / 54.2% WR` vs. `Lv 1–11 = E>Q>W` `26.5% / 49.5% WR`; **Kog'Maw MID** `12.486g`: `W>E>Q` `41.8% / 54.0% WR` vs. `Lv 1–11 = E>Q>W` `29.8% / 51.0% WR`; Rammus SUP `1.991g`, Alistar TOP `1.646g`, Nasus SUP `1.290g`, Volibear SUP `582g`, Rek'Sai MID `503g`, Udyr BOT `169g` mit `R_count=1`, Kennen JGL `126g`, Thresh JGL `111g`, Anivia JGL `32g`, Lulu JGL `31g` — *Udyr TOP/MID/SUP/ARAM hatten `R_count=6` und stimmten überein!*), **14** SR Second-Max-Inversionen (u. a. **Urgot** auf allen 5 Rollen: `W>Q>E` `56.0% / 53.8% WR` vs. `E-W-Q-W-W-R-W-E-W-E-R`), **0 / 173** echte ARAM First-Max-Widersprüche.
  * Frontend-Anzeige-Gates für Alternativen: `MIN_ALT_SKILL_MAX_PICKRATE = 0.05`, `MIN_ALT_SKILL_MAX_GAMES = 100`, WR-Highlight ab `SIGNIFICANT_ALT_SKILL_WR_GAIN = 0.01` (`+1.0 pp`).

## 4.11 Lokale Match-Phasen-Erkennung, Live-Spell-Mapping, Runen-Matching & Unabhängige Rollen-Anteile

### A) Robuste Match-Phasen-Zustandsmaschine (`matchPhase.ts` & `App.tsx`)
Da LCU in `< 1 s` von `ChampSelect` durch `GameStart` direkt in `InProgress` springen kann, kombiniert `resolveEffectiveMatchPhase` beide Signale:
* **`"in_game"`:** Live Client API online (`snapshot.phase !== "not_in_game"`) **UND** (`gameTime > 0.1` **ODER** ein Event mit `eventName === "GameStart"` ist vorhanden).
* **`"loading"`:** Live Client API online mit `gameTime <= 0.1` ohne `GameStart`-Event **ODER** Live Client API noch offline bei `lcuGameflowPhase ∈ {"GameStart", "InProgress"}`.
* **`"not_in_game"`:** Alle übrigen Fälle (inkl. `ChampSelect`, `PreEndOfGame`, `WaitingForStats`, `EndOfGame`, `Lobby`, `None`).
* **Einmalige Auto-Switch-Guards pro Match (`App.tsx`):** `matchSeq` inkrementiert nach Verlassen eines Matches; `autoSwitchedAnalysisMatchSeq` wechselt SR im Loading Screen genau `1×` zu `Analysis` (ruft `syncGameflowRolesIfNeeded()`), `autoSwitchedInGameBuildsMatchSeq` wechselt genau `1×` zu `Builds` (inkl. Late-Join, `matchEnteredInGameSeq` blockt späteres Zurückspringen auf `Analysis`). In Champ Select steuern `autoSwitchedBuildsSeq` (eigener Lock-In) und `autoSwitchedAllAlliesBuildsSeq` (alle Allies gelockt) den SR-Wechsel zu `Builds` — manuelle Tab-Klicks danach werden nie überschrieben.

### B) Sprachunabhängiges Summoner-Spell-Mapping (`apps/frontend/src-tauri/src/live_client.rs`)
`resolve_summoner_spell_id(raw_display_name, display_name)` wertet primär per case-insensitivem Substring-Match `rawDisplayName` aus (`match_spell_key`), erst danach `displayName` (`match_spell_display_name`, EN/DE-Fallback):

| Substring in `rawDisplayName` | Spell-ID | Display-Name-Fallback (EN / DE) |
| :--- | :---: | :--- |
| `summonerflash` | `4` | `flash` / `blitz` |
| `summonerdot` | `14` | `ignite` / `entzünden` |
| `teleport` *(inkl. `S12_SummonerTeleportUpgrade`)* | `12` | — |
| `summonersmite` *(inkl. `S5_SummonerSmite*` / `Avatar*`)* | `11` | `smite` / `zerschmettern` |
| `summonerhaste` | `6` | `ghost` / `geist` |
| `summonerheal` | `7` | `heal` / `heilung` |
| `summonerbarrier` | `21` | `barrier` / `barriere` |
| `summonerexhaust` | `3` | `exhaust` / `erschöpf` |
| `summonerboost` | `1` | `cleanse` / `läuter` |
| `summonersnowball` | `32` | `snowball` / `mark` / `markieren` |

Defensives Parsing via `#[serde(default)]` und `Option<...>` in `RawAllGameData` / `RawFullRunes` / `RawPlayerRunes` / `RawSummonerSpells` (IDs `<= 0` gefiltert; leere Runen-/Spell-Objekte werden `None`).

### C) Live-Runen-/Spell-Matching & Polling-Entkopplung (`apps/frontend/src/utils/liveBuildMatch.ts`)
* **Gleichheits-Memos (`LiveGameContext.tsx`):** `activePlayerRunes` (`areLiveRunesEqual`), `activePlayerSummonerSpellIds` (`areNumberArraysEqual`), `liveRoleByChampKey` (Map-Inhaltsvergleich) und `activeInventoryIds` (`areNumberArraysEqual`) entkoppeln reine `gameTime`/`CS`/`kills`-Ticks von UI-Selection-Effekten, geben aber jede reale Hydration (z. B. `null → partial → full`, Item-Kauf/-Upgrade) sofort weiter.
* **Matching & Off-Meta-Fallback:** `findMatchingRunePageIndex` ignoriert die Reihenfolge der `secondaryPerks` und prüft Primary/Secondary/Shards; `findMatchingSummonerIndex` ist D/F-Swap-invariant (`[12, 4]` matcht `["4", "12"]`). Bei `-1` (Off-Meta) erzeugt `buildSyntheticEquippedRunePage` eine vollständige `RunePageEntry` für den `Equipped (This Match)`-Tab und `buildCardCanvas.ts`.

### D) Duale Rollen-Wahrscheinlichkeits-Quellen (`apps/frontend/src/components/draft/Pick.tsx`)
* **Auto-Pills direkt auf ungelockten Opponent-Kacheln:** Nutzen weiterhin die team-bedingte Inferenz (`opponentSlotRoleProbabilities()`), begrenzt auf Top-1 oder (bei `2. Rolle >= 0.1`) Top-2 (`visibleOpponentAutoPills`).
* **5-Rollen-Popover (`RoleProbabilitySelector` in `Pick` & `PickSlotMenuItems`):** Nutzt die unabhängige Champion-Rollen-Verteilung aus dem Dataset (`getChampionDatasetRoleShares`):
  $$
  s_r = \frac{\text{statsByRole}[r].\text{games}}{\sum_{j \in \text{ROLES}} \text{statsByRole}[j].\text{games}}
  $$
  *(Fallback auf `dataset30Days()` nur, falls `currGames < 200`, analog `DraftAnalysisContext.tsx`).* Formatierung via `formatRoleSharePercent`: `0` Spiele → `"—"`, `0 < s_r < 0.01` → `"<1%"`, `s_r >= 0.01` → `${Math.round(s_r * 100)}%`.

## 4.12 Classic ARAM Pipeline, Benchmaxxing-Mathematik, SR All Random Hybrid & Custom-Game-Allowlist (`v1.5.0`)

### A) Dedizierte 1-Request-ARAM-Scraper-Pipeline (`apps/dataset/src/aram.ts`, `qwik.ts`, `item-builds.ts`, `static-game-data.ts`)
* **Quelle:** Exakt 1 Request pro Champion an `https://lolalytics.com/lol/<slug>/aram/build/?tier=emerald_plus&region=all&patch=<patch>` (sowie `patch=30` für `aram-dataset-30-days.json`, `version: "30"` analog SR) über `fetchLolalyticsModeQwikChampion(..., "aram")` (`maxAttempts = 4`, `12s` Timeout, Backoff-Retry bei `429`/`5xx`, `undefined` bei `404`). **Keine** Calls auf `a1.lolalytics.com/mega/?ep=build-team` oder `ep=build-itemset` (`BUG-043`).
* **Qwik-Root & Robustheit:** `extractQwikData(text, { requireEnemy: false })`, da ARAM-Qwik-Roots keinen `enemy`-Key enthalten; fehlendes `skill6` (z. B. Aphelios/Udyr) oder fehlende Current-Patch-Daten lassen `earlySkillOrder` / `currentPatch` sauber `undefined` statt den Champion/Lauf abzubrechen.
* **Unkalibrierte WR & Roh-Damage-Skala:** `aram-dataset.json` speichert die echte beobachtete ARAM-WR (`round4(clamp01(wrPct / 100))`) **ohne** `removeRankBias(...)` sowie `avgWinrate` (spielgewichtetes Tier-Mittel). `normalizeDamageProfile` behält exakt die rohe Lolalytics-Skala von SR `ChampionDamageProfile` (`physical`, `magic`, `true`).
* **Map-12-Filter (`ARAM_BUILD_EXTRACTION_OPTIONS`):** `mapId: "12"`, `includeSupportUpgrades: false`, `allowSupportSlotShift: false`, `allowedSpellModes: ["CLASSIC", "ARAM"]`. Gegen DDragon `16.24.1` verifiziert: `item.maps["12"] === true` behält Map-12-exklusive Items wie **ARAM Hubris (`126697`)** und **Guardian-Starter (`2051` Horn, `3112` Orb, `3177` Blade, `3184` Hammer)** in `starters` (`950g < MIN_CORE_ITEM_GOLD = 1500g` → automatisch aus `coreBuilds` rausgehalten), während SR-only (`3041`, `3865`, `3010`, `6697`) und Arena-only (`223006`) rausfliegen. `coreBuilds` wird ohne `ep=build-itemset` aus `builtBootSet3` + `item1`–`item5` gefüllt.
* **Pipeline-Reihenfolge & Isolation:** `aram-item-builds.json` wird **vor** `static-game-data.json` generiert (`index.ts`), damit `buildItemMetaMap` und `resolveOrnnBaseItemId` `maps["12"] === true` inkl. `item.from`-Rekursion und `aramItemBuilds`-Referenzen indizieren. `buildSummonerSpellsMap` akzeptiert `"ARAM"` (`32` Mark/Snowball, `13` Clarity). ARAM-Skill-Orders landen **ausschließlich** in `aram-item-builds.json`, niemals in `staticGameData.skillOrders`.

### B) Kalibrierte ARAM-Team-WR & Counterfactual-Bench-Deltas (`apps/frontend/src/utils/aramBench.ts`)
* **30-Tage-Fallbacks:** Champion-Stats fallen bei fehlendem Eintrag oder `games < ARAM_MIN_PATCH_GAMES` (`150`) auf `aramDataset30Days` zurück (inkl. Damage-Profil-Fallback bei `rawTotal <= 0`). Build-Snapshots fallen via `resolveAramBuild` bei `< ARAM_BUILD_MIN_PATCH_GAMES` (`LOW_SAMPLE_PATCH_GAMES_THRESHOLD = 1000`) oder `coreBuilds.length === 0` auf `thirtyDays` zurück.
* **Rohwert-gewichtete Team-Damage-Balance (`computeAramTeamDamageBalance`):** Summiert die rohen `damageProfile.{physical, magic, true}`-Werte aller gültigen Ally-Champions (damit High-Damage-Carries realistisch stärker gewichten als Low-Damage-Tanks):
  $$
  p_{\text{phys}} = \frac{\sum d_{\text{phys}}}{D_{\text{tot}}}, \quad p_{\text{mag}} = \frac{\sum d_{\text{mag}}}{D_{\text{tot}}}, \quad p_{\text{true}} = \frac{\sum d_{\text{true}}}{D_{\text{tot}}}, \quad D_{\text{tot}} = \sum (d_{\text{phys}} + d_{\text{mag}} + d_{\text{true}})
  $$
  Skew-Erkennung: `p_phys >= 0.65` → `neededType = "magic"` (`"Heavy AD · Needs AP"`); `p_mag >= 0.65` → `neededType = "physical"` (`"Heavy AP · Needs AD"`). Gegner-Adapter `toEnemyTeamDamageSummary` nutzt `>= 0.82` (`FULL_AD`/`FULL_AP`) bzw. `>= 0.72` (`HEAVY_AD`/`HEAVY_AP`).
* **Stetige Damage-Skew-Penalty (`computeDamageSkewPenalty`):** Mit $d_{\max} = \max(p_{\text{phys}}, p_{\text{mag}})$:
  $$
  \text{penalty}(d_{\max}) =
  \begin{cases}
  0 & \text{falls } d_{\max} \le 0.65 \\
  0.02 \cdot \dfrac{d_{\max} - 0.65}{0.85 - 0.65} & \text{falls } 0.65 < d_{\max} < 0.85 \\
  0.02 & \text{falls } d_{\max} \ge 0.85
  \end{cases}
  $$
* **Log-Odds-zentrierte Team-Winrate (`estimateAramTeamWinrate`):** Zentriert jede Ally-Winrate auf `aramDataset.avgWinrate` (bzw. `aramDataset30Days.avgWinrate`, Fallback `0.50`) gegen Emerald+-Inflation (`WR_EPS = 1e-4`):
  $$
  \text{EstWR}(T) = \text{clamp}\!\left(\sigma\!\left(\sum_{c \in T} \big(\text{logit}(w_c) - \text{logit}(w_{\text{avg}})\big)\right) - \text{penalty}(d_{\max}(T)),\; 10^{-4},\; 1 - 10^{-4}\right)
  $$
* **Exakte Counterfactual-Bench-Deltas (`evaluateAramBenchDeltas`):** Erhält strikt die **exakte LCU-Client-Reihenfolge** von `benchChampions` (keine Umsortierung!) und berechnet für jeden Bank-Champion beim Tausch des **lokalen Spielers** (`localPlayerSlotIndex`):
  $$
  \Delta(b) = \text{EstWR}(T_{\text{local} \leftarrow b}) - \text{EstWR}(T_{\text{aktuell}})
  $$
  *(Konsistenz-Garantie: $\text{EstWR}_{\text{aktuell}} + \Delta(b) \equiv \text{EstWR}_{\text{swap}}$.)*
  * `isBestPick = true`: Erstes Maximum mit $\Delta \ge +0.005$ (`+0.5 pp`, `ARAM_BEST_PICK_MIN_DELTA`).
  * `balanceTag: "+AP" | "+AD"`: Wenn der Champion $\ge 0.55$ Anteil im fehlenden Schadenstyp hat (`ARAM_CHAMPION_BALANCE_SHARE_THRESHOLD`) **und** den Skew spürbar senkt (`penaltyReduction >= 0.0015` oder bei `d_max >= 0.85` eine Reduktion um `>= 0.05`).
* **Custom-ARAM-Verfügbarkeit (`getAramManualChampionStatus`):** In `BLIND_PICK` (`3200`) werden Bans und gegnerische Picks ignoriert (nur eigene gelockte Picks sperren wegen Mirrors); in `DRAFT_MODE` (`3210`) und `TOURNAMENT_DRAFT` (`3230`) markiert der Helper teamübergreifend `banned`, `ally_picked` und `enemy_picked`.

### C) Custom SR All Random Counterfactual Bench-Engine (`apps/frontend/src/utils/srAllRandomBench.ts`)
* Nutzt direkt die echte kalibrierte `packages/core`-Pipeline (`getTeamComps`, `analyzeDraft` mit `blend30DaysBase: true`, `ratingToWinrate`, `getTeamDamageDistribution`), identisch zu `DraftAnalysisContext` / SR `TeamSidebar` (read-only).
* **Frische Rollenlösung pro Counterfactual-Swap:** Beim Tausch von `localPlayerSlotIndex` gegen einen Bank-Champion wird `role: undefined` gesetzt, damit alte Slot-Rollen **niemals** auf den neuen Champion fixiert bleiben (z. B. Tank → ADC löst alle 5 Rollen optimal neu).
* **Delta & Memoisierung:** $\Delta(b) = \text{SRDraftWinrate}(T_{\text{local} \leftarrow b}) - \text{SRDraftWinrate}(T_{\text{aktuell}})$ in **exakter LCU-Client-Reihenfolge**, `isBestPick` ab $\Delta \ge +0.005$ (`SR_ALL_RANDOM_BEST_PICK_MIN_DELTA`), memoisiert via `createSrAllRandomBenchMemo()` über `(allySlots, benchChampions, localPlayerSlotIndex, minPickratePct, datasetRefs)`.

### D) Strikte 4-Zustände-Mode-Allowlist & Custom-Game-Erkennung (`apps/frontend/src-tauri/src/game_mode.rs`)
* **Auswertungsreihenfolge (`classify_game_mode_with_custom`):**
  1. `game_mode == "PRACTICETOOL"` (case-insensitive) → **`sr`**.
  2. Positive `queue_id > 0`: `400 | 420 | 440 | 700 | 3100..=3140` → **`sr`**; `450 | 720 | 3200..=3230` → **`aram`**; `1700 | 1710 | 1750` → **`arena`**; explizite Blocklist `480 | 490 | 830..=899 | 900 | 1020 | 1090..=1220 | 1300 | 1400 | 1900 | 2300 | 2400` → **`unsupported`**; zukünftige `CHERRY`-Queues → **`arena`**; alle sonstigen positiven Queues → **`unsupported`**, **außer** `is_custom_game == true` (dann Fallthrough zu Schritt 3).
  3. Ohne positive `queue_id` (oder bestätigte Custom-Queue): `"ARAM"` → **`aram`** *(unabhängig von `map_id`)*; `"CHERRY"` → **`arena`**; `"CLASSIC"` mit `None | Some(11)` → **`sr`**; jeder andere nicht-leere String → **`unsupported`**.
  4. Map-Fallback nur wenn sowohl `queue_id` als auch `game_mode` fehlen: `11 → sr`, `12 → aram`, `30 → arena`, sonst `unsupported`.
* **`is_custom_game` (4-fach OR):** `gameData.isCustomGame == true` **oder** `lobby.gameConfig.isCustom == true` **oder** `gameData.queue.category` (case-insensitive) `== "CUSTOM"` **oder** `queue_id ∈ {3100..=3140, 3200..=3230}`.
* **`rawGameMode`/`mapId`-Fallbacks:** `queue.gameMode` → `map.gameMode` → `gameData.game.gameMode` (leere `""` ignoriert); `map.id` → `queue.mapId`.
* **`pickType`-Normalisierung & Ableitung:** `normalize_pick_type` mappt Riot-Strategie-Strings (inkl. `*PickStrategy`, `SimulPickStrategy`, `RandomPickStrategy`) auf `"BLIND_PICK" | "DRAFT_MODE" | "TOURNAMENT_DRAFT" | "ALL_RANDOM"`. Priorität: `/lol-lobby/v2/lobby` (`gameConfig.pickType`) → Gameflow (`gameData.game.pickType` / `gameData.queue.gameTypeConfig.pickMode`) → `derive_pick_type_from_queue_id` (`3100|3200 → BLIND_PICK`, `3110|3210 → DRAFT_MODE`, `3120|3220 → ALL_RANDOM`, `3130|3230 → TOURNAMENT_DRAFT`). `needs_lobby_fallback` feuert in leerer `Lobby`, bei Custom-/bekannten Custom-Queues (`Lobby|ChampSelect|GameStart|InProgress`) und bei `queue_id <= 0` (`Lobby|ChampSelect`) solange `pickType` fehlt.
* **Idle-Phase & `benchChampions`:** `phase == "None"` (oder leere `Lobby` ohne Queue/Mode/Map) → `resolvedMode: null`. `normalize_champ_select_session` synchronisiert `benchEnabled`, `benchChampions` und `benchChampionIds` defensiv, filtert `<= 0` und behält strikt die Einfüge-Reihenfolge bei.

## 4.13 Persistente `buildSelection`-Zustandsmaschine & Draft-History-Archiv-Mathematik (`v1.5.2` / `v1.5.4`)

### A) `buildSelection`-Identity & Live-Reconciliation (`apps/frontend/src/utils/buildSelection.ts`)
* **Primitiver Identity-Key:**
  $$
  k_{\text{id}} = \text{mode} + \text{":"} + (\text{championKey} \mathbin{??} \text{"none"}) + \text{":"} + (\text{role} \mathbin{??} \text{"none"})
  $$
* **State-Felder:** `identityKey`, `selectedRunePage`, `selectedSummoner`, `selectedSkillMaxIndex`, `manualRuneSelected`, `manualSummonerSelected`, `liveRuneAppliedKey`, `liveSpellAppliedKey`.
* **Invariants beim Polling (`reconcileLiveBuildSelection`):**
  * Identischer `identityKey` → keine Rücksetzung; `manualRuneSelected` / `manualSummonerSelected` sperren automatische Live-Überschreibungen dauerhaft (auch wenn Live-API-Payloads verzögert nach Champ-Select-Start eintreffen).
  * `preserveEquippedSelection = true` (Loading / In-Game für `displayedTarget.isSelf`) hält `"equipped"` und `live*AppliedKey` auch über kurze Live-API-Misses stabil; Rückkehr in Champ Select (`false`) setzt unmanuell auf `0`.
  * Referenz-Stabilität: unveränderter Zustand gibt exakt `state` zurück (`nextState === state`), sodass SolidJS keine Re-Renders triggert.
  * `selectedSkillMaxIndex` bleibt über sämtliche Live-Polls unverändert und resettet ausschließlich bei Wechsel von `identityKey` (oder `resetBuildState()`).

### B) Entkoppelte Draft-History-Archiv-Zähler (`packages/core/src/draft/history.ts`)
* **Separates Cap pro Modus:** `MAX_HISTORY_ENTRIES_PER_MODE = 100` (SR & ARAM getrennt gecappt, damit ein Modus den anderen nicht verdrängt; Legacy-Konstante `MAX_DRAFT_HISTORY_ENTRIES = 200` bleibt exportiert).
* **Archiv-Faltung bei Verdrängung (`pruneModeEntriesWithArchive`):** Wird ein entschiedenes Match (`result ∈ {"win", "loss"}`) hinter Rang `100` seines Modus verdrängt, wird es genau einmal in `ArchivedHistoryStats` (`overall`, `aboveOrEqual50` für `draftScore >= 50`, `below50` für `draftScore < 50`) addiert (`foldEntryIntoArchivedStats`). Unentschiedene `pending`/`null`-Einträge werden verworfen, ohne die Zähler zu verzerren.
* **Exakte Lifetime-Winrates (`computeDraftHistoryStats(entries, archived)` & `computeSimpleWinLossStats(entries, archived?.overall)`):**
  $$
  W_g = W_{g,\text{archived}} + \sum_{e \in \text{decided}_g} \mathbf{1}[e.\text{result} = \text{"win"}], \qquad
  L_g = L_{g,\text{archived}} + \sum_{e \in \text{decided}_g} \mathbf{1}[e.\text{result} = \text{"loss"}], \qquad
  \text{WR}_g = \begin{cases} 100 \cdot \dfrac{W_g}{W_g + L_g} & \text{falls } W_g + L_g > 0 \\ 0 & \text{sonst} \end{cases}
  $$
  *(Ergebnis: Auch bei `300+` gespielten Matches bleiben `Overall`, `Favored ≥50%` und `Underdog <50%` über alle je entschiedenen Matches exakt, während die gespeicherte Liste schlank bei je max. `100` Einträgen bleibt.)*
* **Lokaler Champion (`extractGameflowLocalChampionKey` / `extractLocalChampionKeyFromPlayers`):** Matcht `puuid` (primär) bzw. `summonerId > 0` gegen `gameflow.gameData.{teamOne,teamTwo}` oder Post-Game-`participants`.

## 4.14 Einheitliche Scaling Curve (`scalingCurve.ts`) & 50%-Breakpoint-Interpolation (`v1.6.0`+)

Zentrale Utility `apps/frontend/src/utils/scalingCurve.ts` (konsumiert von `ScalingChart.tsx`, `PowerCurveCard.tsx`, `MatchBriefCard.tsx`, `DraftHistoryView.tsx` und `draftCardCanvas.ts` — ersetzt alte `"0-20"`-Rohlabels durch einheitliche menschenlesbare Zeit-Buckets):
* **Bucket-Mittelpunkte (`SCALING_BUCKET_META`):**
  $$
  t = [17.5,\; 22.5,\; 27.5,\; 32.5,\; 37.5]\text{ min}
  $$
  mit Kurzlabels **`<20m`**, **`20–25m`**, **`25–30m`**, **`30–35m`**, **`35m+`** (Tooltiptitel: `Early (<20 min)`, `20–25 min`, `25–30 min`, `30–35 min`, `Late (35+ min)`).
* **Exakte lineare 50%-Nulldurchgangs-Interpolation (`analyzeScalingCurve`):**
  Für zwei benachbarte Punkte mit Vorzeichenwechsel ($\text{EPS} = 10^{-6}$, Plateaus auf exakt `50%` werden ohne Doppelzählung über den Plateau-Mittelpunkt `(zeroStartIdx + (i - 1)) / 2` aufgelöst):
  $$
  \tau = \frac{50 - y_0}{y_1 - y_0}, \qquad
  \text{indexPos} = i_0 + \tau (i_1 - i_0), \qquad
  m = t_{i_0} + \tau (t_{i_1} - t_{i_0})
  $$
  mit Label `~${Math.round(m)}m` und Richtung `"up"` bzw. `"down"`.
* **Badge-Ableitung & Farbtöne (`getScalingBadgeClasses`):**
  * `0` Kreuzungen: `Even all game` (`neutral`), `Ahead all game` (`positive`, blau) oder `Behind all game` (`danger`, rot, `peakLabel: Best <Bucket>`).
  * `1` Kreuzung: `Outscaled ~XXm` (`down`, `danger`) oder `Outscales ~XXm` (`up`, `positive`).
  * `2` Kreuzungen: `Strong ~A–Bm · Outscaled ~Bm` (`up → down`, `mixed`, amber) oder `Dip ~A–Bm · Outscales ~Bm` (`down → up`, `positive`).
  * $\ge 3$ Kreuzungen: `Swings · Outscales/Outscaled ~XXm` (`mixed`).

---

