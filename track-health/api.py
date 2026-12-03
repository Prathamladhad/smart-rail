"""track-health API.

    uvicorn api:app --port 8000

POST /ingest      one packet or a list -> status JSON right away (explanation: null);
                  alerts are explained in the background and a second WS message follows
                  ?wait=true: the reply waits for the explanation and includes it
GET  /defects     defect map with locations (for pinning on the 3D twin)
GET  /sections    latest status, health, location and prediction per section
WS   /ws/live     every status message, then {"type": "explanation", ...} messages
Phase 2 (each switched in config.py):
GET  /sections    + "forecast_risk" per section (P2.1, Open-Meteo)
POST /whatif      {"track_section","temp_c","load_t","speed_cms"} -> status/health, nothing saved (P2.2)
POST /feedback    {"track_section","defect_bin","verdict":"real|false_alarm"} (P2.4)
GET  /feedback/stats  precision and suspicious-limit scale per section (P2.4)
Dashboard:
GET  /history?section=S05&minutes=30   status records (window ends at the newest record), explanations merged
GET  /repair_catalog                   rag/repair_catalog.json
GET  /sensors                          per sensor_id: last_seen, packets/min, ok/sensor_error
"""
import asyncio
import json
import threading

from fastapi import BackgroundTasks, Body, FastAPI, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from starlette.concurrency import run_in_threadpool

import config
from checker import Checker, run_explain

app = FastAPI(title="SmartRail Twin - track health", version="1.0")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])

checker = Checker()
_check_lock = threading.Lock()
_clients = set()


async def broadcast(msg):
    dead = []
    for ws in list(_clients):
        try:
            await ws.send_json(msg)
        except Exception:
            dead.append(ws)
    for ws in dead:
        _clients.discard(ws)


def _check_batch(packets):
    with _check_lock:
        return [checker.check(p, explain=False) for p in packets]


async def _explain_and_send(result):
    explanation = await run_in_threadpool(run_explain, result)
    loc = result.get("location") or {}
    msg = {"type": "explanation", "sensor_id": result["sensor_id"], "timestamp": result["timestamp"],
           "track_section": loc.get("track_section"), "defect_bin": loc.get("defect_bin"),
           "status": result["status"], "primary_fault": result["primary_fault"],
           "explanation": explanation}
    config.OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    with open(config.OUTPUT_DIR / "explanations.jsonl", "a", encoding="utf-8") as f:
        f.write(json.dumps(msg) + "\n")
    await broadcast(msg)
    if config.ENABLE_NOTIFY:                        # P2.3; a failure here never affects Phase 1
        try:
            import notify
            await run_in_threadpool(notify.notify, result, explanation)
        except Exception as e:
            print(f"[notify] skipped: {e}")
    return explanation


@app.get("/")
def root():
    return {"service": "track-health", "routes": ["/ingest", "/defects", "/sections", "/ws/live",
                                                 "/whatif", "/feedback", "/feedback/stats",
                                                 "/history", "/repair_catalog", "/sensors", "/novelty"]}


@app.get("/history")
def history(section: str = None, minutes: float = 30.0, limit: int = 5000):
    import history as hist
    return hist.load_history(section=section, minutes=minutes, limit=limit)


@app.get("/repair_catalog")
def repair_catalog():
    import display
    return display.catalog()


@app.get("/novelty")
def novelty():
    """Slide numbers from `python simulate_passes.py --export` (simulated data). 404 until it has been run."""
    path = config.OUTPUT_DIR / "novelty.json"
    if not path.exists():
        raise HTTPException(404, "run: python simulate_passes.py --export")
    return json.loads(path.read_text(encoding="utf-8"))


@app.get("/sensors")
def sensors():
    with _check_lock:
        return checker.sensors()


