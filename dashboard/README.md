# SmartRail Twin dashboard

Monitoring dashboard for `../track-health`: a live 3D twin of the track, section health, alerts with cause and repair, analytics, map, maintenance planner, what-if and replay.

React + Vite + TypeScript, three / @react-three/fiber / drei, recharts, framer-motion, react-leaflet, Tailwind CSS.

## Run

```powershell
# 1. backend (optional: the dashboard runs in DEMO mode without it)
cd ..\track-health
.venv\Scripts\Activate.ps1
uvicorn api:app --port 8000
python simulate_passes.py --export      # optional: numbers for the Analytics "What makes this different" panel

# 2. dashboard
cd ..\dashboard
npm install
npm run dev          # http://localhost:5173
```

| Command | |
|---|---|
| `npm run dev` | dev server on http://localhost:5173 |
| `npm run build` | type-check (`tsc --noEmit`) and build to `dist/` |
| `npm run preview` | serve the built `dist/` |
| `npm test` | Vitest: display rule, thresholds vs `config.py`, catalog copy, demo mode with no backend |

The backend URL is `VITE_API` in `.env` (default `http://localhost:8000`). The WebSocket is `VITE_API` with `ws://` + `/ws/live`.

## Live and demo mode

- **Live**: WebSocket `/ws/live`, plus `/defects` and `/sections` every 3 s and `/repair_catalog` once. Reconnects with backoff 1, 2, 4, 8, 15, 30 s.
- **Demo**: starts automatically when the backend is offline, so a presentation always works. A simulated cart runs at 10 Hz over S01–S08: a crack in S05 that grows every lap, S03 slowly heating up, random bumps and a rare sensor glitch. Demo cause/repair text comes from `src/data/demoKb.ts` and `src/data/repair_catalog.json`.
- The header toggle forces Live or Demo. The badge shows LIVE, DEMO or REPLAY. Data from different sources is never mixed: switching clears the buffers.
- 600 points are kept per section. Store updates are throttled to 4 Hz; the 3D cart reads its position every frame.

## Pages

| Page | |
|---|---|
| Overview | 3D twin (click a section, hover for values, layer toggles, Tour, Reset view), section cards sorted by risk, alerts feed (filters, EN / हिंदी) |
| Section panel | drawer with Temperature, Vibration, Stress, Health & Prediction, Location and Cause / Repair tabs, feedback (real / false alarm), work order, export |
| Analytics | section × time heatmap, status distribution, alerts per hour, "What makes this different" (from `GET /novelty`, or computed from memory) |
| Map | sections and defects on OpenStreetMap (needs internet for tiles), tomorrow's forecast risk |
| Planner | priority queue, work orders (Critical: automatic, Suspicious: "Create order"), totals, predictive vs reactive cost, print / save as PDF |
| What-if | sliders for temperature, load, speed → status, health, buckling risk (`POST /whatif`, or `rules.ts` offline) |
| Replay | plays `GET /history` (or the demo buffer) back through the whole dashboard at 1×, 5×, 20× |

CSV / JSON export buttons are on every data view.

## Display rule

The backend applies it (`track-health/display.py`) and the dashboard applies it again (`src/data/display.ts`, `src/components/CauseRepair.tsx`):

- Healthy → "No action needed".
- Suspicious → only the likely cause (amber) and a monitoring note. Never a solution, tools or cost.
- Critical → cause, solution, alert banner, tools, techniques, steps, crew, time, cost range, speed restriction, safety checklist, sources.

All costs, crews and times are **DEMO ESTIMATES** from `repair_catalog.json`. Verify them with real railway rates.

## Stable section status

The cart sends many readings per section on each pass, and most are away from any defect. So a section does not show its latest reading. It shows its **held** reading: the worst good reading of its last 3 passes, combined with its open defects (`heldRecord` in `src/data/selectors.ts`). The status goes up at once. It only comes down after 3 passes with nothing at that level, so it never flickers while the cart is still inside the section. The Cause / Repair text is pinned to the section's status and fault (`sectionExplanation`), not to the newest alert, so it stays put too. `src/__tests__/stability.test.ts` checks this against the demo feed.

## Theme

Slate / cool-blue theme: white cards on a cool light-grey page, a slate-navy top bar and one cool blue accent (`#2563eb`). The colours are set in one place: the `@theme` block in `src/index.css` remaps the Tailwind scales the components use:
- `slate`: neutral cool greys. In the content area `slate-900` is card white and `slate-100` is the slate text.
- `sky`: the accent blue.
- `green` / `amber` / `red`: status.

The `.topbar` class flips the same scale to light-on-dark for the header and navigation. The status colours used by charts and the 3D twin are `STATUS` in `src/config.ts`: Healthy `#16a34a`, Suspicious `#d97706`, Critical `#dc2626`, Sensor fault `#94a3b8`.

## Accessibility

Every status has an icon and a text label as well as a colour (green Healthy, amber Suspicious, red Critical, grey Sensor fault for a bad reading). Focus rings are visible, and pages work by keyboard. `prefers-reduced-motion` stops pulses, the camera tour and number animations. The 3D scene is lazy-loaded.

## Files

```
src/rules.ts              TypeScript copy of config.py + rules.py thresholds (tested against config.py)
src/data/store.ts         data store, 4 Hz flush, alerts, explanation merge
src/data/useLive.ts       WebSocket + backoff + demo fallback + polling
src/data/mock.ts          demo feed
src/data/replay.ts        replay controller
src/data/repair_catalog.json  copy of track-health/rag/repair_catalog.json (a test checks it is identical)
src/twin/                 3D twin
src/pages/                pages
src/__tests__/            Vitest tests
```

If you change `track-health/rag/repair_catalog.json`, copy it to `src/data/repair_catalog.json`. If you change a threshold in `config.py`, change `src/rules.ts` too. `npm test` fails until both match.
