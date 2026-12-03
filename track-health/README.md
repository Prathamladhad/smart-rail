# track-health: SmartRail Twin track status from threshold rules

Turns each ESP32 packet into a track status (`normal | suspicious | threat | sensor_error`), a 0–100 health score, a location on the line, fault types, a failure ETA and (for alerts) a RAG explanation from Qwen.
**There is no machine-learning classifier:** every status comes from the limits in [config.py](config.py).

```
packet -> sensor_check -> rules (temp, speed-adjusted vibration z, physics stress) -> location
       -> repeated-pass confirmation -> failure prediction -> output JSON -> outputs/ + WS /ws/live
                                                          \-> alert? -> RAG explain (background) -> 2nd WS message
```

## Setup (Windows, PowerShell, Python 3.10+)

```powershell
cd vvce\track-health
py -3.12 -m venv .venv
.venv\Scripts\Activate.ps1
pip install torch --index-url https://download.pytorch.org/whl/cpu
pip install -r requirements.txt
```

## Run

| What | Command |
|---|---|
| Healthy baseline (reads `data\healthy\*.jsonl`; makes a demo set with a WARNING if empty) | `python calibrate.py` |
| Build the RAG index from `rag\kb\*.md` | `python rag\build_index.py` |
| Check one packet | `python checker.py --packet sample_packet.json` |
| Same, without Qwen (knowledge-base text only) | `$env:TRACK_HEALTH_NO_LLM="1"; python checker.py --packet sample_packet.json` |
| One case per fault type, pass/fail table | `python run_tests.py` |
| All unit tests | `python -m pytest tests -q` |
| 10-pass demo + the three slide numbers | `python simulate_passes.py` (options `--seed 7`, `--export` writes `outputs\novelty.json` for the dashboard) |
| API (the dashboard expects port 8000) | `uvicorn api:app --port 8000` or `python api.py` |
| Dashboard | see [`../dashboard/README.md`](../dashboard/README.md): `cd ..\dashboard; npm install; npm run dev` → http://localhost:5173 |
| Tomorrow's forecast risk per section | `python weather.py` |
| Radio bytes saved by event-triggered sending | `python estimate_tx.py --with-healthy-demo` |
| Qwen tokens/s, transformers vs GGUF | `python bench_llm.py` |

Record healthy runs as one JSON packet per line in `data\healthy\<name>.jsonl`, then run `python calibrate.py` again. Delete `models\baseline.json` to rebuild from scratch.

### Environment variables

