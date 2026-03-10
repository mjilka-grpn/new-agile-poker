# CLAUDE.md — Agile Planning Poker

This file provides AI assistants with context about the codebase structure, conventions, and development workflows for this project.

---

## Project Overview

**Agile Planning Poker** is a real-time, browser-based planning poker app for remote agile teams to perform story point estimation. It is a React single-page application (SPA) with optional Supabase-powered real-time multi-device sync.

**Key Features:**
- Create/join estimation sessions with shareable room codes
- Multiple card scales: Fibonacci, T-Shirt sizing, or custom values
- Real-time participant voting with live presence tracking
- Facilitator-controlled vote reveal and round reset
- Statistical analysis: average, median, standard deviation, consensus detection
- Built-in countdown timer for time-boxed estimation
- Dark mode with smooth animations
- Fully functional in offline/local-only mode without any backend

---

## Tech Stack

| Layer | Technology |
|---|---|
| UI Framework | React 18 (JSX, hooks) |
| Build Tool | Vite 6 |
| Styling | Tailwind CSS 3 (utility-first, `class`-based dark mode) |
| Icons | lucide-react |
| Backend (optional) | Supabase (PostgreSQL + Realtime) |
| Deployment | GitHub Pages via GitHub Actions |
| Package Manager | npm |

---

## Repository Structure

```
new-agile-poker/
├── .github/
│   └── workflows/
│       └── deploy.yml          # CI/CD → GitHub Pages
├── src/
│   ├── main.jsx                # React app entry point (strict mode, createRoot)
│   ├── App.jsx                 # Entire application (~1500 lines, see below)
│   ├── cloudSync.js            # Supabase integration layer (~183 lines)
│   └── index.css               # Global styles (Tailwind directives + 3D card flip CSS)
├── index.html                  # HTML shell with #root div
├── package.json
├── vite.config.js              # Base URL from VITE_BASE_URL env var
├── tailwind.config.js          # Custom animations, dark mode config
└── postcss.config.js
```

---

## Architecture

### Dual-Mode Operation

The app operates in two modes depending on whether Supabase credentials are configured:

1. **Local-only mode** (no Supabase env vars): State is stored in `localStorage`. Only works within the same browser/tab; sharing is limited.
2. **Cloud-sync mode** (Supabase configured): State syncs to a shared Supabase `rooms` table. Real-time subscriptions push updates to all participants instantly.

The switch is transparent to users — the UI shows a sync indicator but behaves identically in both modes.

### State Synchronization Flow

```
User action → update local state → write to localStorage
                                 → debounced cloud write (150ms) to Supabase
                                 ← Supabase Realtime subscription fires for others
                                 ← Polling fallback every 1500ms (local mode)
```

### Storage Abstraction (`store` object in App.jsx)

All storage reads/writes go through a `store` object that checks `window.storage?.get/set` first (for custom backends), then falls back to `localStorage`. Key pattern:

```
pp:session           — session metadata object
pp:votes:{round}     — votes map for a given round number
pp:reveal:{round}    — boolean: whether votes are revealed
pp:heartbeat:{user}  — timestamp: last heartbeat for a participant
```

---

## Source File Details

### `src/App.jsx` — Core Application

The entire app lives in this single file. Internal layout:

1. **Storage abstraction** (`store` object)
2. **Constants** — intervals, storage key patterns, card scales, T-shirt size mappings
3. **Helper components** — `Confetti`, `SelectCard`, `RevealCard`, `StatusDot`
4. **Utility functions** — `computeStats()`, `isOutlier()`
5. **Main component: `PlanningPoker`**

The `PlanningPoker` component renders one of three views based on state:
- **Login screen** — Name entry, create or join session
- **Setup screen** — Session configuration (name, topic, scale)
- **Active session** — Main voting interface

**Key constants:**
```js
POLL_INTERVAL      = 1500   // ms between state polls
HEARTBEAT_INTERVAL = 3000   // ms between heartbeat broadcasts
OFFLINE_THRESHOLD  = 10000  // ms before marking participant offline
```

**Participant presence states:**
- Online: last heartbeat < 10s ago
- Away: last heartbeat 10–30s ago
- Offline: last heartbeat > 30s ago

**Facilitator pattern:** The user who creates the session becomes the facilitator and is the only one who can reveal or clear votes.

**Vote statistics (`computeStats`):** Returns average, median, min, max, variance, standard deviation, and a consensus level (`"consensus"` / `"close"` / `"divergent"`) based on z-score outlier detection.

**Keyboard shortcuts:** Keys `1`–`9` map to quick vote selection.

### `src/cloudSync.js` — Supabase Integration

