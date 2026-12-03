"""Read JSON lines from the ESP32 over USB, send them to the backend as section S01, print the result.
The backend runs the rules + Qwen RAG explanation and pushes both to the dashboard (live mode).
Close Arduino Serial Monitor first (the COM port can only be opened once).

    uvicorn api:app --port 8000          (first, in another terminal)
    python serial_llm.py COM4            (115200 baud, http://localhost:8000)
    python serial_llm.py COM4 9600 http://localhost:8000
"""
import json
import sys
import time

import requests
import serial

SECTION = "S01"   # the physical sensor sits in S01 (pos_m 0.00-0.15 m); its sketch labels it otherwise

port = sys.argv[1] if len(sys.argv) > 1 else "COM3"
baud = int(sys.argv[2]) if len(sys.argv) > 2 else 115200  # must match Serial.begin() in the sketch
url = (sys.argv[3] if len(sys.argv) > 3 else "http://localhost:8000").rstrip("/") + "/ingest?wait=true"
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")   # Hindi alert text on Windows consoles

with serial.Serial(port, baud, timeout=2) as ser:
    print(f"Listening on {port} at {baud} baud, posting to {url}")
    while True:
        line = ser.readline().decode("utf-8", errors="ignore").strip()
        if not line.startswith("{"):
            if line:
                print("  esp32:", line)  # status messages like "ADXL345 OK"
            continue
        try:
            packet = json.loads(line)
        except json.JSONDecodeError:
            continue  # half-received line
        synced = packet.pop("time_synced", True)
        if not synced or not isinstance(packet.get("timestamp"), (int, float)) or packet["timestamp"] < 1e9:
            packet["timestamp"] = round(time.time(), 3)   # ESP32 without NTP sends seconds since boot
        packet["track_section"] = SECTION
        # shortcut: unloaded HX711 reads ~-0.3 g after tare; zero noise above -1 kg here, move to the sketch when it's in the repo
        if isinstance(packet.get("load_t"), (int, float)) and -0.001 < packet["load_t"] < 0:
            packet["load_t"] = 0.0
        print("\n" + "  ".join(f"{k}={v}" for k, v in packet.items() if k not in ("sensor_id", "simulated")))
        try:
            # the LLM only runs when the reading raises an alert (suspicious/threat); the first one loads Qwen (~10 s)
            resp = requests.post(url, json=packet, timeout=120)
            resp.raise_for_status()
            r = resp.json()
        except requests.RequestException as e:
            print("  backend not reachable (start: uvicorn api:app --port 8000):", e)
            continue
        print(f"[{r.get('display_status', r.get('status'))}] {(r.get('location') or {}).get('track_section')} "
              f"health={r.get('health_score')} faults={r.get('faults')}")
        issues = (r.get("sensor_check") or {}).get("issues")
        if issues:
            print(f"  sensor issues: {issues}")
        for k, v in (r.get("explanation") or {}).items():
            if k != "sources" and v:
                print(f"  {k}: {v}")
