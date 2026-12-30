# 4. Complete Mathematics, Algorithms & Logic

## 4.1 Variable & Unit Glossary

| Symbol | Meaning | Type | Unit / Range |
|---|---|---|---|
| $n$ | Observed games (`games`) | `number` (int) | $[0, \infty)$ |
| $w_{\text{raw}}$ | Raw observed WR (`rawWinrate`, Top-3 rate in Arena) | `number` (float) | $[0, 1]$ |
| $w_{\text{prior}}$ | Prior WR (champ base WR or weighted group mean) | `number` (float) | $[0, 1]$ |
| $w_{\text{adj}}$ | Bayesian-shrunk WR (`adjustedWr`) | `number` (float) | $[0, 1]$ |
| $m$ | Prior weight / pseudocount (`priorWeight`) | `number` (int) | Arena: $\{80, 120\}$; SR `HIGHEST_WR` ranking: $60$ |
| $p$ | Pickrate (`pickrate`, `pr`) | `number` (float) | $[0, 1]$ |
| $\Delta_{\text{raw}}$ | Raw pair synergy delta (`team.middle` `delta1`, Lolalytics) | `number` (float) | $[-1, 1]$ |
| $\Delta_{\text{shrunk}}$ | Bayesian-shrunk pair synergy delta toward $0$ | `number` (float) | $[-1, 1]$ |
| $S_{\text{trio}}$ | Combined trio synergy score (`synergyScore` / `Best Pick`) | `number` (float) | $[0.01, 0.99]$ |
| $c$ | LCU `cellId` in Champ Select | `number` (int) | $[0, 17]$ (Queue `1750`) |
| $T$ | `GLOBAL_LOGIT_TEMPERATURE` (SR 5v5 engine) | `number` (float) | `1.00` (Stage 11; prev `0.55`) |
| $\gamma_t$ | Train-calibrated bucket multiplier (`computeSmoothedScalingCurve`) | `number` (float) | `[4.6, 3.319, 0.327, 2.63, 2.844]` |
| $k_{\text{EB}}$ | Empirical-Bayes prior for Train scaling index (`lateMinusEarlyLogit`) | `number` (int) | `50` games |
| $\lambda_{\text{comp}}$ | Per-sample L2 regularization in Module C (`1.0 / trainN`) | `number` (float) | `3.26e-5` at $N_{\text{train}} = 30,646$ |

## 4.8 Calibrated 5v5 SR Draft Engine & Game-Length Curve (Stage 11, Validated on $N = 51,076$)

### 5v5 Logit Aggregation (`packages/core/src/draft/scoring.ts` & `analysis.ts`)
Full 5v5 draft combines base WR ($z_{\text{base}}$), 25 pairwise matchups ($z_{\text{matchup}}$), and 20 pairwise synergies ($z_{\text{synergy}}$) w/ strict zero-sum symmetry ($\alpha_{\text{blue}} = 0$):
$$
z_{\text{total}} = T \cdot \Big(w_{\text{base}} \cdot z_{\text{base}} + w_{\text{matchup}} \cdot d_{5\text{v}5} \cdot z_{\text{matchup}} + w_{\text{synergy}} \cdot d_{5\text{v}5} \cdot z_{\text{synergy}}\Big)
$$
Stage 11 `CALIBRATED_DRAFT_PARAMS`:
- **Temperature:** $T = \texttt{GLOBAL\_LOGIT\_TEMPERATURE} = 1.00$ *(prev `0.55`; conservative rounding of Train opt `1.0934` correcting steep Val slope `0.9376` / Holdout slope `0.9060`)*.
- **Weights & damping:** $w_{\text{base}} = 0.85$, $w_{\text{matchup}} = 1.33$, $w_{\text{synergy}} = 1.13$, $d_{5\text{v}5} = \texttt{interactionDamping} = 0.80$.
  - **Effective 5v5 multipliers:** Base `0.850`, Matchup `1.33 × 0.80 = 1.064`, Synergy `1.13 × 0.80 = 0.904` (Matchup/Base `0.80 -> 1.25`; Synergy/Base `0.80 -> 1.06`).
  - **Post-hoc parity:** 4-param regression on `balanced_30d` ($T=0.55, d=0.80$) gave $\beta_{\text{base}}=1.4677, \beta_{\text{matchup}}=2.6779, \beta_{\text{synergy}}=2.2726$ -> eff weights `0.807 / 1.178 / 1.000`. `shadow_pure_prediction_opt` ($T=1.0934$) w/ $d=0.80$ matches (`0.929 / 1.165 / 0.993`); w/o $d=0.80$, matchups/synergies overshoot `+24%`.
- **Bayesian/reliability priors:** `basePriorGames = 180`, `PAIR_RELIABILITY_K_LANE = 500` (prev `450`), `PAIR_RELIABILITY_K_CROSS = 1400` (prev `1500`).
- **Option-A rec heuristics (UX-safe):** `pickrateRefPct = 0.25%` (prev `2.30%`), `lowPickratePenalty = 3.0` (`-3.00 ELO`, prev `3.5`), `metaPresenceBonus = 0.25` (prev `2.8`), `blindPickRiskWeight = 0.35` (unchanged), `blend30DaysBase = true` (always on `< 1,000` games; `BLEND_30_DAYS_PRIOR_GAMES = 3000`).

### Elementary SR 5v5 Log-Odds, Calibration, Breakdown, Bans & Preprocessing Formulas
- **Natural log-odds & Elo bridge (`packages/core/src/rating/ratings.ts`):**
  $$\texttt{ELO\_SCALE} = \frac{400}{\ln 10} \approx 173.7178, \qquad \operatorname{logit}(p) = \ln\!\frac{p_{\text{clamp}}}{1 - p_{\text{clamp}}}, \quad p_{\text{clamp}} = \text{clamp}(p, 0.001, 0.999)$$
  $$\sigma(z) = \frac{1}{1 + e^{-z}}\ (\text{stable for } z \ge 0\text{ vs. } z < 0), \qquad \operatorname{logitToRating}(z) = z \cdot \texttt{ELO\_SCALE}, \qquad \operatorname{ratingToLogit}(d) = \frac{d}{\texttt{ELO\_SCALE}}$$
  *(Legacy `winrateToRating` clamps `[0.0001, 0.9999]`; `ratingToWinrate(d) = 1 / (1 + 10^{-d/400})`.)*
- **Match PR, effective PR & Hill weight (`packages/core/src/draft/scoring.ts:44-79`):**
  $$\text{PR}_{\text{match}} = \frac{\text{games}}{\text{totalRoleGames}} \cdot 200\ [\%], \qquad \text{PR}_{\text{eff}} = \frac{\text{PR}_{\text{match}}}{\max(0.15,\; 1 - \text{clamp}(\text{banRate}, 0, 1))}, \qquad w_{\text{PR}} = \frac{\text{PR}_{\text{eff}}^{\alpha}}{\text{PR}_{\text{eff}}^{\alpha} + \text{Ref}^{\alpha}}$$
  `pickrateRefPct = 0.25`, `pickrateExponent = 1.5` (`totalRoleGames` sums both teams; `banRate` prevents banned meta picks from looking like niche OTPs).
- **Reliability & role weights (`scoring.ts:87-125`):**
  $$r(n) = \frac{n}{n + K}, \quad K = \begin{cases} 500 & (\texttt{PAIR\_RELIABILITY\_K\_LANE},\ \text{same lane or Bot+Sup duo}) \\ 1400 & (\texttt{PAIR\_RELIABILITY\_K\_CROSS},\ \text{other cross-map pairs}) \end{cases}$$
  Matchup (`getMatchupRoleWeight`): direct lane `1.00`, jungle-involved or Bot/Sup `0.85`, other cross-map `0.70`. Duo (`getDuoRoleWeight`): Bot+Sup `0.90`, jungle duo `0.75`, other cross-lane `0.65`.
- **State-dependent symmetric `interactionDamping` (`scoring.ts:133-141`):** `100%` at $m = 1$, linear decay to `interactionDamping = 0.80` at full 5v5 ($m = 9$):
  $$m = \max(1,\; |\text{ally}| + |\text{enemy}| - 1), \qquad t = \text{clamp}\!\left(\frac{m - 1}{8}, 0, 1\right), \qquad d_{\text{eff}} = 1 - (1 - d_{5\text{v}5}) \cdot t$$
