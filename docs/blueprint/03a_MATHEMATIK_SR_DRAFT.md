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

### Elementary SR 5v5 Log-Odds, Calibration, Breakdown, Bans & Preprocessing Formulas
- **Natural Log-Odds & Elo Bridge (`packages/core/src/rating/ratings.ts`):**
  $$\texttt{ELO\_SCALE} = \frac{400}{\ln 10} \approx 173.7178, \qquad \operatorname{logit}(p) = \ln\!\frac{p_{\text{clamp}}}{1 - p_{\text{clamp}}}, \quad p_{\text{clamp}} = \text{clamp}(p, 0.001, 0.999)$$
  $$\sigma(z) = \frac{1}{1 + e^{-z}}\ (\text{numerically stable for } z \ge 0\text{ vs. } z < 0), \qquad \operatorname{logitToRating}(z) = z \cdot \texttt{ELO\_SCALE}, \qquad \operatorname{ratingToLogit}(d) = \frac{d}{\texttt{ELO\_SCALE}}$$
  *(Legacy `winrateToRating` clamps to `[0.0001, 0.9999]`; `ratingToWinrate(d) = 1 / (1 + 10^{-d/400})`.)*
- **Match Pickrate, Effective Pickrate & Hill Weight (`packages/core/src/draft/scoring.ts:44-79`):**
  $$\text{PR}_{\text{match}} = \frac{\text{games}}{\text{totalRoleGames}} \cdot 200\ [\%], \qquad \text{PR}_{\text{eff}} = \frac{\text{PR}_{\text{match}}}{\max(0.15,\; 1 - \text{clamp}(\text{banRate}, 0, 1))}, \qquad w_{\text{PR}} = \frac{\text{PR}_{\text{eff}}^{\alpha}}{\text{PR}_{\text{eff}}^{\alpha} + \text{Ref}^{\alpha}}$$
  with `pickrateRefPct = 0.25`, `pickrateExponent = 1.5` (`totalRoleGames` sums both teams; `banRate` protects heavily banned meta picks from looking like niche OTPs).
- **Reliability & Structural Role Weights (`scoring.ts:87-125`):**
  $$r(n) = \frac{n}{n + K}, \quad K = \begin{cases} 500 & (\texttt{PAIR\_RELIABILITY\_K\_LANE},\ \text{same lane or Bot+Sup duo}) \\ 1400 & (\texttt{PAIR\_RELIABILITY\_K\_CROSS},\ \text{other cross-map pairs}) \end{cases}$$
  Matchup weights (`getMatchupRoleWeight`): direct lane `1.00`, jungle-involved or Bot/Sup `0.85`, other cross-map `0.70`. Duo weights (`getDuoRoleWeight`): Bot+Sup `0.90`, jungle duo `0.75`, other cross-lane `0.65`.
- **State-Dependent Symmetric `interactionDamping` (`scoring.ts:133-141`):** Applies `100%` for a single interaction ($m = 1$), decays linearly to `interactionDamping = 0.80` at full 5v5 ($m = 9$):
  $$m = \max(1,\; |\text{ally}| + |\text{enemy}| - 1), \qquad t = \text{clamp}\!\left(\frac{m - 1}{8}, 0, 1\right), \qquad d_{\text{eff}} = 1 - (1 - d_{5\text{v}5}) \cdot t$$
