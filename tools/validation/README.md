# Shakedown Out-of-Sample Validation & Calibration Toolkit (`tools/validation/`)

Vollständig isoliertes Bun/TypeScript-Toolkit zur streng leak-freien Out-of-Sample-Validierung und Kalibrierung der Live-Draft-Bewertung (`packages/core` -> `analyzeDraft`).

## 1. Isolations- & Sicherheitsgarantien

- Alle Dateien, Dependencies, Snapshots, SQLite-Datenbanken und Reports bleiben strikt innerhalb von `tools/validation/`.
- Keine Änderungen an `packages/core/`, `apps/`, `.github/`, Root-`package.json`, `tsconfig.json` oder Lockfiles.
- `.gitignore` schließt `.env`, `data/`, `reports/`, `*.sqlite`, `*.sqlite-wal`, `*.sqlite-shm` aus.
- `RIOT_API_KEY` wird niemals geloggt, in SQLite gespeichert oder in Reports geschrieben.

## 2. Setup (`.env`)

```bash
cd tools/validation
cp .env.example .env
```

In `tools/validation/.env` den persönlichen oder Production Riot-API-Key eintragen:

```env
RIOT_API_KEY=RGAPI-xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx
```

## 3. Schritt-für-Schritt-Workflow

### Schritt 1: Dataset-Snapshot einfrieren (`snapshot`)

Lädt `current-patch.json` und `30-days.json` über `fetchDatasetWithFallback` aus `packages/core`, speichert den exakten Zeitstempel `snapshotTimestampMs = Date.now()` nach Abschluss des Downloads, extrahiert `patchMajorMinor` (z. B. `16.24`) und schreibt SHA-256-Prüfsummen in `data/<run-id>/snapshot/manifest.json`:

```bash
bun run snapshot -- --run patch-16-24
```

Für Offline-Tests mit lokalen JSON-Dateien:

```bash
bun run snapshot -- --run test-local --local-current ./path/to/current-patch.json --local-30d ./path/to/30-days.json
```

### Schritt 2: Mini-Dry-Run zum Testen von API-Key, Rate-Limiter & Ctrl+C-Resume (`collect`)

```bash
bun run collect -- --run patch-16-24 --target 30 --regions euw1,kr,na1 --max-per-seed 4
```

- Testet paralleles Per-Host-Rate-Limiting (`europe`, `asia`, `americas`), Header-Synchronisation (`X-App-Rate-Limit*` / `X-Method-Rate-Limit*`), League-V4-Seed-Sampling und Match-V5-Filter.
- Drücke während des Laufs `Ctrl+C` (`SIGINT`): laufende Requests werden sauber beendet, die SQLite-WAL-DB geflusht (`Exit-Code 0`) und beim erneuten Start exakt dort fortgesetzt.

### Schritt 3: Produktiv-Lauf (`--target 50000`)

```bash
bun run collect -- --run patch-16-24 --target 50000 --regions euw1,kr,na1 --max-per-seed 4 --max-per-hop-seed 2
```

Reines `depth=0`-Sampling ohne 1-Hop Active Seeding:

```bash
bun run collect -- --run patch-16-24 --target 50000 --no-one-hop
```

Garantien während der Sammlung:
- **Zero Data Leakage:** `info.gameStartTimestamp >= manifest.snapshotTimestampMs`
- **Patch-Lock:** `extractMajorMinor(info.gameVersion) === manifest.patchMajorMinor`
- **Keine Remakes:** `queueId === 420`, `gameDuration >= 300`, kein `gameEndedInEarlySurrender === true`
- **Exakte Rollen-Bijection:** 5 Blue + 5 Red mit eindeutiger Zuordnung zu `{TOP, JUNGLE, MIDDLE, BOTTOM, UTILITY}` über `teamPosition`
- **Anti-Grinder-Cap & begrenztes 1-Hop Active Seeding (`depth=1`):**
  - Maximal `--max-per-seed` (Default `4`) gültige Matches pro `depth=0`-Seed und maximal `--max-per-hop-seed` (Default `2`) gültige Matches pro `depth=1`-Seed (`--no-one-hop` deaktiviert 1-Hop komplett).
  - Akzeptierte Matches von `depth=0`-Seeds reihen die 9 anderen Lobby-Teilnehmer als `depth=1`-Seeds ein (`INSERT OR IGNORE`); `depth=1`-Seeds lösen niemals `depth=2` aus (keine Rekursion).
  - **Platin-Drift-Guard:** `depth=0`-Seeds aus `EMERALD IV` lösen grundsätzlich **keine** `depth=1`-Hops aus.