- **Smooth ($C^\infty$) monotonic base curve (`computeEffectiveBaseLogit`, `scoring.ts:157-214`, `risk-level.ts:34-51`):**
  1. Optional 30D blend: `blend30DaysBase = true && fullGames > 0` adds `blendPrior = min(3000, fullGames)` pseudogames at `fullWr`. *(Why `3000` vs `1000`: at `1000`, Day-1 Yasuo Bot `553g @ 56.8% WR, 314w` kept `~36%` weight [`1000g: ~29%`, `3000g: ~18%`, `6000g: ~12%`, `15000g: ~5%`]; `min(3000, fullGames)` cuts `553g` to `~15%`, while Day-3+ `5k–15k+` displaces 30D.)*
  2. Tier-centered EB shrinkage: $p_{\text{post}} = \frac{w_{\text{eff}} + 180 \cdot \mu_{\text{tier}}}{n_{\text{eff}} + 180}$, $x = \operatorname{logit}(p_{\text{post}}) - \operatorname{logit}(\mu_{\text{tier}})$.
  3. `softplus`-integrated trust (`TRUST_SMOOTHING_LOGIT = 0.02`; replaced `negBlend = sigmoid(-x / 0.035)` from `OG_Teil_01.md`; slope $\approx w_{\text{PR}}$ for $x > 0$, $\approx 1$ for $x < 0$, no kink/dip near `0`):
     $$\operatorname{softplus}(x, \tau) = \tau \ln\!\left(1 + e^{x/\tau}\right), \qquad x_{\text{core}} = x - (1 - w_{\text{PR}}) \cdot \operatorname{softplus}(x, 0.02) - \operatorname{ratingToLogit}(3.0) \cdot (1 - w_{\text{PR}})$$
  4. Sigmoid-gated meta presence bonus (`banPresenceWeight = 0.35`, `metaGateCenterLogit = -0.014`, `metaGatePrShiftLogit = 0.02`, `metaGateWidthLogit = 0.011`, `metaPresenceBonus = 0.25`):
     $$\text{pres} = \text{PR}_{\text{eff}} + 0.35 \cdot 100 \cdot \text{banRate}, \qquad g = \sigma\!\left(\frac{x - (-0.014 - 0.02 \tanh(\text{pres}/15))}{0.011}\right)$$
     $$z_{\text{base}} = x_{\text{core}} + g \cdot \operatorname{ratingToLogit}(0.25) \cdot \ln(1 + \max(0, \text{pres}))$$
- **Pair calibration, Jacobi centering, CVaR blind risk & breakdown projection (`calibration.ts`, `analysis.ts`):**
  - `getRoleTierAvgWinrates` (`calibration.ts:152-186`): WeakMap-cached game-weighted role mean (fallback global weighted mean, else `0.5`), clamped `[0.001, 0.999]`; centers unnormalized datasets (e.g. `51.8%` Emerald+) to exact `50.00`.
  - Pooled pair log-odds deltas (`PAIR_SMALL_SAMPLE_PRIOR = 50`, `calibration.ts:53-131`):
    - Matchup (`computePooledMatchupDeltaLogit`): $n = \frac{n_A + n_B}{2}$, $w = \frac{w_A + (n_B - w_B)}{2}$, $\text{tierShift} = \frac{1}{2}(\ell_{\text{tier},A} - \ell_{\text{tier},B})$ (one-sided: $\ell_{\text{tier},A}$ or $-\ell_{\text{tier},B}$), $z_{\text{exp}} = \text{tierShift} + (b_A - b_B)$, $p_{\text{adj}} = \frac{w + 50\sigma(z_{\text{exp}})}{n + 50}$, $\Delta = \operatorname{logit}(p_{\text{adj}}) - z_{\text{exp}}$ ($\Delta(A,B) + \Delta(B,A) = 0$).
    - Duo (`computePooledDuoDeltaLogit`): $n = \frac{n_A + n_B}{2}$, $w = \frac{w_A + w_B}{2}$, $z_{\text{exp}} = \frac{1}{2}(\ell_{\text{tier},A} + \ell_{\text{tier},B}) + b_A + b_B$, $\Delta = \operatorname{logit}(p_{\text{adj}}) - z_{\text{exp}}$.
  - 5-pass Jacobi zero-sum centering (`getPairCalibration`, `calibration.ts:413-485`): init `mOff = rawMatchupBias`, `dOff = 0.5 * rawDuoBias`; 5 iterations damped `0.5`, `prob = games / roleTotal` (`mResidual = rawM - curM + avgOtherM`, `nextM = curM + 0.5 * mResidual - 0.5 * mGlobalMean`; `dResidual = rawD - curD - avgOtherD`, `nextD = curD + 0.5 * dResidual`). Eval: `calibratedMatchup = delta - offsetA + offsetB`, `calibratedDuo = delta - offsetA - offsetB`.
  - CVaR blind-pick risk & sparse coverage shrinkage (`calibration.ts:14-15, 188-216, 487-547`): `BLIND_PICK_TAIL_FRACTION = 0.18` (worst `18%` direct-lane opponent `effectivePrPct` mass, `loss = max(0, -calibratedDelta)`, `computeWeightedCvar`); `matchupCoverage` = `opponent.effectivePrPct`-weighted mean of real `getPairReliability` (not key count); `WELL_SAMPLED_MIN_PR_PCT = 2.0` defines `roleAvgBlindPickRisk`; conservative shrinkage:
    $$R_{\text{eff}} = \text{cov} \cdot R_{\text{raw}} + (1 - \text{cov}) \cdot (1.1 \cdot \bar{R}_{\text{role}})$$
    Drops to `0` once direct lane opponent is picked (`analysis.ts:346-350`).
  - Exact additive `ScoreBreakdown` secant projection (`analysis.ts:206-214`, `ScoreBreakdownTooltip.tsx:26-73`):
    $$\text{secantScale} = \begin{cases} \frac{\text{draftScore} - 50}{z_{\text{total}}} & |z_{\text{total}}| > 10^{-9} \\ 25 & \text{else} \end{cases}$$
    Guarantees $50 + \text{base} + \text{matchups} + \text{synergy} + \text{blindPick} \equiv \text{draftScore}$; `getSlotScoreBreakdown` splits duo ratings `r.rating / 2`.