- **Smooth ($C^\infty$) Monotonic Base Curve (`computeEffectiveBaseLogit`, `scoring.ts:157-214`, `risk-level.ts:34-51`):**
  1. Optional 30D blend: when `blend30DaysBase = true && fullGames > 0`, add `blendPrior = min(3000, fullGames)` pseudo-games at `fullWr`. *(Rationale for `3000` vs. `1000`: at `1000`, Day-1 Yasuo Bot `553g @ 56.8% WR, 314w` kept `~36%` weight [`1000g: ~29%`, `3000g: ~18%`, `6000g: ~12%`, `15000g: ~5%`]; `min(3000, fullGames)` drops `553g` to `~15%` while Day-3+ `5k–15k+` naturally displaces 30D.)*
  2. Tier-centered Bayesian shrinkage: $p_{\text{post}} = \frac{w_{\text{eff}} + 180 \cdot \mu_{\text{tier}}}{n_{\text{eff}} + 180}$, $x = \operatorname{logit}(p_{\text{post}}) - \operatorname{logit}(\mu_{\text{tier}})$.
  3. `softplus`-integrated multiplicative trust (`TRUST_SMOOTHING_LOGIT = 0.02`; replaced earlier `negBlend = sigmoid(-x / 0.035)` from `OG_Teil_01.md`; slope $\approx w_{\text{PR}}$ for $x > 0$ and $\approx 1$ for $x < 0$, no kink/dip near `0`):
     $$\operatorname{softplus}(x, \tau) = \tau \ln\!\left(1 + e^{x/\tau}\right), \qquad x_{\text{core}} = x - (1 - w_{\text{PR}}) \cdot \operatorname{softplus}(x, 0.02) - \operatorname{ratingToLogit}(3.0) \cdot (1 - w_{\text{PR}})$$
  4. Sigmoid-gated meta presence bonus (`banPresenceWeight = 0.35`, `metaGateCenterLogit = -0.014`, `metaGatePrShiftLogit = 0.02`, `metaGateWidthLogit = 0.011`, `metaPresenceBonus = 0.25`):
     $$\text{pres} = \text{PR}_{\text{eff}} + 0.35 \cdot 100 \cdot \text{banRate}, \qquad g = \sigma\!\left(\frac{x - (-0.014 - 0.02 \tanh(\text{pres}/15))}{0.011}\right)$$
     $$z_{\text{base}} = x_{\text{core}} + g \cdot \operatorname{ratingToLogit}(0.25) \cdot \ln(1 + \max(0, \text{pres}))$$
- **Pair Calibration, Jacobi Centering, CVaR Blind Risk & Breakdown Projection (`calibration.ts`, `analysis.ts`):**
  - `getRoleTierAvgWinrates` (`calibration.ts:152-186`): WeakMap-cached game-weighted role mean (fallback global weighted mean, else `0.5`), clamped to `[0.001, 0.999]`; centers unnormalized datasets (e.g. `51.8%` Emerald+) to exact `50.00` Draft Score.
  - Pooled pair log-odds deltas (`PAIR_SMALL_SAMPLE_PRIOR = 50`, `calibration.ts:53-131`):
    - Matchup (`computePooledMatchupDeltaLogit`): $n = \frac{n_A + n_B}{2}$, $w = \frac{w_A + (n_B - w_B)}{2}$, $\text{tierShift} = \frac{1}{2}(\ell_{\text{tier},A} - \ell_{\text{tier},B})$ (one-sided: $\ell_{\text{tier},A}$ or $-\ell_{\text{tier},B}$), $z_{\text{exp}} = \text{tierShift} + (b_A - b_B)$, $p_{\text{adj}} = \frac{w + 50\sigma(z_{\text{exp}})}{n + 50}$, $\Delta = \operatorname{logit}(p_{\text{adj}}) - z_{\text{exp}}$ (guarantees $\Delta(A,B) + \Delta(B,A) = 0$).
    - Duo (`computePooledDuoDeltaLogit`): $n = \frac{n_A + n_B}{2}$, $w = \frac{w_A + w_B}{2}$, $z_{\text{exp}} = \frac{1}{2}(\ell_{\text{tier},A} + \ell_{\text{tier},B}) + b_A + b_B$, $\Delta = \operatorname{logit}(p_{\text{adj}}) - z_{\text{exp}}$.
  - 5-pass Jacobi zero-sum centering (`getPairCalibration`, `calibration.ts:413-485`): init `mOff = rawMatchupBias`, `dOff = 0.5 * rawDuoBias`; 5 iterations damped by `0.5` with `prob = games / roleTotal` (`mResidual = rawM - curM + avgOtherM`, `nextM = curM + 0.5 * mResidual - 0.5 * mGlobalMean`; `dResidual = rawD - curD - avgOtherD`, `nextD = curD + 0.5 * dResidual`). Eval: `calibratedMatchup = delta - offsetA + offsetB`, `calibratedDuo = delta - offsetA - offsetB`.
  - CVaR blind-pick risk & sparse coverage shrinkage (`calibration.ts:14-15, 188-216, 487-547`): `BLIND_PICK_TAIL_FRACTION = 0.18` (worst `18%` of direct-lane opponent `effectivePrPct` mass, `loss = max(0, -calibratedDelta)`, `computeWeightedCvar`); `matchupCoverage` = `opponent.effectivePrPct`-weighted mean of real `getPairReliability` values (not key count); `WELL_SAMPLED_MIN_PR_PCT = 2.0` defines `roleAvgBlindPickRisk`; conservative shrinkage:
    $$R_{\text{eff}} = \text{cov} \cdot R_{\text{raw}} + (1 - \text{cov}) \cdot (1.1 \cdot \bar{R}_{\text{role}})$$
    Drops to exact `0` once direct lane opponent is picked (`analysis.ts:346-350`).
  - Exact additive `ScoreBreakdown` secant projection (`analysis.ts:206-214`, `ScoreBreakdownTooltip.tsx:26-73`):
    $$\text{secantScale} = \begin{cases} \frac{\text{draftScore} - 50}{z_{\text{total}}} & |z_{\text{total}}| > 10^{-9} \\ 25 & \text{else} \end{cases}$$
    guaranteeing $50 + \text{base} + \text{matchups} + \text{synergy} + \text{blindPick} \equiv \text{draftScore}$; `getSlotScoreBreakdown` splits duo ratings `r.rating / 2`.
