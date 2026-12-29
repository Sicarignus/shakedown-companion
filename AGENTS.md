# Shakedown Development Guide

This guide is for agentic coding assistants working in this repository. Shakedown is a League of Legends draft and build companion built as a Tauri desktop app and web app.

## Mandatory Blueprint Documentation Workflow

### Fast Path (Token Saver)
- For trivial tasks (typos, minor Tailwind/CSS tweaks, formatting, or simple renames with zero logic, data-model, or architecture impact), skip BOTH reading and updating `docs/blueprint/`.

### 1. Before Starting Any Non-Trivial Task (Read)
- ALWAYS read `docs/blueprint/00_CORE_INDEX.md` first to check the 21 Sacred Invariants, architecture overview, and module routing.
- Then open ONLY the specific module file(s) in `docs/blueprint/` relevant to the current task.

### 2. Before Finishing Any Non-Trivial Task (Auto-Update Rule)
Treat blueprint updates as part of **Definition of Done**. You MUST update the affected module file(s) in `docs/blueprint/` whenever your changes include any of the following:
- New or modified features, UI flows, schemas, or Tauri/LCU commands (`04_FEATURES.md`, `07_UI_TEST_ROADMAP_SCHEMAS.md`)
- Changes to math, statistical analysis, algorithms, or data models in `packages/core` (`03a_MATHEMATIK_SR_DRAFT.md`, `03b_MATHEMATIK_BUILDS_MODES.md`)
- Non-trivial bug fixes — log symptom, root cause, fix, and regression guard as the next `BUG-xxx` (`06_BUG_GRAVEYARD.md`)
- Architecture, build/tooling, dependency, or design decisions — log as the next `ADR-xxx` including rejected alternatives (`02_ARCHITEKTUR_BUILD.md`, `05_ADRS_DESIGN.md`)
- Changes to Sacred Invariants, metadata/changelog, known limitations, or roadmap items (`01_META_OVERVIEW_INVARIANTEN.md`, `07_UI_TEST_ROADMAP_SCHEMAS.md`)

### 3. Update & Re-Index Protocol
- **Token-Efficient Style:** Write all blueprint entries in terse, factual **English** (telegraphic bullet points, no filler prose, exact formulas/constants/file paths). Keep Markdown tables compact with single-space cell padding (`| A | B |`, no alignment padding).
- Never shorten, summarize, or delete existing blueprint details when editing a module.
- If any of the Sacred Invariants change, update BOTH `docs/blueprint/01_META_OVERVIEW_INVARIANTEN.md` AND the verbatim copy in `docs/blueprint/00_CORE_INDEX.md`.
- After ANY edit to files inside `docs/blueprint/`, ALWAYS rebuild the index:
  - Run `python scripts/rebuild_blueprint_index.py` (or `py scripts/rebuild_blueprint_index.py`).
  - **Windows environment note:** If `python` in `PATH` hits the blocked WindowsApps Store alias, invoke `$env:LOCALAPPDATA\Programs\Python\Python313\python.exe scripts/rebuild_blueprint_index.py`.
- In your final summary to the user, explicitly state which `docs/blueprint/` files were updated and confirm the index was rebuilt (or state why the Fast Path / no blueprint update applied).


## Build, Lint, and Test Commands

### Root Commands
- `bun typecheck` - Run TypeScript type checking across all packages (uses turbo)
- `bun dev` - Start frontend development server
- `bun tauri` - Run Tauri commands for desktop app

### Frontend Specific (apps/frontend)
- `bun dev` - Start Vite dev server (port 3000)
- `bun build` - Build frontend (runs tsc then vite build)
- `bun serve` - Preview production build
- `bun test` - Run Vitest tests
- `bun test -- <test-file>` - Run a specific test file
- `bun test --run` - Run tests once (non-watch mode)
- `bun lint` - Run ESLint on src directory
- `bun typecheck` - TypeScript type checking (tsc --noEmit)

### Core Package Specific (packages/core)
- `bun typecheck` - TypeScript type checking (tsc --noEmit)

### Running Commands in Specific Packages
- `bun run --filter @shakedown/frontend <command>` - Run command in frontend
- `bun run --filter @shakedown/core <command>` - Run command in core

## Code Style Guidelines

### Tech Stack
- SolidJS for reactive UI (TSX)
- TypeScript with strict mode
- Tauri v2 for desktop app
- Vite for bundling
- Vitest for testing
- Tailwind CSS for styling
- Kobalte for component primitives

### File Organization
- `/packages/core` - Core business logic, data models, statistical analysis
- `/apps/frontend` - SolidJS web/desktop app
- Components: `/src/components/` split by feature and common utilities
- Contexts: `/src/contexts/` for SolidJS global state
- Hooks: `/src/hooks/` for custom hooks
- Utils: `/src/utils/` for pure functions

### TypeScript Patterns
- Use `type` over `interface`
- No explicit types for return values (let ts infer)
- Use optional chaining `?.` and nullish coalescing `??` for safety
- Use `!` non-null assertion sparingly (allowed by eslint rule)

### SolidJS Component Patterns
- Use PascalCase for component names
- Define Props interface at top of component
- Access reactive values with `value()` functions from signals/stores
- Use `batch()` for multiple state updates to avoid multiple renders
- Prefer `createStore` for objects with multiple reactive properties
- Use `createSignal` for single primitive values
- Forgetting `;` after directive imports is intentional (e.g., `tooltip;`)

### Naming Conventions
- Components: PascalCase (e.g., `Dialog`, `PickOptions`)
- Functions/Variables: camelCase (e.g., `pickChampion`, `formatPercentage`)
- Types/Interfaces: PascalCase (e.g., `Props`, `TeamPick`, `Dataset`)
- Constants: UPPER_SNAKE_CASE (when truly constant)
- Context hooks: `use*` pattern (e.g., `useDraft`, `useDataset`)

### Error Handling
- Use null/undefined returns for expected failures
- Type narrowing with optional chaining and null checks
- Return early with guards instead of deep nesting
- Don't throw for expected error states
- Use `??` to provide fallback values

### Styling
- Use Tailwind CSS classes
- Utility function `cn()` from `utils/style.ts` for class merging (uses clsx and tailwind-merge)
- 4-space indentation (Prettier config)
- Use `classList` prop for conditional classes in SolidJS components
- Inline style objects for dynamic CSS values

### State Management
- Use Context API for global state with custom `use*` hooks
- Context providers wrap relevant component trees
- Throw error in use hook when context is missing: `if (!useCtx) throw new Error("No Context found")`

### Code Style Configuration
- ESLint rules: TypeScript recommended, SolidJS recommended
- Disabled rules: `@typescript-eslint/ban-ts-comment`, `@typescript-eslint/no-non-null-assertion`
- Strict TypeScript mode enabled
- ESNext target with Node module resolution

### Important Notes
- This is a Tauri v2 desktop app with League of Legends client integration
- LCU API functions invoke Tauri commands
- Desktop-specific code checks `isDesktop` from `useMedia` hook
- Workspace package references use `workspace:*` protocol
- All packages use bun@1.3.6