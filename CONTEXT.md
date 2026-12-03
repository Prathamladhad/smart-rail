# SmartRail Twin: project context

A cart runs over a model track (1.2 m, sections S01–S08) and sends sensor packets (vibration, temperature, load, lateral, position, speed). The backend checks every packet against threshold rules, and the dashboard shows the result live.

| Folder | What |
|---|---|
| `track-health/` | Python backend: threshold rules (`config.py`, `rules.py`), sensor self-check, repeated-pass confirmation, failure prediction, RAG + Qwen explanations, repair catalog, FastAPI (`api.py`, port 8000). See `track-health/README.md`. |
| `dashboard/` | React monitoring dashboard (below). See `dashboard/README.md`. |
| `classifier/` | empty (no ML classifier is used; status comes from threshold rules only) |

## Dashboard

- **Run:** `cd dashboard; npm install; npm run dev` → http://localhost:5173. The backend is optional: `cd track-health; uvicorn api:app --port 8000`.
- **Stack:** React + Vite + TypeScript, three + @react-three/fiber + drei, recharts, framer-motion, react-leaflet, Tailwind v4. No other UI library.
- **Data:**
  - Live mode uses WebSocket `/ws/live` (status messages, then `{"type":"explanation"}` messages), and polls `/defects` and `/sections` every 3 s.
  - It also reads `/repair_catalog`, `/history` (replay), `/novelty` (analytics) and `POST /whatif` / `POST /feedback`.
  - If the backend is offline it falls back to a built-in demo feed automatically (badge DEMO).
- **Display rule:** applied in the backend (`display.py`) and again in the dashboard.
  - normal → nothing.
  - suspicious → cause + sources only.
  - threat → everything, with tools and cost taken from `repair_catalog.json` only.
  - The cost is always a range, scaled by health: 20–40 gives the lower half, below 20 the upper half.
  - All costs are DEMO ESTIMATES.
- **Kept in sync, and checked by `npm test`:**
  - `dashboard/src/rules.ts` against `track-health/config.py`.
  - `dashboard/src/data/repair_catalog.json` against `track-health/rag/repair_catalog.json`.
- **Status colours:** green Healthy, amber Suspicious, red Critical, grey Sensor fault, always with an icon and a text label.
- **Pages:** Overview (3D twin, section cards, alerts), Analytics, Map, Planner (work orders, print), What-if, Replay. Slate / cool-blue theme. A section shows its worst reading of the last 3 passes (it goes up at once and down only after 3 clean passes), so its status and Cause / Repair do not flicker. (The backend still has `GET /sensors`; the dashboard does not show it.) The section panel opens from any section.
- **Tests:**
  - `npm test` (Vitest): display rule, thresholds against `config.py`, catalog copy, demo mode with no backend.
  - Backend: `cd track-health; python -m pytest tests -q`.
