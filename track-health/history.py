"""GET /history: status records from outputs/history.jsonl, with explanations merged in.

The time window is measured back from the NEWEST record in the file (not from "now"), so replays of
recorded or simulated runs work too.
"""
import json
from pathlib import Path

import config


def _read_jsonl(path):
    out = []
    if Path(path).exists():
        with open(path, encoding="utf-8") as f:
            for line in f:
                line = line.strip()
                if line:
                    try:
                        out.append(json.loads(line))
                    except json.JSONDecodeError:
                        continue
    return out


def load_history(section=None, minutes=30.0, limit=5000, out_dir=None):
    out_dir = Path(out_dir or config.OUTPUT_DIR)
    recs = [r for r in _read_jsonl(out_dir / "history.jsonl")
            if r.get("type", "status") == "status" and isinstance(r.get("timestamp"), (int, float))]
    if section:
        recs = [r for r in recs if (r.get("location") or {}).get("track_section") == section]
    if not recs:
        return {"section": section, "minutes": minutes, "from": None, "to": None, "count": 0, "records": []}
    newest = max(r["timestamp"] for r in recs)
    start = newest - float(minutes) * 60
    recs = sorted((r for r in recs if r["timestamp"] >= start), key=lambda r: r["timestamp"])[-int(limit):]
    expl = {}
    for m in _read_jsonl(out_dir / "explanations.jsonl"):
        expl[(m.get("track_section"), m.get("defect_bin"), m.get("timestamp"))] = m.get("explanation")
    for r in recs:
        loc = r.get("location") or {}
        key = (loc.get("track_section"), loc.get("defect_bin"), r["timestamp"])
        if r.get("explanation") is None and key in expl:
            r["explanation"] = expl[key]
    return {"section": section, "minutes": minutes, "from": recs[0]["timestamp"], "to": recs[-1]["timestamp"],
            "count": len(recs), "records": recs}