### Schritt 4: Wissenschaftliches Datenbank-Audit (`audit`)

Vor jeder Auswertung prüfen:

```bash
bun run audit -- --run patch-16-24
```

Prüft SHA-256-Integrität des Snapshots, 0 Leakage-Verstöße, Patch-Reinheit, B-Patch-/Hotfix-Versionen (`distinct game_version`), globale/regionale Blue-Side-Winrate (inkl. 95%-Wilson-KI), Seed-Wiederverwendungsrate, Seed Depth Breakdown (`depth=0` vs. `depth=1` inkl. Platin-Drift-Guard `EMERALD IV = 0`) und Häufigkeit von `< 1%`-Pickrate-Champions.

### Schritt 5: Out-of-Sample-Evaluation auf Train/Validation (Holdout bleibt versiegelt!)

```bash
bun run evaluate -- --run patch-16-24
```

- Deterministischer stratifizierter 60 / 20 / 20 Split nach `(region, blue_win)`.
- Standardmäßig bleiben die 20 % Holdout-Matches hinter dem `HoldoutGuard` versiegelt.
- Vergleicht alle Baselines (`coinflip`, `side_only`, `raw_base_only` unkalibriert & kalibriert), Produktions-Presets (`balanced`, `balanced+30d`, `meta`, `pocket`), 4-Parameter-Post-Hoc-Kalibrierung sowie alle systematischen Ablationen (ohne/mit Blue-Side-Offset) mit gepaartem Bootstrap (`B=2000`), Kalibrierungs-Buckets, Blue/Red-Kontrolle, `< 1%`-PR-Diagnose, Meta-Bonus-Quintilen und Zeit-Quartilen.
- Schreibt Reports nach `tools/validation/reports/<run-id>/` (`report.md`, `metrics.json`, `calibration_buckets.csv`, `predictions_val.csv`).

### Schritt 6: Train-Kalibrierung (`calibrate`)

```bash
bun run calibrate -- --run patch-16-24 --method hybrid --objective logloss
```

Optimiert ausschließlich auf **Train** (Auswahl von `blend30DaysBase` auf Validation, Holdout bleibt versiegelt):
- `shakedown_posthoc_calibrated`: 4-Parameter-logistische Rekalibrierung auf den exakten Produktions-Logits `(base, matchups, synergy)`.
- `shadow_pure_prediction_opt`: Bounded Powell + Nelder-Mead Optimierung ohne Empfehlungs-Heuristiken (`usePickrateDamping=false`, `lowPickratePenalty=0`, `metaPresenceBonus=0`).
- `shadow_full_opt`: Gemeinsame Optimierung inkl. Empfehlungs-Parameter zur Quantifizierung des Vorhersage-vs-Empfehlungs-Tradeoffs.

### Schritt 7: Einmalige finale Holdout-Entsiegelung (`--unlock-holdout`)

Erst wenn alle Hypothesen, Hyperparameter und Modellentscheidungen endgültig feststehen:

```bash
bun run calibrate -- --run patch-16-24 --unlock-holdout
```

(Oder ohne erneute Optimierung ausschließlich für die bestehende Produktions-/Post-Hoc-Suite: `bun run evaluate -- --run patch-16-24 --unlock-holdout`.)

## 4. Tests & Typecheck

```bash
cd tools/validation
bun x tsc --noEmit
bun test
```