- **Ban Suggestions (`packages/core/src/draft/bans.ts`) & `banRate` Clarification:**
  - `getBanSuggestions` requires **no** global ban rates: per open role $r$ with games $n_{c,r}$ and $N_r = \sum_{c'} n_{c',r}$:
    $$p_{c,r} = \frac{n_{c,r}}{N_r}, \qquad \bar{w}_r = \sum_{c'} p_{c',r} \cdot w_{\text{enemy}}(c', r), \qquad \text{threat}_{c,r} = p_{c,r} \cdot (w_{\text{enemy}}(c, r) - \bar{w}_r), \qquad \text{score}_c = \sum_r \max(0, \text{threat}_{c,r})$$
    Filters displayed threats by `MIN_ROLE_THREAT = 0.00005` (fallback `threats.slice(0, 1)`).
  - Global `banRate` **is** scraped in `current-patch.json` (e.g. Pyke `27.4%`, Lee Sin `26.7%`, LeBlanc `25.0%`, Zed `23.7%`); it enters `scoring.ts` (`getEffectivePickratePct` and `presencePct = effectivePr + 0.35 * banRate * 100`), not `getBanSuggestions`.
- **Canonical Role Alignment & 0-Jungler 5! Solver Behavior (`Role.ts`):**
  - `sortTeamByCanonicalRole` (unknown role → rank `99`, stable by `originalIndex`) and `alignTeamToCanonicalSlots` (`lanes[0..4]` for `TOP → JGL → MID → BOT → SUP` + `overflow`) keep `DraftHistoryView.tsx`, `LaneBoardTable.tsx`, and `draftCardCanvas.ts` aligned.
  - 0-jungler enemy comps (e.g. `Malphite / Twitch / Lulu / Yasuo / Kog'Maw`) are **not** a bug: enemy spells are hidden in Champ Select, so the 5! solver prefers `4× main role + 1× niche cheese (Twitch JGL)` over `3× off-role (Malphite JGL ~0.10 × Yasuo TOP ~0.15 × Kog'Maw MID ~0.04 = 0.0006)`. Real jungler corrects at `InProgress` (Smite `11`) and post-game (`/games/{gameId}`).
- **Dataset Preprocessing, Patch Offset & Conceptual Rationale:**
  - `removeRankBias(dataset)` (`packages/core/src/models/dataset/Dataset.ts:30-100`): sums `wins`/`games` across all champs/roles, subtracts `rankRating = winrateToRating(rankWins / rankGames)` in Elo space (`clamp [0.0001, 0.9999]`) from base WRs, matchups, synergies, and `statsByTime` (centers SR to `~50.00%`; **never** applied to `aram-dataset.json`, Invariant #19).
  - `formatPatch("16.24.1")` (`apps/frontend/src/utils/strings.ts:1-5`): adds `+10` to major → `"26.24"`. DDragon and Lolalytics still require `16.24` (`patch=26.24` returns HTTP `404`).
  - SR `banRate` (`apps/dataset/src/lolalytics/index.ts:154-165`): `header.br` (`0–100`, e.g. Yasuo Mid `25.82` on `16.23.1`) normalized via `Math.min(1, Math.max(0, rawBanRate / 100))` into `ChampionRoleData.banRate` (fallback `0`).
  - Discarded Lolalytics SR `header` fields: `pr`, `avgWr`, `avgWrDelta`, `rank`, `rankTotal`, `tier`, `topWin`, `topElo`, `counters` (plus `sidebar.depth`/`topStats`).
  - Why `region=all` Emerald+ (not EUW-only): EUW-only shrinks 3-item sequence samples (`apps/dataset/src/lolalytics/build-itemset.ts:44`) by `~75–80%`, pushing many champs under `1000` into 30D fallback.
  - Why concave prior/trust curve (not straight line): information gain is sublinear (`50 -> 550` removes noise; `10k -> 10.5k` shifts WR `~0.02%`). Linear `0–5%` penalizes `2.5%` PR halfway (or rewards high-PR picks unboundedly); Bayesian `n/(n+k)`, SE `∝ 1/√n`, and OTP mastery are all concave.
  - Lolalytics Tierlist vs. Shakedown Draft Score: Lolalytics grades `S+..D-` using (1) WR vs Emerald+ avg (`~51.5–52%`), (2) **PBI** (Pick Ban Influence — rewards popularity/bans), (3) top mains WR (`Diamond+`, `50+` games / `90` days), (4) top mains avg Elo. Shakedown estimates real 5v5 win probability around `50.0%` with **no** popularity bonus (e.g. Thresh `50.7% WR`, `13% PR` stays `~50.6`).

### Kalibrierte Game-Length-Kurve (`computeSmoothedScalingCurve`, `analysis-view.ts`)
Für jedes der 5 Spielzeit-Buckets $t \in \{\text{0–20}, \text{20–25}, \text{25–30}, \text{30–35}, \text{35+}\}$ mit den auf Train geschätzten und auf Holdout bestätigten Faktoren $\gamma_t = [4.600,\; 3.319,\; 0.327,\; 2.630,\; 2.844]$:
$$
\text{rawShiftLogit}_t = \text{logit}\!\left(\text{clamp}\!\left(p_{\text{base}} + \frac{\text{rawDiffPct}_t}{100},\; 0.05,\; 0.95\right)\right) - \text{logit}(p_{\text{base}})
$$
$$
p_{\text{cal}, t} = \sigma\!\Big(\text{logit}(p_{\text{base}}) + \gamma_t \cdot \text{rawShiftLogit}_t\Big)
$$
mit Anzeigegrenzen `[25%, 75%]` (`MIN_ANCHORED_WINRATE_PCT = 25`, `MAX_ANCHORED_WINRATE_PCT = 75`) und proportional skalierten Tooltip-Shifts (`allyTempoShiftPct - enemyTempoShiftPct === tempoShiftPct`). Bewusste Fixierung $\alpha_t = 0$ (Zero-Sum-Symmetrie) und $\beta_t = 1$ (flache Verankerung bei neutralem Scaling).

### Zero-Centered Pure Scaling Shape, Tempo Callout & Insights Helpers (`packages/core/src/draft/analysis-view.ts`)
- **Why raw 30D bucket diffs failed:** Ignoring matchups/synergies caused `Draft Verdict` (e.g. `Ally 54.33%`) to contradict `Power Curve` ("enemy ahead every phase: `-2.8% / -2.5% / -1.3%`").
- **`computeChampionScalingShapes` (`SCALING_PRIOR_GAMES = 50`):**
  1. Per bucket $t \in \{\text{0-20}, \text{20-25}, \text{25-30}, \text{30-35}, \text{35+}\}$: uses `30-days` `statsByTime[t]`, fallback `current-patch` (skips `null`, non-finite, `games <= 0`).
  2. Bayesian shrinkage: $w_{c,t} = 100 \cdot \frac{\text{clamp}(W_{c,t}, 0, G_{c,t}) + 0.5 \cdot 50}{G_{c,t} + 50}$.
  3. Per-champion mean over available buckets: $\bar{w}_c = \frac{1}{|T_c|} \sum_{t \in T_c} w_{c,t}$; zero-centered shape: $s_{c,t} = w_{c,t} - \bar{w}_c$.
  4. **Normalization edge case (`summarizeTeamBucketShape`):** divides team sum by `shapes.length` (champs with *any* scaling data), **not** bucket-local `validCount`, keeping sums zero-centered even when single buckets are missing. Yields `rawDiffPct_t = ally.tempoShiftPct - enemy.tempoShiftPct`, scaled in Stage 11 by `SCALING_BUCKET_GAMMA` and clamped to `[25, 75]` *(initial `OG_Teil_02.md` version clamped `[35, 65]`)*.
- **`buildTempoCallout` Thresholds:** `Early = avg(p0, p1)`, `Mid = p2`, `Late = avg(p3, p4)`; `slope = lateShift - earlyShift`; `thr = 0.5`, `minAdv >= 0.4` / `maxAdv <= -0.4`, `|slope| >= 0.8`, fallback `>= 51` / `<= 49`.
- **`DAMAGE_SKEW_THRESHOLD_PCT = 65` (`extractDamageProfileAlert`):** Triggers compact warning badge in `VerdictBanner.tsx` (`>= 65%` Physical or Magic; enemy checked before ally; `secondary` holds optional 2nd team warning).
- **`extractDraftInsights` & `buildTeamLaneSides`:** `topAllyEdge` requires `allyDelta > 0.005`, `biggestEnemyThreat < -0.005`. Duo ratings split `r.rating / 2` per champion; `isTopImpact = true` on first champion with highest `netDelta` when `byRole.size >= 2 && highestNetDelta > 0.15`.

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
- **Supplementary Stage-11 Proof Details (`stash@{0}`):**
  - **Anti-double-damping code proof (`shadow-evaluator.ts:101-107, 1340-1345, 1436-1440`):**
    ```ts
    const effectiveDamping = cfg.interactionDamping; // 0.8
    const temp = cfg.temperature;
    const baseScale = cfg.baseWeight * temp;
    const matchupScale = cfg.matchupWeight * effectiveDamping * temp;
    const synergyScale = cfg.synergyWeight * effectiveDamping * temp;
    ```
    Train counterfactuals ($N = 30,646$): `pure_opt` **without** `× 0.80` → Base `0.929`, Matchup `1.456` (`+24%` too high), Synergy `1.241` (`+24%` too high); temperature-rescaled `1.0934 -> 1.00` (factor `0.9146`) → Base `0.850`, Matchup `1.065`, Synergy `0.908` (matches Stage 11 `0.850 / 1.064 / 0.904`).
  - **Module B Train fit (`stash@{0}^3:tools/validation/src/evaluation/bonus-analysis.ts:908-911, 976-993`):** `fitLogisticRegression([[1, zBase, pureShiftLogit]], ty, { l2: 1e-4 })` → $z_t = \alpha_t + \beta_t z_{\text{base}} + \gamma_t \cdot \text{pureShiftLogit}_t$. Selection caveat: $\gamma_0 = +4.600$ (`0–20m`) derives from `N = 1,039` conditional FF15 stomp games ending before minute 20.
  - **Option A vs. B holdout:** `shadow_full_opt` (Option A) `0.68534` LL (`55.48%` acc) vs. `shadow_pure_prediction_opt` (Option B) `0.68523` LL (`55.35%` acc); `Δ = +0.00011` LL, `0.0004` AUC.
  - **Representativeness & archetype pool:** `19.8%` Master share vs. `~5–8%` regular Lolalytics `emerald_plus` (due to `EMERALD IV` guard & higher Master play rate); Emerald-slice AUC `0.5646`, Diamond-slice AUC `0.5758` across `27,225` unique accounts (`Ø 1.88` matches/seed). Pooled Sion archetype (`< 1% PR, >= 51.5% WR`, `2,120` matches): `50.33%` actual (Val `51.44%`, Holdout `49.26%`, `±3 pp` 95% CI) vs. Option-A holdout pred `50.09%`.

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
| `teleport` *(inkl. `S12_SummonerTeleportUpgrade`)* | `12` | `teleport` *(via `match_spell_key` first; no DE alias)* |
| `summonersmite` *(inkl. `S5_SummonerSmite*` / `Avatar*`)* | `11` | `smite` / `zerschmettern` |
| `summonerhaste` | `6` | `ghost` / `geist` |
| `summonerheal` | `7` | `heal` / `heilung` |
| `summonerbarrier` | `21` | `barrier` / `barriere` |
| `summonerexhaust` | `3` | `exhaust` / `erschöpf` |
| `summonerboost` | `1` | `cleanse` / `läuter` |
| `summonersnowball` | `32` | `snowball` / `mark` / `markieren` |

Defensives Parsing via `#[serde(default)]` und `Option<...>` in `RawAllGameData` / `RawFullRunes` / `RawPlayerRunes` / `RawSummonerSpells` (IDs `<= 0` gefiltert; leere Runen-/Spell-Objekte werden `None`). *(Note: `match_spell_display_name` at `live_client.rs:518-553` calls `match_spell_key(&lower)` first, so English `"teleport"` resolves to `12`; only a German alias is absent. Rust serde fields at `live_client.rs:25-95`, all `#[serde(rename_all = "camelCase")]`: `LiveRunes` `{ keystoneId, primaryStyleId, subStyleId: Option<u32>, generalRuneIds: Vec<u32>, statShardIds: Vec<u32> }`, `LivePlayerRunes` `{ keystoneId, primaryStyleId, subStyleId: Option<u32> }`, `LivePlayerData.summonerSpellIds: Option<Vec<u32>>`.)*

### C) Live-Runen-/Spell-Matching & Polling-Entkopplung (`apps/frontend/src/utils/liveBuildMatch.ts`)
* **Gleichheits-Memos (`LiveGameContext.tsx`):** `activePlayerRunes` (`areLiveRunesEqual`), `activePlayerSummonerSpellIds` (`areNumberArraysEqual`), `liveRoleByChampKey` (Map-Inhaltsvergleich) und `activeInventoryIds` (`areNumberArraysEqual`) entkoppeln reine `gameTime`/`CS`/`kills`-Ticks von UI-Selection-Effekten, geben aber jede reale Hydration (z. B. `null → partial → full`, Item-Kauf/-Upgrade) sofort weiter.
* **Matching & Off-Meta-Fallback:**
  * `findMatchingRunePageIndex` (`liveBuildMatch.ts:271-331`): scans only `runePages.slice(0, 4)`. `primaryPerks` (`len >= 4`) and `secondaryPerks` (`len >= 2`) use order-independent `sameNumberSet`; `statShards` use **positional** equality when both have length `3`. Partial live payload (keystone + tree IDs only) falls back to `(primaryStyleId, subStyleId, primaryPerks[0])`.
  * `buildSyntheticEquippedRunePage` (`liveBuildMatch.ts:172-263`): takes `keystoneId` (fallback `generalRuneIds[0]`), infers missing style IDs via `findTreeIdContainingRune` from `staticGameData.runeTrees`, partitions `generalRuneIds` by tree ID sets (fallback `.slice(0, 4)` / `.slice(4, 6)` without tree data), forces `keystoneId` to `primaryPerks[0]`, caps `statShards` to `.slice(0, 3)` (`> 0`), sets `games: 0, pickrate: 0, winrate: 0`.
  * `findMatchingSummonerIndex` (`liveBuildMatch.ts:333-349`): scans only `summoners.slice(0, 3)` via sorted string signatures (`[...ids].map(String).sort().join(",")`), D/F-swap invariant (`[12, 4]` matches `["4", "12"]`).
  * `resolveSnapshotInventoryIds` (`liveBuildMatch.ts:103-135`): returns `[]` outside `phase === "in_game"`; for `isSelf && activePlayerRiotId` matches `matchesActiveRiotId && resolveDatasetChampionKey === champId`, else falls back to `(activePlayerTeam, championKey)`. `matchesActiveRiotId` (`matchPhase.ts:39-50`) compares full lowercase/trimmed Riot ID first, then prefix before `#`.

### D) Duale Rollen-Wahrscheinlichkeits-Quellen (`apps/frontend/src/components/draft/Pick.tsx`) & Bedingte Team-Rollen (`role-predictor.ts`)
* **Auto-Pills direkt auf ungelockten Opponent-Kacheln:** Nutzen weiterhin die team-bedingte Inferenz (`opponentSlotRoleProbabilities()`), begrenzt auf Top-1 oder (bei `2. Rolle >= 0.1`) Top-2 (`visibleOpponentAutoPills`).
* **`predictConditionalRolesForTeam` (`packages/core/src/role/role-predictor.ts`):** `MIN_RAW_ROLE_SHARE = 0.01`, `MIN_CONDITIONAL_ROLE_PROB = 0.05`. `getTeamComps(champions, { excludeHovered })` strips `hovered` enemy slots before recursive permutation search. If `enforceFixedRole && slot.role !== undefined` (non-overridden ally LCU role), returns exact `Map([[slot.role, 1]])`. Otherwise `solveSlotConditionalRawProbabilities` solves valid assignments of teammates $j \neq i$ (using string slot-index tokens so duplicate/hover keys never collide) while keeping slot $i$'s own manual override relaxed (so realistic flex roles like `JGL 60%`, `TOP 30%` remain visible). 4-step fallback when empty: `(0.01, respectTeammateRoles=true)` → `(0, true)` → `(0, false)` → raw `shares[r]`. Noise filter keeps `(totalGames === 0 || shares[r] >= 0.01) && condProb >= 0.05` or forced `activeRole ?? role` (fallback best single role), sorted descending.
* **5-Rollen-Popover (`RoleProbabilitySelector` in `Pick` & `PickSlotMenuItems`):** Nutzt die unabhängige Champion-Rollen-Verteilung aus dem Dataset (`getChampionDatasetRoleShares`):
  $$
  s_r = \frac{\text{statsByRole}[r].\text{games}}{\sum_{j \in \text{ROLES}} \text{statsByRole}[j].\text{games}}
  $$
  *(Fallback auf `dataset30Days()` nur, falls `currGames < 200`, analog `DraftAnalysisContext.tsx`).* Formatierung via `formatRoleSharePercent`: `0` Spiele → `"—"`, `0 < s_r < 0.01` → `"<1%"`, `s_r >= 0.01` → `${Math.round(s_r * 100)}%`.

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
* **Deduplication, Smite Correction, Post-Game Reconstruction & Outcomes (`packages/core/src/draft/history.ts`):**
  * **Dedup (`addDraftHistoryEntry`):** Checks exact `gameId` first. For `source === "auto"` (5v5), also checks team signature (`getDraftTeamSignature`: sorted ally keys `|` sorted enemy keys) within `AUTO_DEDUP_WINDOW_MS = 15 * 60 * 1000`. Backfills missing `gameId` if a later auto-save arrives with one; when `incoming.roleSource === "in_progress_smite"`, also updates teams, `draftScore`, `breakdown`, and `roleSource`.
  * **Smite Role Correction (`resolveTeamRolesWithSmite`, `SMITE_SPELL_ID = 11`):** (1) Preserves manual overrides (`roleOverridden`), (2) pins Smite carriers (`spell1Id === 11 || spell2Id === 11`) to `Role.Jungle` if free, (3) keeps other known roles/`selectedPosition` but drops stale `Role.Jungle` when a teammate carries Smite (`teamHasSmiteOverride`), (4) solves remaining roles via `solveUniqueTeamRoles` (`getTeamComps`; `selectRoleChampionData` threshold `currGames >= 200`, fallback free role with highest games).
  * **Post-Game Reconstruction (`extractPostGamePlayers`, `resolveTeamRolesFromPostGame`, `resolvePostGameEntryRolesAndRecalculate`):** Merges `eog.teams[].players[]` with `/lol-match-history/v1/games/{gameId}` `participants` on `${teamId}:${championId}` (wildcard `:${championId}`). Team partitioning (`partitionPostGamePlayers`) uses `matchesIdentity` (`puuid` primary, `summonerId > 0` fallback), else overlap diff (`ally - enemy`). 4-step priority (skipped if `roleSource === "manual"`): (1) unique (`count === 1`) Riot position (`detectedTeamPosition` → `teamPosition` → `individualPosition`, mapped via `mapRiotPositionToRole`), (2) Smite (`11`) → `Jungle`, (3) unique `timeline.lane` + `timeline.role` (`DUO_SUPPORT`/`DUO_CARRY`), (4) `solveUniqueTeamRoles`. Then calls `recalculateHistoryEntryScore` via `analyzeDraft`.
  * **Win/Loss Extraction:** `extractEogMatchOutcome` checks `localPlayer.stats.{WIN,LOSE} === 1`, else own team (`isPlayerTeam`, `teamId`, or `matchesIdentity`) via `isWinningTeam`, `team.stats.{WIN,LOSE}`, or `matchedPlayer.stats.{WIN,LOSE}`. `extractMatchHistoryOutcomes` reads last `limit = 10` games via `participantIdentities` + `participants[].stats.win` (fallback `participants[0]` if length `1`).
  * **Manual Helpers:** `toggleDraftHistoryResult` cycles `pending | null -> win -> loss -> null`. `updateHistorySlotRoleWithSwap` atomically swaps roles when assigning an occupied role.
  * **Dead Export Note:** `shouldClearBansOnPhaseTransition` (`history.ts:203`, tested in `history.test.ts`) has `0` callers in `apps/frontend`; `LolClientContext.tsx` preserves bans on Champ Select exit simply by omitting clear and clears only on `isNewChampSelect` (new entry or new `session.gameId`) or `resetAll()`.

## 4.14 Einheitliche Scaling Curve (`scalingCurve.ts`) & 50%-Breakpoint-Interpolation (`v1.6.0`+)

Zentrale Utility `apps/frontend/src/utils/scalingCurve.ts` (exakt **4** direkte Konsumenten: `ScalingChart.tsx`, `PowerCurveCard.tsx`, `MatchBriefCard.tsx`, `draftCardCanvas.ts`; `DraftHistoryView.tsx` nutzt sie nur indirekt über `copyDraftCardPng`/`saveDraftCardPng` in `draftCardCanvas.ts` — ersetzt alte `"0-20"`-Rohlabels durch einheitliche menschenlesbare Zeit-Buckets). *`yBounds()` note:* `ScalingChart.tsx:177` uses `maxDeviation = Math.max(props.compact ? 4 : 5, ...vals.map(v => Math.abs(v - 50)))` (`step = Math.ceil((maxDeviation + 1.5) / 2) * 2`, clamped `[25, 75]`), whereas `draftCardCanvas.ts` uses `Math.max(4, ...)` and `halfRange = Math.max(6, Math.min(25, ...))`.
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

