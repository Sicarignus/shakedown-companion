# Shakedown

**A fast, quiet, scientifically calibrated League of Legends companion for your second monitor.**

Shakedown connects automatically to your local League Client—no account, no Riot API key, no bloat. It tells you what to pick in Champ Select, why a draft wins or loses, and what to build and level up once you load into the Rift.

<img width="1198" height="1196" alt="image" src="https://github.com/user-attachments/assets/1c98cb17-c909-4c44-93e1-53ab3223db39" />

---

## Why Shakedown?

* **Scientifically Calibrated Predictions (< 0.3% Average Calibration Error):** Validated out-of-sample against **51,000+ Emerald+ ranked matches**. When Shakedown predicts a 62% win chance for a draft, teams in that bracket actually win ~62% of the time (within ~1% even at extreme draft gaps). No arbitrary "S+ tier" guesses—just real win probability.
* **Zero Setup, Zero API Keys:** Uses only your local League Client (LCU) and Riot's local Live Client Data endpoint (`127.0.0.1:2999`). Install, launch League, play.
* **Built for 20-Second Champ Select Decisions:** Designed for dark rooms, second monitors, and vertical screens—instant signal without visual clutter.
* **Always Fresh & Self-Updating:** Patch stats refresh automatically every 6 hours, and the desktop app updates itself in 1 click via signed GitHub Releases.

---

## What It Does

### 1. Live Champ Select Recommendations (`Draft`)
See your best picks in seconds. Every champion is scored against the live lobby using calibrated base strength, 5v5 matchups, and team synergies—with built-in blind-pick safety when your lane opponent hasn't picked yet.
* Expand any champion row to see *why* it's strong (top matchup edges & ally synergies).
* Pin favorites to the top, filter by role or pickrate, and sort by **Draft Score**, **Base WR**, or **Pickrate**.

<img width="1198" height="875" alt="image" src="https://github.com/user-attachments/assets/da963e4e-8551-41d4-b73e-da8c3ca1f527" />

### 2. Full 5v5 Draft Breakdown (`Analysis`)
Understand the game before minions spawn.
* **Draft Verdict & Lane Board:** Exact win probability, Base / Matchup / Synergy split, and a lane-by-lane 1v1 impact breakdown.
* **Calibrated Power Curve:** Empirically calibrated Early → Mid → Late win-chance curve (`0–20m` to `35+m`) so you know whether to force early fights or play to scale.
* **Draft History:** Automatically tracks your drafts and reconciles post-game Win/Loss results.

### 3. Real Builds, Runes & Lv 1–11 Skill Paths (`Builds`)
No mashed-together "highest winrate slot-by-slot" nonsense—only **real 3-item builds** actually played in Emerald+, ordered by purchase sequence.
* **Smart Build Paths:** Clearly separated **Popular**, **Highest WR**, and distinct alternate core archetypes, plus Starters, Boots, and Support upgrades.
* **Lv 1–11 Skill Order & Anomaly Highlights:** Shows your full early leveling path through Rank 2 Ult and automatically flags split-max anomalies (like `3× Q → W MAX`) plus high-winrate **Alternative Max Orders**.
* **In-Game Auto-Pilot:** Switches straight to `Builds` when the match starts, collapses runes out of the way, checks off items as you buy them, and surfaces a compact **Match Brief** (enemy damage split & tactical alerts like *Anti-Heal* or *Heavy AP*).

<img width="1422" height="1017" alt="image" src="https://github.com/user-attachments/assets/e8b979bd-7750-457e-a203-9696f078529b" />

### 4. Automatic Early-Patch Safety (`30D`)
Fresh patches have noisy low-sample data. Whenever a champion or flex role has fewer than **1,000 games** on the current patch, Shakedown automatically stabilizes winrates and builds using 30-day data and marks them with a subtle `30D` badge—no manual toggles needed.

---

## Automatic Match Flow

1. **Champ Select:** Syncs picks & bans live → automatically switches to `Builds` once you lock in so you can set runes and spells.
2. **Loading Screen:** Opens `Analysis` and locks in official Riot lane assignments for flex picks.
3. **In-Game:** Switches cleanly to `Builds` (even if you open Shakedown mid-game) and tracks your purchased items live.

---

## Download & Installation (Windows)

1. Go to [**Releases**](https://github.com/Sicarignus/shakedown-companion/releases/latest) and download **`Shakedown_x.x.x_x64-setup.exe`**.
2. Run the installer (installs cleanly per-user—no admin privileges required).
   > *Note: On first install, Windows SmartScreen may show an unrecognized publisher warning because Shakedown is an independent open-source app. Click **More info → Run anyway** once—all future in-app updates are cryptographically signed and install automatically.*
3. Launch League of Legends—Shakedown connects automatically.

---

## Privacy & Credits

* **100% Local Client Integration:** Reads only your local League Client and `127.0.0.1:2999`. Zero external API keys, zero account logins, zero telemetry.
* **Data Sources:** Emerald+ ranked stats from Lolalytics, enriched with Riot Data Dragon & CommunityDragon metadata. Built on top of the open-source DraftGap foundation.