- **Ban suggestions (`packages/core/src/draft/bans.ts`) & `banRate`:**
  - `getBanSuggestions` needs **no** global ban rates; per open role $r$ w/ $n_{c,r}$, $N_r = \sum_{c'} n_{c',r}$:
    $$p_{c,r} = \frac{n_{c,r}}{N_r}, \qquad \bar{w}_r = \sum_{c'} p_{c',r} \cdot w_{\text{enemy}}(c', r), \qquad \text{threat}_{c,r} = p_{c,r} \cdot (w_{\text{enemy}}(c, r) - \bar{w}_r), \qquad \text{score}_c = \sum_r \max(0, \text{threat}_{c,r})$$
    Display filter: `MIN_ROLE_THREAT = 0.00005` (fallback `threats.slice(0, 1)`).
  - Global `banRate` **is** scraped in `current-patch.json` (e.g. Pyke `27.4%`, Lee Sin `26.7%`, LeBlanc `25.0%`, Zed `23.7%`); feeds `scoring.ts` (`getEffectivePickratePct`, `presencePct = effectivePr + 0.35 * banRate * 100`), not `getBanSuggestions`.
- **Canonical role alignment & 0-jungler 5! solver (`Role.ts`):**
  - `sortTeamByCanonicalRole` (unknown -> rank `99`, stable by `originalIndex`) & `alignTeamToCanonicalSlots` (`lanes[0..4]` `TOP → JGL → MID → BOT → SUP` + `overflow`) keep `DraftHistoryView.tsx`, `LaneBoardTable.tsx`, `draftCardCanvas.ts` aligned.
  - 0-jungler enemy comps (e.g. `Malphite / Twitch / Lulu / Yasuo / Kog'Maw`) = expected behavior, not bug: enemy spells hidden in Champ Select -> 5! solver prefers `4× main + 1× niche (Twitch JGL)` over `3× off-role (Malphite JGL ~0.10 × Yasuo TOP ~0.15 × Kog'Maw MID ~0.04 = 0.0006)`. Real jungler corrects at `InProgress` (Smite `11`) and post-game (`/games/{gameId}`).
- **Dataset preprocessing, patch offset & rationale:**
  - `removeRankBias(dataset)` (`packages/core/src/models/dataset/Dataset.ts:30-100`): sums `wins`/`games` across all champs/roles, subtracts `rankRating = winrateToRating(rankWins / rankGames)` in Elo space (clamp `[0.0001, 0.9999]`) from base WRs, matchups, synergies, `statsByTime` (centers SR `~50.00%`; **never** on `aram-dataset.json`, Invariant #19).
  - `formatPatch("16.24.1")` (`apps/frontend/src/utils/strings.ts:1-5`): adds `+10` to major -> `"26.24"`. DDragon & Lolalytics require `16.24` (`patch=26.24` -> HTTP `404`).
  - SR `banRate` (`apps/dataset/src/lolalytics/index.ts:154-165`): `header.br` (`0–100`, e.g. Yasuo Mid `25.82` on `16.23.1`) -> `Math.min(1, Math.max(0, rawBanRate / 100))` in `ChampionRoleData.banRate` (fallback `0`).
  - Discarded Lolalytics SR `header` fields: `pr`, `avgWr`, `avgWrDelta`, `rank`, `rankTotal`, `tier`, `topWin`, `topElo`, `counters` (+ `sidebar.depth`/`topStats`).
  - `region=all` Emerald+ (not EUW-only): EUW-only cuts 3-item sequence samples (`apps/dataset/src/lolalytics/build-itemset.ts:44`) `~75–80%`, pushing champs `< 1000` into 30D fallback.
  - Concave prior/trust curve (not linear): info gain is sublinear (`50 -> 550` removes noise; `10k -> 10.5k` shifts WR `~0.02%`). Linear `0–5%` halves `2.5%` PR (or rewards high PR unboundedly); Bayesian `n/(n+k)`, SE `∝ 1/√n`, and OTP mastery are concave.
  - Lolalytics Tierlist vs. Shakedown Draft Score: Lolalytics `S+..D-` weights (1) WR vs Emerald+ avg (`~51.5–52%`), (2) **PBI** (Pick Ban Influence), (3) top mains WR (`Diamond+`, `50+` games / `90` days), (4) top mains avg Elo. Shakedown estimates 5v5 win prob around `50.0%` w/ **no** popularity bonus (Thresh `50.7% WR`, `13% PR` -> `~50.6`).

### Calibrated Game-Length Curve (`computeSmoothedScalingCurve`, `analysis-view.ts`)
5 buckets $t \in \{\text{0–20}, \text{20–25}, \text{25–30}, \text{30–35}, \text{35+}\}$ w/ Train-fitted, Holdout-confirmed $\gamma_t = [4.600,\; 3.319,\; 0.327,\; 2.630,\; 2.844]$:
$$
\text{rawShiftLogit}_t = \text{logit}\!\left(\text{clamp}\!\left(p_{\text{base}} + \frac{\text{rawDiffPct}_t}{100},\; 0.05,\; 0.95\right)\right) - \text{logit}(p_{\text{base}})
$$
$$
p_{\text{cal}, t} = \sigma\!\Big(\text{logit}(p_{\text{base}}) + \gamma_t \cdot \text{rawShiftLogit}_t\Big)
$$
Display clamp `[25%, 75%]` (`MIN_ANCHORED_WINRATE_PCT = 25`, `MAX_ANCHORED_WINRATE_PCT = 75`); proportionally scaled tooltip shifts (`allyTempoShiftPct - enemyTempoShiftPct === tempoShiftPct`). Fixed $\alpha_t = 0$ (zero-sum symmetry), $\beta_t = 1$ (flat anchor at neutral scaling).

### Zero-Centered Pure Scaling Shape, Tempo Callout & Insights Helpers (`packages/core/src/draft/analysis-view.ts`)
- **Raw 30D diff bug:** ignoring matchups/synergies made `Draft Verdict` (`Ally 54.33%`) contradict `Power Curve` (`-2.8% / -2.5% / -1.3%` every phase).
- **`computeChampionScalingShapes` (`SCALING_PRIOR_GAMES = 50`):**
  1. Per bucket $t \in \{\text{0-20}, \text{20-25}, \text{25-30}, \text{30-35}, \text{35+}\}$: `30-days` `statsByTime[t]`, fallback `current-patch` (skip `null`, non-finite, `games <= 0`).
  2. EB shrinkage: $w_{c,t} = 100 \cdot \frac{\text{clamp}(W_{c,t}, 0, G_{c,t}) + 0.5 \cdot 50}{G_{c,t} + 50}$.
  3. Per-champ mean over available buckets: $\bar{w}_c = \frac{1}{|T_c|} \sum_{t \in T_c} w_{c,t}$; zero-centered shape: $s_{c,t} = w_{c,t} - \bar{w}_c$.
  4. **Normalization (`summarizeTeamBucketShape`):** divides by `shapes.length` (champs w/ *any* scaling data), **not** bucket-local `validCount` -> stays zero-centered when buckets missing. Output: `rawDiffPct_t = ally.tempoShiftPct - enemy.tempoShiftPct`, scaled in Stage 11 by `SCALING_BUCKET_GAMMA`, clamped `[25, 75]` *(initial `OG_Teil_02.md` clamped `[35, 65]`)*.
- **`buildTempoCallout`:** `Early = avg(p0, p1)`, `Mid = p2`, `Late = avg(p3, p4)`; `slope = lateShift - earlyShift`; `thr = 0.5`, `minAdv >= 0.4` / `maxAdv <= -0.4`, `|slope| >= 0.8`, fallback `>= 51` / `<= 49`.
- **`DAMAGE_SKEW_THRESHOLD_PCT = 65` (`extractDamageProfileAlert`):** `VerdictBanner.tsx` badge (`>= 65%` Physical/Magic; enemy checked before ally; `secondary` holds optional 2nd warning).
- **`extractDraftInsights` & `buildTeamLaneSides`:** `topAllyEdge` requires `allyDelta > 0.005`, `biggestEnemyThreat < -0.005`. Duo ratings split `r.rating / 2`; `isTopImpact = true` on first champ w/ highest `netDelta` when `byRole.size >= 2 && highestNetDelta > 0.15`.

### Empirical Validation Results (`patch-16-24`, $N = 51,076$, Holdout $N = 10,215$)
- **Main model (`shadow_pure_prediction_opt` vs. `shakedown_prod_balanced`):**
  - **Val ($N = 10,215$):** LL `0.68725 -> 0.68417` ($\Delta\text{LL} = -0.00308$, $p = 0.0005$), ROC-AUC `0.5688 -> 0.5745`, ECE `2.30 pp -> 0.34 pp`.
  - **Sealed Holdout ($N = 10,215$):** LL `0.68822 -> 0.68523` ($\Delta\text{LL} = -0.00300$, $p = 0.0005$), BSS `+0.0098 -> +0.0157`, ROC-AUC `0.5615 -> 0.5715` (`+1.00 pp`), acc `54.52% -> 55.35%` (`full_opt`: `55.48%`), ECE `2.00 pp -> 0.28 pp`, cal slope `1.696 -> 0.906`.
- **Ablation (Holdout):** no matchups `+0.00275` ($p = 0.0005$), no synergies `+0.00096` ($p = 0.0005$), `+ 30D Stabilize` `-0.00040` ($p = 0.0005$), `prod_meta` worse than `balanced` (`+0.00008`, $p = 0.0035$).
- **Bonus A–D (Holdout-confirmed):**
  - *Module A:* `pickrateRefPct` & `metaPresenceBonus` worsen LL monotonically; `pure_opt` beats `prod_balanced` in all Kai'Sa (`WR < 50%, PR >= 15%`) & Sion (`WR >= 51.5%, PR < 1%`) slices.
  - *Module B:* conditional Holdout LL `0.68523` (`static_pure_opt`) -> `0.67897` (`cal_curve`; `0–20m` AUC `0.6454`, `35+m` AUC `0.5771`).
  - *Module C:* 11/11 5-man comp features = `NOISE` (Holdout combined: $\Delta\text{LL} = +0.00005$, $p = 0.8171$).
  - *Module D:* tails calibrated (`<40%`: Pred `36.88%` vs Emp `38.38%`; `>=60%`: Pred `63.03%` vs Emp `62.16%`); Shapley role ranking (max err `3.33e-16`) improves all 5 roles (`ALL` AUC `0.5287 -> 0.5335`, Q5–Q1 spread `+7.36 pp -> +8.37 pp`).
- **Stage-11 proof details (`stash@{0}`):**
  - **Anti-double-damping (`shadow-evaluator.ts:101-107, 1340-1345, 1436-1440`):**
    ```ts
    const effectiveDamping = cfg.interactionDamping; // 0.8
    const temp = cfg.temperature;
    const baseScale = cfg.baseWeight * temp;
    const matchupScale = cfg.matchupWeight * effectiveDamping * temp;
    const synergyScale = cfg.synergyWeight * effectiveDamping * temp;
    ```
    Train counterfactuals ($N = 30,646$): `pure_opt` w/o `× 0.80` -> Base `0.929`, Matchup `1.456` (`+24%`), Synergy `1.241` (`+24%`); rescaled `1.0934 -> 1.00` (factor `0.9146`) -> Base `0.850`, Matchup `1.065`, Synergy `0.908` (matches Stage 11 `0.850 / 1.064 / 0.904`).
  - **Module B Train fit (`stash@{0}^3:tools/validation/src/evaluation/bonus-analysis.ts:908-911, 976-993`):** `fitLogisticRegression([[1, zBase, pureShiftLogit]], ty, { l2: 1e-4 })` -> $z_t = \alpha_t + \beta_t z_{\text{base}} + \gamma_t \cdot \text{pureShiftLogit}_t$. Caveat: $\gamma_0 = +4.600$ (`0–20m`) fits `N = 1,039` conditional FF15 stomps ending `< 20m`.
  - **Option A vs. B (Holdout):** `shadow_full_opt` (A) `0.68534` LL (`55.48%` acc) vs `shadow_pure_prediction_opt` (B) `0.68523` LL (`55.35%` acc); `Δ = +0.00011` LL, `0.0004` AUC.
  - **Representativeness & Sion pool:** `19.8%` Master share vs `~5–8%` Lolalytics `emerald_plus` (`EMERALD IV` guard + higher Master play rate); Emerald AUC `0.5646`, Diamond AUC `0.5758` across `27,225` accounts (`avg 1.88` matches/seed). Pooled Sion archetype (`< 1% PR, >= 51.5% WR`, `2,120` matches): `50.33%` actual (Val `51.44%`, Holdout `49.26%`, `±3 pp` 95% CI) vs Option-A Holdout pred `50.09%`.

## 4.9 Validation Methodology, 1-Hop Active Seeding & Bonus Analyses A–D (`tools/validation/`)

### A) Snapshot, Collector & Rate-Limiter Architecture
- **Snapshot (`snapshot.ts`):** fetches `current-patch.json` & `30-days.json` via `fetchDatasetWithFallback` (`packages/core/src/dataset/dataset-loader.ts`; primary GitHub raw `datasets/v5`, fallback `bucket.draftgap.com`), hashes `SHA-256` (`Bun.CryptoHasher`), freezes `snapshotTimestampMs = Date.now()` *after* download, refuses overwrite w/o `--force`.
- **Per-host rate limiter (`src/riot/rate-limiter.ts`):** separate queues for `europe`, `asia`, `americas`, `sea`; parses `X-App-Rate-Limit(-Count)` & `X-Method-Rate-Limit(-Count)`, waits proactively via `computeSafetyReserve(limit)`. `429`: `Retry-After` + `250 ms` jitter (`maxRateLimitRetries = 8`). `5xx`/timeout (`15,000 ms`): exp backoff (`maxServerRetries = 5`). `401`/`403`: immediate abort.
- **Stratified seed sampling + bounded 1-hop active seeding (`collector.ts`, `db.ts`):**
  - **Tier weights (`STRATIFIED_SEED_BUCKETS`):** `EMERALD` (IV–I) `65%` (`16.25%`/div), `DIAMOND` (IV–I) `27%`, Apex (`MASTER`/`GRANDMASTER`/`CHALLENGER`) `8%`. Uses `entry.puuid` directly; `/lol/summoner/v4/summoners/{summonerId}` fallback only.
  - **4 strict 1-hop rules:** accepted match enqueues 9 other lobby PUUIDs via `INSERT OR IGNORE` at `depth = 1` (inheriting source `region`, `tier`, `division`) iff: (1) `oneHopEnabled === true`, (2) `seed.depth === 0` (no `depth=2` recursion), (3) `!(seed.tier === "EMERALD" && seed.division === "IV")` (**Platinum-drift guard**), (4) match accepted.
  - **Caps & scheduling:** consume `pending` `depth=1` first (`--max-per-hop-seed`, default `2`), then fresh `depth=0` League-V4 seeds (`--max-per-seed`, default `4`).
  - **Match filters:** `info.queueId === 420`, `info.gameStartTimestamp >= manifest.snapshotTimestampMs`, `extractMajorMinor(info.gameVersion) === manifest.patchMajorMinor`, `info.gameDuration >= MIN_MATCH_DURATION_SECONDS` (`600` on `cdc0138`; init `300`), no `gameEndedInEarlySurrender`, exact 5 Blue + 5 Red bijective `{TOP, JUNGLE, MIDDLE, BOTTOM, UTILITY}`, all 10 `championId`s in `current-patch.json`, consistent `win` flags.

### B) Verified `patch-16-24` Audit (`matches.sqlite`, Read-Only)
| Metric | Value |
|---|---|
| Accepted / Rejected | `51,076` accepted / `1,999` rejected (`96.23%` accept rate) |
| Top reject reasons | `short_duration`: `1,548`, `pre_snapshot_leak`: `441`, `invalid_role_bijection`: `7`, `aborted_game`: `3` |
| Time window (UTC) & build | `2026-12-12T10:43:33.020Z` .. `2026-12-13T18:14:20.930Z` (~31.5 h); single build `16.24.846.9498` (`0` B-patch drift) |
| Match duration | `600 s`–`3,649 s` (mean `1,711.30 s` = `28.52 min`) |
| Blue WR (total / regions) | Total `49.70%` \| `euw1`: `18,285` (`48.33%`), `kr`: `17,570` (`50.98%`), `na1`: `15,221` (`49.85%`) |
| Seed tier share (matches) | `EMERALD`: `27,079` (`53.02%`), `DIAMOND`: `12,836` (`25.13%`), `MASTER`: `10,135` (`19.84%`), `CHALLENGER`: `537` (`1.05%`), `GRANDMASTER`: `489` (`0.96%`) |
| Seed depth (matches) | `depth=0`: `4,663` (`9.13%`), `depth=1`: `46,413` (`90.87%`) |
| Seeds (Total / Active / Max / Avg) | `depth=0`: `18,391` / `1,947` / Max `4` / Avg `2.39` \| `depth=1`: `29,805` / `25,278` / Max `2` / Avg `1.84` \| Total active: `27,225` (Avg `1.88`) |
| Leakage / Patch / Platinum guard | Pre-snapshot: `0` (PASS) \| Patch mismatch: `0` (PASS) \| `EMERALD IV depth=1` seeds: `0` (OK) |

### C) Train-Calibrated Shadow Parameters (`report.md`, Hybrid Powell + Nelder-Mead, Objective: Log-Loss)
- **`shadow_pure_prediction_opt` (`969` evals, `33,876 ms`, Train `0.68687 -> 0.68316`, Val `0.68721 -> 0.68417`):** `blend30DaysBase=true`, `temperature=1.0934`, `baseWeight=0.8498`, `matchupWeight=1.3314`, `synergyWeight=1.1352`, `basePriorGames=179.2`, `pairReliabilityKLane=501.2`, `pairReliabilityKCross=1396.3`, `blueSideOffsetLogit=+0.0046` *(rec heuristics off)*.
- **`shadow_full_opt` (`1,410` evals, `30,903 ms`, Train `0.68706 -> 0.68321`, Val `0.68725 -> 0.68426`):** `blend30DaysBase=true`, `temperature=1.1083`, `baseWeight=0.8244`, `matchupWeight=1.3175`, `synergyWeight=1.1175`, `basePriorGames=201.3`, `pairReliabilityKLane=501.2`, `pairReliabilityKCross=1396.3`, `blueSideOffsetLogit=+0.0046`, `usePickrateDamping=true`, `pickrateRefPct=0.250`, `lowPickratePenalty=3.008`, `metaPresenceBonus=0.228`.
- **Post-hoc 4-param regression (Train):** `balanced` ($\alpha=+0.0039$, $\beta_{\text{base}}=1.4484$, $\beta_{\text{matchup}}=2.6758$, $\beta_{\text{synergy}}=2.2849$) | `balanced_30d` ($\alpha=+0.0041$, $\beta_{\text{base}}=1.4677$, $\beta_{\text{matchup}}=2.6779$, $\beta_{\text{synergy}}=2.2726$).
- **Split:** deterministic SHA-256(`seed:matchId`) (`DEFAULT_SPLIT_SEED = 20261212`), stratified by `(region, blue_win)`: Train `30,646`, Val `10,215` (Blue WR `49.68%`), Holdout `10,215` (Blue WR `49.71%`).

### D) Bonus Analyses A–D: Full Val & Holdout Results (`bonus-report.md`)
*(All fits on Train $N = 30,646$ only; `--unlock-holdout` runs read-only one-shot `holdoutConfirmation` via `fitModule{B,C}OnTrain` -> `evaluateModule{B,C}OnSplit`.)*

#### Module A — Archetypes (`Kai'Sa` vs. `Sion`) & 1D Sweeps (`shadow_full_opt`)
| Slice | Split | $N$ | Emp WR [95% Wilson] | `prod_bal` (Pred / LL / AUC) | `pure_opt` (Pred / LL / AUC) |
|---|---|---|---|---|---|
| Kai'Sa (`WR<50%, PR>=15%`) | Val | `2,837` | `47.09%` `[45.26%, 48.93%]` | `48.54%` (`+1.45 pp`) / `0.68662` / `0.5627` | `47.82%` (`+0.73 pp`) / `0.68447` / `0.5652` |
| Kai'Sa (`WR<50%, PR>=15%`) | Holdout | `2,852` | `49.16%` `[47.33%, 50.99%]` | `48.36%` (`-0.80 pp`) / `0.68746` / `0.5639` | `47.52%` (`-1.64 pp`) / `0.68404` / `0.5756` |
| `PR>=12% & WR<48.5%` | Val | `903` | `46.62%` `[43.39%, 49.88%]` | `48.32%` (`+1.69 pp`) / `0.68317` / `0.5890` | `47.45%` (`+0.83 pp`) / `0.67762` / `0.5921` |
| `PR>=12% & WR<48.5%` | Holdout | `952` | `46.85%` `[43.70%, 50.02%]` | `48.05%` (`+1.20 pp`) / `0.68499` / `0.5725` | `46.99%` (`+0.14 pp`) / `0.67750` / `0.5911` |
| Sion (`WR>=51.5%, PR<1.0%`) | Val | `1,044` | `51.44%` `[48.41%, 54.46%]` | `49.49%` (`-1.94 pp`) / `0.68744` / `0.5745` | `51.20%` (`-0.24 pp`) / `0.68386` / `0.5798` |
| Sion (`WR>=51.5%, PR<1.0%`) | Holdout | `1,076` | `49.26%` `[46.28%, 52.24%]` | `49.41%` (`+0.15 pp`) / `0.68905` / `0.5498` | `50.99%` (`+1.73 pp`) / `0.68538` / `0.5683` |
| Sion (`WR>=52.0%, PR<2.0%`) | Val | `946` | `50.74%` `[47.56%, 53.92%]` | `49.49%` (`-1.25 pp`) / `0.68654` / `0.5693` | `51.53%` (`+0.79 pp`) / `0.68239` / `0.5769` |
| Sion (`WR>=52.0%, PR<2.0%`) | Holdout | `939` | `53.25%` `[50.05%, 56.42%]` | `49.73%` (`-3.52 pp`) / `0.68684` / `0.5752` | `52.14%` (`-1.10 pp`) / `0.67805` / `0.5908` |

*(Note: `WR<50% & PR>=20%` had `N=0` in patch.)*
- **1D sweep `pickrateRefPct` (`[0, 0.25, 0.5, 1.0, 1.5, 2.3]`):** global LL increases monotonically Val `0.68418 -> 0.68450` (AUC `0.5745 -> 0.5729`, Sion residual `-0.29 pp -> -2.08 pp`), Holdout `0.68524 -> 0.68539` (AUC `0.5715 -> 0.5710`).
- **1D sweep `metaPresenceBonus` (`[0, 0.25, 0.5, 1.0, 2.0, 2.8]`):** global LL increases Val `0.68426 -> 0.68444`, Holdout `0.68531 -> 0.68590`.

#### Module B — Game-Length Curve & Train-Only EB Scaling Index ($k = 50$)
$$
\text{lateMinusEarlyLogit}_{c,r} = \text{logit}\!\left(\frac{W_{\ge 30\text{m}} + 25}{G_{\ge 30\text{m}} + 50}\right) - \text{logit}\!\left(\frac{W_{< 25\text{m}} + 25}{G_{< 25\text{m}} + 50}\right)
$$
- **Total LL (`computeSmoothedScalingCurve`, `statsByTime[0..4]`):**
  - **Val:** `prod_balanced` `0.68725 -> 0.68518` (`prod_curve`) | `pure_opt` `0.68417 -> 0.68226` (`pure_opt_curve`) -> **`0.67955`** (`cal_curve`, Train $\gamma_t$).
  - **Holdout:** `prod_balanced` `0.68822 -> 0.68562` (`prod_curve`) | `pure_opt` `0.68523 -> 0.68279` (`pure_opt_curve`) -> **`0.67897`** (`cal_curve`).
- **5 buckets (Train $\gamma_t$ & `cal_curve` LL / AUC):**
  - `0–20m`: $\gamma_t = +4.600$ | Val `0.65928 / 0.6487` | Holdout `0.65789 / 0.6454`
  - `20–25m`: $\gamma_t = +3.319$ | Val `0.67056 / 0.6158` | Holdout `0.66883 / 0.6220`
  - `25–30m`: $\gamma_t = +0.327$ | Val `0.68281 / 0.5810` | Holdout `0.68097 / 0.5909`
  - `30–35m`: $\gamma_t = +2.630$ | Val `0.68736 / 0.5636` | Holdout `0.68893 / 0.5576`
  - `35+m`: $\gamma_t = +2.844$ | Val `0.68292 / 0.5764` | Holdout `0.68373 / 0.5771`
- **Cross-table (`teamScalingDiff` Q1 vs. Q5 × duration):**
  - **Val:** Q1 (`-0.8521`): `57.88%` (`<25m`, `n=565`) -> `35.09%` (`>=35m`, `n=285`); Q5 (`+0.8392`): `42.64%` (`<25m`, `n=537`) -> `53.10%` (`>=35m`, `n=290`).
  - **Holdout:** Q1 (`-0.8435`): `58.60%` (`<25m`, `n=558`) -> `39.66%` (`>=35m`, `n=295`); Q5 (`+0.8665`): `42.04%` (`<25m`, `n=540`) -> `56.52%` (`>=35m`, `n=299`).

#### Module C — 5-Man Comp Residual Test (DDragon `16.24.1`, `173` Champions + Repo Tags)
- **11 features** (Train z-std, L2 `3.26e-5`/sample, paired bootstrap $B=2000$): `fullAdVsTank`, `fullApVsTank`, `damageImbalance`, `frontlineDiff`, `repoFrontlineDiff`, `noFrontlineFlag`, `rangeDiff`, `rangedCountDiff`, `scalingDiff`, `highCcDiff`, `healScoreDiff` (repo tags `TANK_CHAMPIONS`, `FRONTLINE_BRUISERS`, `HIGH_CC_CHAMPIONS`, `HEAVY_HEAL_CHAMPIONS`, `MODERATE_HEAL_CHAMPIONS` from `apps/frontend/src/utils/matchCallouts.ts`).
- **Result:** **11/11 single + COMBINED = `NOISE` on Val AND Holdout.**
  - **Val COMBINED:** `LL 0.68436`, `ΔLL = +0.00019 [-0.00023, +0.00061]`, `p = 0.3813`, `ΔAUC = -0.0001`.
  - **Holdout COMBINED:** `LL 0.68528`, `ΔLL = +0.00005 [-0.00037, +0.00049]`, `p = 0.8171`, `ΔAUC = -0.0003`.

#### Module D — 12-Bucket Tail Calibration & Additive Shapley Role Decomposition
- **Extreme buckets (`shadow_pure_prediction_opt`):**
  - `<40%`: Val (`N=880`) Pred `36.65%` vs Emp `38.41%` (`+1.76 pp`) | Holdout (`N=826`) Pred `36.88%` vs Emp `38.38%` (`+1.49 pp`, CI `[35.12%, 41.74%]`).
  - `>=60%`: Val (`N=740`) Pred `63.20%` vs Emp `63.51%` (`+0.32 pp`) | Holdout (`N=703`) Pred `63.03%` vs Emp `62.16%` (`-0.87 pp`, CI `[58.52%, 65.67%]`).
- **Shapley slot attribution:** `slotDiff_r` decomposes direct lane (`1.0 × M(B_r, R_r)`), cross-matchups (`0.5 × sum`), duos (`0.5 × sum`), and base (`1.0 × diff`) additively ($\sum_{r=0}^4 \text{slotDiff}_r = z_{\text{total}} - \alpha_{\text{blue}}$, max err Val `4.44e-16` / Holdout `3.33e-16`):

| Role | Val `prod` AUC | Val `pure_opt` AUC (Spread) | Holdout `prod` AUC | Holdout `pure_opt` AUC (Spread) |
|---|---|---|---|---|
| `TOP` | `0.5282` | `0.5333` (`+8.47 pp`) | `0.5283` | `0.5352` (`+9.35 pp`) |
| `JGL` | `0.5328` | `0.5333` (`+7.34 pp`) | `0.5258` | `0.5290` (`+6.51 pp`) |
| `MID` | `0.5380` | `0.5463` (`+11.26 pp`) | `0.5279` | `0.5311` (`+8.71 pp`) |
| `BOT` | `0.5408` | `0.5424` (`+11.11 pp`) | `0.5288` | `0.5346` (`+8.91 pp`) |
| `SUP` | `0.5225` | `0.5256` (`+5.78 pp`) | `0.5331` | `0.5382` (`+8.86 pp`) |
| **`ALL`** (`51,075`) | `0.5325` (`+8.31 pp`) | **`0.5362`** (`+9.04 pp`) | `0.5287` (`+7.36 pp`) | **`0.5335`** (`+8.37 pp`) |

## 4.11 Local Match-Phase Detection, Live Spell Mapping, Rune Matching & Independent Role Shares

### A) Match-Phase State Machine (`matchPhase.ts` & `App.tsx`)
LCU can skip `ChampSelect -> GameStart -> InProgress` in `< 1 s`; `resolveEffectiveMatchPhase` combines both signals:
- **`"in_game"`:** Live Client API online (`snapshot.phase !== "not_in_game"`) **AND** (`gameTime > 0.1` **OR** event `eventName === "GameStart"`).
- **`"loading"`:** Live Client API online w/ `gameTime <= 0.1` and no `GameStart` event **OR** Live API offline while `lcuGameflowPhase ∈ {"GameStart", "InProgress"}`.
- **`"not_in_game"`:** all other states (incl. `ChampSelect`, `PreEndOfGame`, `WaitingForStats`, `EndOfGame`, `Lobby`, `None`).
- **One-shot per-match auto-switch guards (`App.tsx`):** `matchSeq` increments on match exit; `autoSwitchedAnalysisMatchSeq` switches SR to `Analysis` `1×` in Loading (calls `syncGameflowRolesIfNeeded()`); `autoSwitchedInGameBuildsMatchSeq` switches to `Builds` `1×` (incl. late-join; `matchEnteredInGameSeq` blocks jump back to `Analysis`). Champ Select: `autoSwitchedBuildsSeq` (own lock-in) & `autoSwitchedAllAlliesBuildsSeq` (all allies locked) switch SR to `Builds` — later manual tab clicks are never overridden.

### B) Language-Independent Summoner-Spell Mapping (`apps/frontend/src-tauri/src/live_client.rs`)
`resolve_summoner_spell_id(raw_display_name, display_name)` matches `rawDisplayName` case-insensitively (`match_spell_key`) first, then `displayName` (`match_spell_display_name`, EN/DE fallback):

| `rawDisplayName` Substring | Spell ID | Display-Name Fallback (EN / DE) |
|---|---|---|
| `summonerflash` | `4` | `flash` / `blitz` |
| `summonerdot` | `14` | `ignite` / `entzünden` |
| `teleport` *(incl. `S12_SummonerTeleportUpgrade`)* | `12` | `teleport` *(via `match_spell_key` first; no DE alias)* |
| `summonersmite` *(incl. `S5_SummonerSmite*` / `Avatar*`)* | `11` | `smite` / `zerschmettern` |
| `summonerhaste` | `6` | `ghost` / `geist` |
| `summonerheal` | `7` | `heal` / `heilung` |
| `summonerbarrier` | `21` | `barrier` / `barriere` |
| `summonerexhaust` | `3` | `exhaust` / `erschöpf` |
| `summonerboost` | `1` | `cleanse` / `läuter` |
| `summonersnowball` | `32` | `snowball` / `mark` / `markieren` |

Defensive `#[serde(default)]` + `Option<...>` in `RawAllGameData` / `RawFullRunes` / `RawPlayerRunes` / `RawSummonerSpells` (IDs `<= 0` dropped; empty rune/spell objects -> `None`). *(`match_spell_display_name` at `live_client.rs:518-553` runs `match_spell_key(&lower)` first so EN `"teleport"` -> `12`; only DE alias absent. Rust serde structs at `live_client.rs:25-95`, all `#[serde(rename_all = "camelCase")]`: `LiveRunes` `{ keystoneId, primaryStyleId, subStyleId: Option<u32>, generalRuneIds: Vec<u32>, statShardIds: Vec<u32> }`, `LivePlayerRunes` `{ keystoneId, primaryStyleId, subStyleId: Option<u32> }`, `LivePlayerData.summonerSpellIds: Option<Vec<u32>>`.)*

### C) Live Rune/Spell Matching & Polling Decoupling (`apps/frontend/src/utils/liveBuildMatch.ts`)
- **Equality memos (`LiveGameContext.tsx`):** `activePlayerRunes` (`areLiveRunesEqual`), `activePlayerSummonerSpellIds` (`areNumberArraysEqual`), `liveRoleByChampKey` (Map content equality), `activeInventoryIds` (`areNumberArraysEqual`) decouple pure `gameTime`/`CS`/`kills` ticks from selection effects while propagating real hydrations (`null -> partial -> full`, item buy/upgrade).
- **Matching & off-meta fallback:**
  - `findMatchingRunePageIndex` (`liveBuildMatch.ts:271-331`): scans `runePages.slice(0, 4)` only; `primaryPerks` (`len >= 4`) & `secondaryPerks` (`len >= 2`) use order-independent `sameNumberSet`; `statShards` use **positional** equality when both length `3`. Partial payload (keystone + tree IDs) falls back to `(primaryStyleId, subStyleId, primaryPerks[0])`.
  - `buildSyntheticEquippedRunePage` (`liveBuildMatch.ts:172-263`): `keystoneId` (fallback `generalRuneIds[0]`), infers missing style IDs via `findTreeIdContainingRune` (`staticGameData.runeTrees`), partitions `generalRuneIds` by tree ID sets (fallback `.slice(0, 4)` / `.slice(4, 6)` w/o tree data), forces `keystoneId` to `primaryPerks[0]`, caps `statShards` to `.slice(0, 3)` (`> 0`), sets `games: 0, pickrate: 0, winrate: 0`.
  - `findMatchingSummonerIndex` (`liveBuildMatch.ts:333-349`): scans `summoners.slice(0, 3)` via sorted string signatures (`[...ids].map(String).sort().join(",")`), D/F-swap invariant (`[12, 4]` matches `["4", "12"]`).
  - `resolveSnapshotInventoryIds` (`liveBuildMatch.ts:103-135`): `[]` outside `phase === "in_game"`; for `isSelf && activePlayerRiotId` checks `matchesActiveRiotId && resolveDatasetChampionKey === champId`, else `(activePlayerTeam, championKey)`. `matchesActiveRiotId` (`matchPhase.ts:39-50`): full lowercase/trimmed Riot ID first, then prefix before `#`.

### D) Dual Role-Probability Sources (`apps/frontend/src/components/draft/Pick.tsx`) & Conditional Team Roles (`role-predictor.ts`)
- **Auto-pills on unlocked opponent tiles:** team-conditional inference (`opponentSlotRoleProbabilities()`), capped at Top-1 or Top-2 (if 2nd role `>= 0.1`; `visibleOpponentAutoPills`).
- **`predictConditionalRolesForTeam` (`packages/core/src/role/role-predictor.ts`):** `MIN_RAW_ROLE_SHARE = 0.01`, `MIN_CONDITIONAL_ROLE_PROB = 0.05`. `getTeamComps(champions, { excludeHovered })` strips `hovered` enemy slots before permutation search. If `enforceFixedRole && slot.role !== undefined` (non-overridden ally LCU role) -> exact `Map([[slot.role, 1]])`. Else `solveSlotConditionalRawProbabilities` solves teammate assignments $j \neq i$ (string slot-index tokens prevent duplicate/hover collisions) while relaxing slot $i$'s manual override (keeps flex roles like `JGL 60%`, `TOP 30%` visible). 4-step fallback when empty: `(0.01, respectTeammateRoles=true)` -> `(0, true)` -> `(0, false)` -> raw `shares[r]`. Noise filter keeps `(totalGames === 0 || shares[r] >= 0.01) && condProb >= 0.05` or forced `activeRole ?? role` (fallback best single role), sorted descending.
- **5-role popover (`RoleProbabilitySelector` in `Pick` & `PickSlotMenuItems`):** independent dataset distribution (`getChampionDatasetRoleShares`):
  $$
  s_r = \frac{\text{statsByRole}[r].\text{games}}{\sum_{j \in \text{ROLES}} \text{statsByRole}[j].\text{games}}
  $$
  *(Fallback `dataset30Days()` only if `currGames < 200`, matching `DraftAnalysisContext.tsx`.)* `formatRoleSharePercent`: `0` -> `"—"`, `0 < s_r < 0.01` -> `"<1%"`, `s_r >= 0.01` -> `${Math.round(s_r * 100)}%`.

## 4.13 Persistent `buildSelection` State Machine & Draft-History Archive Math (`v1.5.2` / `v1.5.4`)

### A) `buildSelection` Identity & Live Reconciliation (`apps/frontend/src/utils/buildSelection.ts`)
- **Primitive identity key:**
  $$
  k_{\text{id}} = \text{mode} + \text{":"} + (\text{championKey} \mathbin{??} \text{"none"}) + \text{":"} + (\text{role} \mathbin{??} \text{"none"})
  $$
- **Fields:** `identityKey`, `selectedRunePage`, `selectedSummoner`, `selectedSkillMaxIndex`, `manualRuneSelected`, `manualSummonerSelected`, `liveRuneAppliedKey`, `liveSpellAppliedKey`.
- **Polling invariants (`reconcileLiveBuildSelection`):**
  - Same `identityKey` -> never resets; `manualRuneSelected` / `manualSummonerSelected` permanently block auto live overwrites (even on delayed Live API payloads).
  - `preserveEquippedSelection = true` (Loading / In-Game for `displayedTarget.isSelf`) holds `"equipped"` & `live*AppliedKey` across brief Live API misses; returning to Champ Select (`false`) resets unmanual selections to `0`.
  - Ref stability: unchanged state returns exact `state` (`nextState === state`) -> zero SolidJS re-renders.
  - `selectedSkillMaxIndex` survives all live polls; resets only on `identityKey` change or `resetBuildState()`.

### B) Decoupled Draft-History Archive Counters (`packages/core/src/draft/history.ts`)
- **Per-mode cap:** `MAX_HISTORY_ENTRIES_PER_MODE = 100` (SR & ARAM capped separately; legacy `MAX_DRAFT_HISTORY_ENTRIES = 200` still exported).
- **Archive folding (`pruneModeEntriesWithArchive`):** decided match (`result ∈ {"win", "loss"}`) evicted past rank `100` in its mode folds once into `ArchivedHistoryStats` (`overall`, `aboveOrEqual50` for `draftScore >= 50`, `below50` for `draftScore < 50`) via `foldEntryIntoArchivedStats`. Undecided `pending`/`null` entries drop without skewing counts.
- **Exact lifetime WRs (`computeDraftHistoryStats(entries, archived)` & `computeSimpleWinLossStats(entries, archived?.overall)`):**
  $$
  W_g = W_{g,\text{archived}} + \sum_{e \in \text{decided}_g} \mathbf{1}[e.\text{result} = \text{"win"}], \qquad
  L_g = L_{g,\text{archived}} + \sum_{e \in \text{decided}_g} \mathbf{1}[e.\text{result} = \text{"loss"}], \qquad
  \text{WR}_g = \begin{cases} 100 \cdot \dfrac{W_g}{W_g + L_g} & \text{if } W_g + L_g > 0 \\ 0 & \text{else} \end{cases}
  $$
  *(Keeps `Overall`, `Favored ≥50%`, `Underdog <50%` exact across `300+` matches while storing max `100`/mode.)*
- **Local champion (`extractGameflowLocalChampionKey` / `extractLocalChampionKeyFromPlayers`):** matches `puuid` (primary) or `summonerId > 0` against `gameflow.gameData.{teamOne,teamTwo}` or post-game `participants`.
- **Dedup, Smite correction, post-game reconstruction & outcomes (`packages/core/src/draft/history.ts`):**
  - **Dedup (`addDraftHistoryEntry`):** exact `gameId` first. For `source === "auto"` (5v5), checks team sig (`getDraftTeamSignature`: sorted ally keys `|` sorted enemy keys) within `AUTO_DEDUP_WINDOW_MS = 15 * 60 * 1000`. Backfills missing `gameId` on later auto-save; if `incoming.roleSource === "in_progress_smite"`, also updates teams, `draftScore`, `breakdown`, `roleSource`.
  - **Smite correction (`resolveTeamRolesWithSmite`, `SMITE_SPELL_ID = 11`):** (1) keep `roleOverridden`, (2) pin Smite (`spell1Id === 11 || spell2Id === 11`) to `Role.Jungle` if free, (3) keep other known roles/`selectedPosition` but drop stale `Role.Jungle` if teammate has Smite (`teamHasSmiteOverride`), (4) solve remaining via `solveUniqueTeamRoles` (`getTeamComps`; `selectRoleChampionData` threshold `currGames >= 200`, fallback free role w/ highest games).
  - **Post-game reconstruction (`extractPostGamePlayers`, `resolveTeamRolesFromPostGame`, `resolvePostGameEntryRolesAndRecalculate`):** merges `eog.teams[].players[]` + `/lol-match-history/v1/games/{gameId}` `participants` on `${teamId}:${championId}` (wildcard `:${championId}`). `partitionPostGamePlayers` uses `matchesIdentity` (`puuid` primary, `summonerId > 0` fallback), else overlap diff (`ally - enemy`). 4-step priority (skipped if `roleSource === "manual"`): (1) unique (`count === 1`) Riot position (`detectedTeamPosition` -> `teamPosition` -> `individualPosition`, via `mapRiotPositionToRole`), (2) Smite (`11`) -> `Jungle`, (3) unique `timeline.lane` + `timeline.role` (`DUO_SUPPORT`/`DUO_CARRY`), (4) `solveUniqueTeamRoles`. Then calls `recalculateHistoryEntryScore` via `analyzeDraft`.
  - **Win/Loss:** `extractEogMatchOutcome` checks `localPlayer.stats.{WIN,LOSE} === 1`, else own team (`isPlayerTeam`, `teamId`, or `matchesIdentity`) via `isWinningTeam`, `team.stats.{WIN,LOSE}`, or `matchedPlayer.stats.{WIN,LOSE}`. `extractMatchHistoryOutcomes` reads last `limit = 10` games via `participantIdentities` + `participants[].stats.win` (fallback `participants[0]` if len `1`).
  - **Manual helpers:** `toggleDraftHistoryResult` cycles `pending | null -> win -> loss -> null`. `updateHistorySlotRoleWithSwap` atomically swaps roles on collision.
  - **Dead export (removed `2026-12-29`):** `shouldClearBansOnPhaseTransition` (formerly `history.ts:203`, test-only) removed along w/ dead test assertions; `LolClientContext.tsx` keeps bans on Champ Select exit by omitting clear and clears only on `isNewChampSelect` (new entry or new `session.gameId`) or `resetAll()`.

## 4.14 Unified Scaling Curve (`scalingCurve.ts`) & 50%-Breakpoint Interpolation (`v1.6.0`+)

Utility `apps/frontend/src/utils/scalingCurve.ts` (**4** direct consumers: `ScalingChart.tsx`, `PowerCurveCard.tsx`, `MatchBriefCard.tsx`, `draftCardCanvas.ts`; `DraftHistoryView.tsx` indirect via `copyDraftCardPng`/`saveDraftCardPng` in `draftCardCanvas.ts` — replaces raw `"0-20"` labels w/ readable buckets). *`yBounds()`:* `ScalingChart.tsx:177` uses `maxDeviation = Math.max(props.compact ? 4 : 5, ...vals.map(v => Math.abs(v - 50)))` (`step = Math.ceil((maxDeviation + 1.5) / 2) * 2`, clamped `[25, 75]`); `draftCardCanvas.ts` uses `Math.max(4, ...)` and `halfRange = Math.max(6, Math.min(25, ...))`.
- **Bucket midpoints (`SCALING_BUCKET_META`):**
  $$
  t = [17.5,\; 22.5,\; 27.5,\; 32.5,\; 37.5]\text{ min}
  $$
  Short labels: **`<20m`**, **`20–25m`**, **`25–30m`**, **`30–35m`**, **`35m+`** (tooltip titles: `Early (<20 min)`, `20–25 min`, `25–30 min`, `30–35 min`, `Late (35+ min)`).
- **Linear 50%-crossing interpolation (`analyzeScalingCurve`):** adjacent points w/ sign change ($\text{EPS} = 10^{-6}$; exact `50%` plateaus resolve once via midpoint `(zeroStartIdx + (i - 1)) / 2`):
  $$
  \tau = \frac{50 - y_0}{y_1 - y_0}, \qquad
  \text{indexPos} = i_0 + \tau (i_1 - i_0), \qquad
  m = t_{i_0} + \tau (t_{i_1} - t_{i_0})
  $$
  Label `~${Math.round(m)}m`, direction `"up"` / `"down"`.
- **Badges & colors (`getScalingBadgeClasses`):**
  - `0` crossings: `Even all game` (`neutral`), `Ahead all game` (`positive`, blue), `Behind all game` (`danger`, red, `peakLabel: Best <Bucket>`).
  - `1` crossing: `Outscaled ~XXm` (`down`, `danger`) or `Outscales ~XXm` (`up`, `positive`).
  - `2` crossings: `Strong ~A–Bm · Outscaled ~Bm` (`up → down`, `mixed`, amber) or `Dip ~A–Bm · Outscales ~Bm` (`down → up`, `positive`).
  - $\ge 3$ crossings: `Swings · Outscales/Outscaled ~XXm` (`mixed`).

## 4.15 Upgraded SR Ban Recommendations Engine (`bans.ts`)

Read-only w/ respect to frozen Stage-11 engine (`scoring.ts`, `calibration.ts`, `analysis.ts`, `analysis-view.ts`, `risk-level.ts` untouched); zero `banRate` re-weighting in `bans.ts`.
- **Probabilistic open roles (`computeOpenRoleProbabilities`):** from `getTeamComps` permutations `[(comp_k, p_k)]` + `explicitLockedRoles` (`pick.role !== undefined` on locked picks):
  - Empty comps / total weight `<= 0` → `0` for `explicitLockedRoles`, `1` otherwise.
  - Else `rawOpen[r] = Σ_{k : !comp_k.has(r)} p_k / Σ p_k`; explicit locked → `0`.
  - Noise `< MIN_OPEN_ROLE_PROB = 0.05` zeroed (fail-safe: when `maxTeamSize < 5` and all roles drop `< minOpenProb`, retain highest `rawOpen` role(s)).
- **Scale-safe 30D games fallback (`resolveEffectiveGames`, Invariant #17):** imports `LOW_SAMPLE_PATCH_GAMES_THRESHOLD = 1000` from `packages/core/src/builds/itemBuilds.ts`.
  - `patchTotal < 1000` and `total30d > 0` → use `games30d`.
  - `patchTotal >= 1000` → keep `patchGames[i]` when `> 0`; for `patchGames[i] === 0 && games30d[i] > 0`, scale as `(games30d[i] / total30d) * patchTotal`.
- **Open-role threat weighting & score (`getBanSuggestions`, optional 5th `options?: GetBanSuggestionsOptions`):**
  - `openProbability = clamp(options.openRoleProbabilities[r] ?? 1, 0, 1)`; skip `<= 0`.
  - `rolePickProbability = effectiveGames[i] / totalEffectiveGames`, `expectedWinrate = Σ rolePickProbability[i] * w_i`, `delta = w_i - expectedWinrate`, `probability = openProbability * rolePickProbability`, `threat = probability * delta`, `score = Σ max(0, threat)`.
- **Breakdown, pairs & dual drivers (zero extra `analyzeDraft` calls):**
  - `extractRoleThreatDetails`: slot-isolated secant projection (`secantScale = abs(totalLogit) > 1e-9 ? (draftScore - 50) / totalLogit : 25`), yielding `breakdown` (`base`, `matchups`, `synergy`, `blindPick` in pp, matching `getSlotScoreBreakdown`).
  - `matchups?: BanBreakdownPair[]` (`deltaPct = ratingToLogit(m.rating) * secantScale`, `isDirectLane: m.roleB === suggestion.role`, `isHovered` from `hoveredOpposingChampionKeys`) & `synergies?: BanBreakdownPair[]` (`deltaPct = ratingToLogit(d.rating / 2) * secantScale`, exact additive sum to `breakdown.matchups` / `breakdown.synergy`), both sorted desc by `|deltaPct|`.
  - `MIN_PRIMARY_DRIVER_IMPACT_PCT = 0.8` pp: `topCounters` collects all opposing matchups with `deltaPct >= 0.8`, direct-lane first then desc by `impactPct`; `topCounter = topCounters?.[0]`; `topSynergy` = strongest target-team synergy with `deltaPct >= 0.8`; `primaryDriver` picks higher `impactPct` (ties → `topCounter`). Weak `0.4–0.79` pp pairs stay in `matchups`/`synergies` only.
- **Context wiring (`DraftAnalysisContext.tsx`, `DraftSuggestionsContext.tsx`):** pick-mode `allySuggestions`/`opponentSuggestions` unchanged (`BUG-074`/`BUG-075`). Lazy `banSuggestions` runs only when `selection.type === "ban"`; standard `selection.team === "ally"` includes ally hovers at full weight (no `hoveredEnemyKeys`) while keeping ally hovers in `unavailable`, uses `closedRoles` (`openProb <= 0`) + per-role free enemy comps (`comps.find(([c]) => !c.has(r))`), and passes `dataset30Days`, `openRoleProbabilities`, and `hoveredOpposingChampionKeys: hoveredAllyKeys()`. Reverse case (`selection.team === "opponent"`) keeps `hoveredOpponentKeys()` strictly excluded.

---