| Variable | Effect |
|---|---|
| `QWEN_MODEL_PATH` | your fine-tuned Qwen2.5-1.5B folder (default `Qwen/Qwen2.5-1.5B-Instruct`, about 3 GB download on first alert) |
| `QWEN_GGUF_PATH` | use llama-cpp-python with this `.gguf` instead of transformers (`pip install llama-cpp-python`; falls back to transformers if it can't load) |
| `TRACK_HEALTH_NO_LLM=1` | never load Qwen; explanations come from the knowledge base |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` | send crew alerts to Telegram; without them alerts are only logged to `outputs\notifications.log` |

## API

| Route | |
|---|---|
| `POST /ingest` | one packet or a list. Replies at once with the status JSON (`explanation: null`). For alerts, `explain()` runs in the background (Qwen takes 4–21 s), then a second WS message `{"type":"explanation", track_section, defect_bin, timestamp, explanation}` is sent and appended to `outputs\explanations.jsonl`. |
| `WS /ws/live` | every status message, then the explanation messages |
| `GET /defects` | defect map with locations, `confirmed`, `active`, `flagged_passes` (to pin defects on the 3D twin) |
| `GET /sections` | latest status, health, location, prediction, open defects and `forecast_risk` per section |
| `POST /whatif` | `{"track_section","temp_c","load_t","speed_cms"}` (optionally `vib_rms_g`, `kurtosis`, …) → status/health; nothing is saved. Vibration defaults to the healthy value for that speed. |
| `POST /feedback` | `{"track_section","defect_bin","verdict":"real\|false_alarm"}` → `state\feedback.jsonl` |
| `GET /feedback/stats` | precision and the current suspicious-limit scale per section |
| `GET /history?section=S05&minutes=30&limit=5000` | recorded status messages (from `outputs\history.jsonl`) in the last N minutes before the newest record, with explanations merged in. Used by the dashboard replay. |
| `GET /repair_catalog` | `ragepair_catalog.json`: tools, techniques, steps, crew, time, cost range, speed restriction and safety per fault (DEMO ESTIMATES) |
| `GET /sensors` | per sensor: last seen, packets/min, totals, errors, `ok` / `sensor_error` and the reason |
| `GET /novelty` | the slide numbers from `python simulate_passes.py --export` (404 until it has been run) |

### Display rule (enforced in `display.py`, and again in the dashboard)

| Status | `explanation` contains |
|---|---|
| normal, sensor_error | `null` |
| suspicious | `{cause, sources}` only: no solution, alert, tools or cost while it is only being watched |
| threat | cause, solution, alert (+ `alert_hi`), and from `repair_catalog.json` only: tools, techniques, steps, crew_size, time_hours, `cost_inr`, speed_restriction_kmph, safety, reference. The LLM never writes tools or costs. |

`cost_inr` is always a range: health 20–40 → the lower half of the catalog range, health below 20 → the upper half.

There was no existing SmartRail `api.py` (or `/explain`, `/ws/live`) in the repo, so this is a new, standalone API.

## Rules in one place

| Parameter | Normal | Suspicious | Threat |
|---|---|---|---|
| Temperature °C | < 35 | 35 to < 65 | ≥ 65 (> 85 also flags `sensor_check`) |
| Vibration z (speed-adjusted) | < 2 | 2 – 3 | > 3 |
| Total stress MPa = load + abs(thermal) | < 40 | 40 – 60 | > 60 |

- Overall status = worst of the three.
- Health = 100 − 100·(0.45·vib + 0.30·stress + 0.25·temp), capped at 70 when suspicious and 40 when threat.
- A **threat alerts at once.** A suspicious reading alerts only when the same spot (±1 bin of 2 cm) was flagged on 2 of the last 3 passes.
- A **sensor error** (missing, NaN, out of range, stuck 25×) never changes the track status. A one-sample spike (>10× median) is held and dropped if the next reading is normal.

### Output fields added beyond the spec
`type` (`status`/`explanation`), `track_status` (last good track status; differs from `status` on a sensor error), `alert`, `pass_no`, `suspicious_limit_scale` (P2.4), `parameters.vibration.crest` and `baseline_method`, `sensor_check.flags` and `sensor_check.held`, `explanation.generator` (`qwen` or `kb_fallback`).

## GUESS values to measure

| Value in `config.py` | Now | What to measure |
|---|---|---|
| `RAIL_AREA_MM2` | 2.0 mm² | cross-section of the model rail. **At 2.0 the sample packet's 9.4 kg load alone gives 46.1 MPa, already "suspicious".** |
| `T_NEUTRAL_C` | 27 °C | rail temperature at which the model track has no stress (temperature on the day it was laid/fixed) |
| `BUCKLE_LIMIT_MPA` | 60 MPa | compressive thermal stress treated as full buckling risk |
| `LATERAL_LIMIT_G` | 0.10 g | lateral acceleration on a deliberately misaligned piece vs. a good piece |
| `BASE_CHAINAGE_KM` | 12.000 km | chainage that `pos_m = 0` stands for |
| `MODEL_TO_REAL_KM_PER_M` | 1.0 | km of real line per metre of model track |
| `ROUTE_POINTS` | demo route (Mysuru area) | real lat/lon at a few `pos_m` points, or fit the GPS module |
| `SECTIONS` | demo names, 0.15 m each | section boundaries and landmark names on your track |
| `PASS_GAP_S` | 5 s | longest pause inside one pass |
| `FORECAST_RAIL_OFFSET_C` | 0 °C | rail minus air temperature in full sun (often 15–20 °C on real lines) |
| healthy baseline | **generated demo data** | record real healthy runs at several speeds into `data\healthy\` |
| `STUCK_FIELDS`, `SPIKE_RATIO` | vibration channels, 10× | check against your sensor's real noise |

## Demo numbers (`python simulate_passes.py`, seed 7, all simulated)

Scenario: crack fixed at 0.66 m in S05 growing every pass; S03 heats 28 → 48 °C; 3 random vibration bumps per pass outside S05; one 12× sensor glitch per pass; speeds 25–70 cm/s (healthy runs were 15–56 cm/s).

- **(a) False alarms: 38 without the repeated-pass rule → 24 with it.**
  - 16 of the 24 are single readings with z > 3. Those alert at once by design, because a threat never waits for confirmation.
  - All 9 sensor glitches were ignored by the spike check.
- **(b) Healthy readings flagged at z ≥ 2: 22.2% with plain mean/std → 3.3% with the speed-adjusted baseline.** Both methods caught the same 6 of 19 readings on the crack.
- **(c) No prediction before S05 reached threat.** Threat came on pass 5, and a trend needs 5 passes. See the limitations below.

## Known limitations

- **Failure prediction is weak on this data.** The S05 health series takes the worst reading per pass, and that jumps by ±1 z from noise alone. Health also drops straight from about 54 to the threat cap of 40 the moment z passes 3. So the straight line rarely fits (R² < 0.5), and when it does it predicts late. In seed 4 it predicted pass 12 and the threat came on pass 7. Options: fit the z-score of the worst defect bin instead of the section health, or average over a few readings at the defect.
- **Misalignment alone stays "normal".** Status comes only from temperature, vibration and stress, as specified, so a misalignment fault never raises an alert.
- **Thermal faults from stress.** Temperature has only upper limits. `thermal_expansion`/`thermal_contraction` therefore also fire when the thermal stress alone reaches 40 MPa (a cold rail below about 9.6 °C), which is the only way contraction can show up.
- **Windows Smart App Control** on the dev laptop blocked the DLLs of `faiss-cpu`, `llama-cpp-python` and the `kernels` package used by transformers ≥ 5.25.
  - RAG falls back to the same inner-product search in numpy (`rag\embeddings.npy`).
  - GGUF falls back to transformers.
  - transformers is pinned below 5.25.
- The Qwen path was tested with `Qwen2.5-0.5B-Instruct` as a stand-in: 16 tok/s on CPU, the JSON parsed on 2 of 3 test prompts, and the third fell back to KB text. The fine-tuned 1.5B has not been run here.
- Knowledge-base files in `rag\kb\` are marked **REVIEW**: demo text, to be checked by a track engineer.