Exports:
- `isEnabled()` — Returns true when `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` are set
- `generateRoomId()` — 6-char human-readable code (no 0/O/I/1 to avoid confusion)
- `cloudPull(roomId)` — Fetch full room state
- `cloudSet(roomId, key, value)` — Write a single key with 150ms debounce; uses merge-before-write to prevent concurrent overwrites
- `cloudSubscribe(roomId, onUpdate)` — Subscribe to Realtime changes
- `cloudDelete(roomId)` — Delete room record

Internally uses:
- `_cache` — In-memory mirror of server state
- `_pendingChanges` — Tracks writes in-flight to merge safely
- `_pushTimers` — Per-key debounce timers

---

## Environment Variables

| Variable | Required | Description |
|---|---|---|
| `VITE_SUPABASE_URL` | No | Supabase project URL (enables cloud sync) |
| `VITE_SUPABASE_ANON_KEY` | No | Supabase anonymous key |
| `VITE_BASE_URL` | No | App base path (default: `/`; GitHub Pages: `/new-agile-poker/`) |

Without Supabase vars, the app works fully in local-only mode.

---

## Supabase Setup (for cloud sync)

Create a table in your Supabase project:

```sql
CREATE TABLE rooms (
  room_id TEXT PRIMARY KEY,
  state   JSONB NOT NULL DEFAULT '{}'
);
```

Then enable **Realtime** for the `rooms` table in the Supabase Dashboard.

---

## Development Workflow

### Local Development

```bash
npm install
npm run dev        # Vite dev server at http://localhost:5173
```

### Production Build

```bash
npm run build      # Output to dist/
npm run preview    # Preview the production build locally
```

### CI/CD

Pushes to `main` (or the `claude/planning-poker-app-OmNmU` branch) trigger the GitHub Actions workflow in `.github/workflows/deploy.yml`, which:
1. Installs dependencies (`npm ci`)
2. Builds with production env vars from GitHub Secrets
3. Deploys `dist/` to GitHub Pages

Secrets needed in the repository: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`.

---

## Code Conventions

### File Organization
- All React code is in `src/App.jsx`. Keep new components or utilities in the same file unless they are genuinely reusable across unrelated contexts.
- Section dividers use `// ─────────────────────────` style comments.

### Naming
- React components: PascalCase (`SelectCard`, `RevealCard`)
- State variables: camelCase (`darkMode`, `showTimer`, `setupScale`)
- Storage keys: `pp:{group}:{subkey}` prefix
- Tailwind: use `dark:` prefix for all dark-mode variants; dark mode is toggled via the `dark` class on `<html>`

### Styling
- Use Tailwind utility classes exclusively — no inline `style` attributes except where Tailwind cannot express the property (e.g., 3D perspective for card flip in `index.css`)
- Consistent spacing: `px-4 py-3`, `gap-3`, `rounded-xl`
- Transitions: prefer `transition-colors` or `transition-all` with `duration-200`

### State Management
- Use `useState` and `useRef` from React — no external state library
- Side effects (polling, heartbeat) use `useEffect` with cleanup
- Refs (`pollRef`, `heartbeatRef`, etc.) hold interval IDs to ensure cleanup

### Error Handling
- Wrap cloud/storage calls in `try/catch`; log with `console.warn`, not `console.error`
- Surface user-facing errors via the `error` state variable
- Use toast messages (`toast` state) for transient non-critical feedback
- Cloud sync failures are non-blocking — the app degrades gracefully

### Animations
Custom Tailwind animations (defined in `tailwind.config.js`):
- `animate-card-flip` — 0.5s vote reveal
- `animate-slide-up` — 0.2s entrance
- `animate-pulse-ring` — 1s infinite loading indicator
- `animate-bounce-in` — 0.3s component appearance

---

## Testing

There is currently **no test framework** configured. If adding tests, the recommended approach for this Vite/React stack is:

```bash
npm install -D vitest @testing-library/react @testing-library/jest-dom
```

Then add to `vite.config.js`:
```js
test: { environment: 'jsdom', globals: true }
```

Pure utility functions like `computeStats` and `isOutlier` in `App.jsx` are good candidates for unit tests.

---

## Common Tasks

### Add a new card scale
1. Add an entry to the `SCALES` array in `App.jsx`
2. If the scale uses non-numeric values, add a mapping to `TSHIRT_MAP` (or a new map) and update `computeStats` to translate values before calculating statistics

### Add a new session setting
1. Add `setup*` state variables for the form field
2. Render the input in the setup screen JSX
3. Include the value in the `session` object passed to `handleCreateSession`
4. Store/retrieve it in `loadState` / cloud sync

### Extend cloud sync
Modify `src/cloudSync.js`. The `cloudSet` / `cloudPull` interface is key-value based; new keys simply need to follow the `pp:{group}:{subkey}` naming convention used in `KEYS`.

### Change deployment target
Update `VITE_BASE_URL` in `.github/workflows/deploy.yml` and in `vite.config.js` defaults.
