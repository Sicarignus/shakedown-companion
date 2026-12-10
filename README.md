# Shakedown

A lightweight, live **League of Legends draft assistant** for Windows.  
Connects automatically to your League client during Champ Select to recommend picks, break down 5v5 team matchups, and track your draft history.

## Download & Quick Start

1. Go to the **[Latest Release](https://github.com/Sicarignus/shakedown-companion/releases/latest)** and download **`Shakedown.exe`**.
2. Double-click `Shakedown.exe` — no installation required.
3. Open League of Legends and enter Champ Select. Shakedown connects automatically (`CONNECTED` in the top right).

> **Windows SmartScreen Note:** Because this is a private indie app without a paid Microsoft signing certificate, Windows may show a *"Windows protected your PC"* popup on first launch. Click **More info → Run anyway** to start it.

## What It Does

* **Live Pick Recommendations:** Ranks the best champions for your open slot based on current winrates, 5v5 matchups, and team synergies — calibrated to realistic SoloQ win probabilities.
* **5v5 Draft Analysis:** Breaks down every lane, highlights key threats and synergies, and shows a **Power Curve (Early → Late)** so you immediately see your team's win condition.
* **Fresh Patch Data:** Stats update automatically every 6 hours. Right after a new LoL patch drops, toggle **Blend Last 30 Days** on for smoother stats until enough games are played.
* **Draft History:** Automatically saves your drafts so you can review comps and track winrates over time.
* **Favorites:** Star your champion pool to quickly filter recommendations to picks you actually play.

## Good to Know

* **Safe to use:** Shakedown only reads local Champ Select data from the official League Client API (LCU) — no game-memory access, no automation, 100% Vanguard-safe.
* **Platform:** Windows 10 / 11 (standalone portable executable).