@app.post("/ingest")
async def ingest(background: BackgroundTasks, payload=Body(...), wait: bool = False):
    packets = payload if isinstance(payload, list) else [payload]
    results = await run_in_threadpool(_check_batch, packets)
    for r in results:
        await broadcast(r)
        if r["alert"] and wait:   # ?wait=true: reply only after the LLM explanation (serial_llm.py prints it)
            r["explanation"] = await _explain_and_send(r)
        elif r["alert"]:
            background.add_task(_explain_and_send, r)
    return results if isinstance(payload, list) else results[0]


@app.get("/defects")
def defects():
    with _check_lock:
        return checker.passes.defect_map()


@app.get("/sections")
def sections():
    with _check_lock:
        out = checker.section_summary()
    if config.ENABLE_WEATHER:                       # P2.1; outside the lock (network call)
        try:
            import weather
            pts = {n: {"lat": s["location"]["lat"], "lon": s["location"]["lon"],
                       "load_t": (checker.sections.get(n) or {}).get("load_t")}
                   for n, s in out.items() if s["location"].get("lat") is not None}
            risk = weather.forecast_risk(pts)
        except Exception as e:
            print(f"[weather] skipped: {e}")
            risk = {}
        for n, s in out.items():
            s["forecast_risk"] = risk.get(n)
    return out


def whatif_result(body, baseline, susp_scale=1.0):
    """P2.2: what status/health would these readings give? Nothing is saved."""
    import calibrate
    import location
    import rules
    sec = body.get("track_section", "S01")
    speed = float(body.get("speed_cms", 38.0))
    s = config.SECTIONS.get(sec, {"start_m": 0.0, "end_m": 0.0})
    mean, _, _ = calibrate.expected(baseline, sec, speed)
    p = {"track_section": sec, "temp_c": float(body.get("temp_c", config.T_NEUTRAL_C)),
         "load_t": float(body.get("load_t", 0.0)), "speed_cms": speed,
         "vib_rms_g": float(body.get("vib_rms_g", mean)),      # default: what a healthy track gives at this speed
         "kurtosis": float(body.get("kurtosis", 3.0)), "lateral_x": float(body.get("lateral_x", 0.0)),
         "pos_m": float(body.get("pos_m", (s["start_m"] + s["end_m"]) / 2))}
    p["vib_peak_g"] = float(body.get("vib_peak_g", p["vib_rms_g"] * 3.0))
    ev = rules.evaluate(p, baseline, susp_scale=susp_scale)
    return {"input": body, "suspicious_limit_scale": susp_scale, "status": ev["status"], "display_status": config.DISPLAY_STATUS[ev["status"]],
            "health_score": ev["health_score"], "faults": ev["faults"], "primary_fault": ev["primary_fault"],
            "parameters": ev["parameters"], "location": location.locate(p)}


@app.post("/whatif")
def whatif(body: dict = Body(...)):
    if not config.ENABLE_WHATIF:
        return {"error": "what-if is switched off (config.ENABLE_WHATIF)"}
    return whatif_result(body, checker.baseline, checker.susp_scale(body.get("track_section", "S01")))


@app.post("/feedback")
def feedback(body: dict = Body(...)):
    if not (config.ENABLE_FEEDBACK and checker.feedback):
        raise HTTPException(404, "feedback is switched off (config.ENABLE_FEEDBACK)")
    try:
        rec = checker.feedback.record(body.get("track_section"), body.get("defect_bin", 0),
                                      body.get("verdict"), body.get("note"))
    except (ValueError, TypeError) as e:
        raise HTTPException(422, str(e))
    sec = rec["track_section"]
    return {"saved": rec, "stats": checker.feedback.stats().get(sec)}


@app.get("/feedback/stats")
def feedback_stats():
    if not (config.ENABLE_FEEDBACK and checker.feedback):
        raise HTTPException(404, "feedback is switched off (config.ENABLE_FEEDBACK)")
    return checker.feedback.stats()


@app.websocket("/ws/live")
async def ws_live(ws: WebSocket):
    await ws.accept()
    _clients.add(ws)
    try:
        while True:
            await ws.receive_text()       # keep the socket open; clients don't need to send
    except (WebSocketDisconnect, asyncio.CancelledError):
        pass
    finally:
        _clients.discard(ws)
