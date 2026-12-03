"""check(packet): sensor check -> rules -> location -> pass confirmation -> prediction -> output JSON.

    python checker.py --packet sample_packet.json
"""
import argparse
import json
import sys
from pathlib import Path

import calibrate
import config
import location
import rules
from passes import PassTracker
from predict_failure import Predictor
from sensor_check import SensorChecker


class Checker:
    def __init__(self, state_dir=None, out_dir=None, baseline=None, write_outputs=True, autosave=True):
        self.state_dir = Path(state_dir or config.STATE_DIR)
        self.out_dir = Path(out_dir or config.OUTPUT_DIR)
        self.baseline = baseline or calibrate.load_or_build()
        self.write_outputs, self.autosave = write_outputs, autosave
        self.sensor = SensorChecker()
        self.passes = PassTracker(self.state_dir)
        self.predictor = Predictor(self.state_dir)
        self.feedback = None
        if config.ENABLE_FEEDBACK:                 # P2.4; Phase 1 works the same without it
            try:
                from feedback import Feedback
                self.feedback = Feedback(self.state_dir)
            except Exception as e:
                print(f"[feedback] disabled: {e}")
        self.sensor_stats = {}                     # GET /sensors (in memory)
        path = self.state_dir / "sections.json"
        self.sections = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}

    def save(self):
        self.passes.save()
        self.predictor.save()
        self.state_dir.mkdir(parents=True, exist_ok=True)
        config.write_atomic(self.state_dir / "sections.json", json.dumps(self.sections, indent=1))

    # ------------------------------------------------------------ main entry
    def check(self, packet, explain=True):
        sc = self.sensor.check(packet)
        if sc["action"] == "ok":
            result = self._evaluate(packet, sc["issues"])
            if explain and result["alert"]:
                result["explanation"] = run_explain(result)
        else:
            result = self._no_track_result(packet, sc)
        self._track_sensor(packet, result)
        if self.autosave:
            self.save()
        if self.write_outputs:
            self.emit(result)
        return result

    def _track_sensor(self, packet, result):
        """Per sensor_id: last seen, packets in the last minute, last status."""
        import time
        from collections import deque
        sid = (packet.get("sensor_id") if isinstance(packet, dict) else None) or "unknown"
        st = self.sensor_stats.setdefault(sid, {"sensor_id": sid, "packets": 0, "errors": 0, "recent": deque()})
        ts = packet.get("timestamp") if isinstance(packet, dict) else None
        ts = ts if isinstance(ts, (int, float)) and not isinstance(ts, bool) else time.time()
        st["packets"] += 1
        st["last_seen"] = ts
        st["received_at"] = time.time()
        st["recent"].append(ts)
        while st["recent"] and st["recent"][0] < ts - 60:
            st["recent"].popleft()
        if result["status"] == "sensor_error":
            st["errors"] += 1
            st["status"], st["reason"] = "sensor_error", "; ".join(result["sensor_check"]["issues"])
        else:
            st["status"], st["reason"] = "ok", None
        st["last_section"] = result["location"].get("track_section") if result.get("location") else None

    def sensors(self):
        return [{"sensor_id": s["sensor_id"], "last_seen": s.get("last_seen"), "received_at": s.get("received_at"),
                 "packets_per_min": len(s["recent"]), "packets_total": s["packets"], "errors_total": s["errors"],
                 "status": s.get("status"), "reason": s.get("reason"), "last_section": s.get("last_section")}
                for s in sorted(self.sensor_stats.values(), key=lambda s: s["sensor_id"])]

    def susp_scale(self, section):
        try:
            return self.feedback.scale(section) if self.feedback and config.ENABLE_FEEDBACK else 1.0
        except Exception:
            return 1.0

    def _evaluate(self, p, notes):
        scale = self.susp_scale(p["track_section"])
        ev = rules.evaluate(p, self.baseline, susp_scale=scale)
        loc = location.locate(p)
        section = p["track_section"]
        pinfo = self.passes.update(p["sensor_id"], section, float(p["timestamp"]), loc["defect_bin"],
                                   ev["status"], ev["primary_fault"])
        loc["defect_bin"] = pinfo["defect_bin"]        # snapped to the defect it belongs to
        pred = self.predictor.update(section, float(p["timestamp"]), pinfo["pass_no"], ev["health_score"])
        issues = list(notes) + (["temp_c above 85 C: check the temperature sensor"] if ev["flags"] else [])
        result = {
            "type": "status",
            "sensor_id": p["sensor_id"], "timestamp": p["timestamp"], "simulated": bool(p.get("simulated", False)),
            "status": ev["status"], "display_status": config.DISPLAY_STATUS[ev["status"]],
            "track_status": ev["status"],
            "confirmed": pinfo["confirmed"], "alert": pinfo["alert"], "pass_no": pinfo["pass_no"],
            "health_score": ev["health_score"],
            "location": loc,
            "parameters": ev["parameters"],
            "faults": ev["faults"], "primary_fault": ev["primary_fault"],
            "prediction": pred,
            "sensor_check": {"ok": True, "issues": issues, "flags": ev["flags"]},
            "suspicious_limit_scale": scale,
            "explanation": None,
        }
        self.sections[section] = {
            "track_section": section, "status": ev["status"], "health_score": ev["health_score"],
            "location": loc, "primary_fault": ev["primary_fault"], "timestamp": p["timestamp"],
            "pass_no": pinfo["pass_no"], "load_t": p["load_t"], "last_reading_status": ev["status"],
        }
        return result

    def _no_track_result(self, p, sc):
        """Sensor error or held spike: the track status stays at the last good value."""
        p = p if isinstance(p, dict) else {}
        section = p.get("track_section")
        last = self.sections.get(section) if isinstance(section, str) else None
        track_status = last["status"] if last else "normal"
        if sc["action"] == "error":
            status, display = "sensor_error", config.DISPLAY_STATUS["sensor_error"]
            if last:
                last["last_reading_status"] = "sensor_error"
        else:  # held spike: not a sensor fault (yet), show the track as it was
            status, display = track_status, config.DISPLAY_STATUS[track_status]
        return {
            "type": "status",
            "sensor_id": p.get("sensor_id"), "timestamp": p.get("timestamp"),
            "simulated": bool(p.get("simulated", False)),
            "status": status, "display_status": display, "track_status": track_status,
            "confirmed": False, "alert": False, "pass_no": self.passes.pass_no(section) if section else None,
            "health_score": last["health_score"] if last else None,
            "location": location.locate(p),
            "parameters": None, "faults": [], "primary_fault": "none",
            "prediction": self.predictor.get(section) if isinstance(section, str) else None,
            "sensor_check": {"ok": False, "issues": sc["issues"], "flags": [], "held": sc["action"] == "hold"},
            "explanation": None,
        }

    # ------------------------------------------------------------ outputs
    def emit(self, result):
        self.out_dir.mkdir(parents=True, exist_ok=True)
        (self.out_dir / "latest.json").write_text(json.dumps(result, indent=2), encoding="utf-8")
        with open(self.out_dir / "history.jsonl", "a", encoding="utf-8") as f:
            f.write(json.dumps(result) + "\n")

    def section_summary(self):
        """For GET /sections: latest good status, health, location, prediction, open defects."""
        defects = self.passes.defect_map()
        out = {}
        for name in sorted(set(config.SECTIONS) | set(self.sections)):
            last = self.sections.get(name)
            mine = [d for d in defects if d["track_section"] == name and d["active"]]
            out[name] = {
                "track_section": name,
                "status": last["status"] if last else None,
                "health_score": last["health_score"] if last else None,
                "last_reading_status": last.get("last_reading_status") if last else None,
                "location": last["location"] if last else location.locate(
                    {"track_section": name, "pos_m": config.SECTIONS.get(name, {}).get("start_m")}),
                "prediction": self.predictor.get(name),
                "pass_no": self.passes.pass_no(name),
                "open_defects": len(mine),
                "worst_defect_status": mine[0]["worst_status"] if mine else None,
            }
        return out


def run_explain(result):
    """RAG explanation shaped by the display rule (display.py). Never raises."""
    import display
    try:
        from rag.explain import explain
        expl = explain(result)
    except Exception as e:  # never let the explainer break the checker
        expl = {"cause": None, "solution": None, "alert": None, "sources": [], "error": str(e)}
    try:
        return display.shape(result, expl)
    except Exception as e:
        print(f"[display] could not shape explanation: {e}")
        return None


_default = None


def check(packet, explain=True):
    global _default
    if _default is None:
        _default = Checker()
    return _default.check(packet, explain=explain)


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description="Check one packet (or a JSON list of packets).")
    ap.add_argument("--packet", required=True, help="path to a packet JSON file")
    ap.add_argument("--no-explain", action="store_true", help="skip the RAG explanation")
    args = ap.parse_args()
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")   # Windows consoles default to cp1252
    data = json.loads(Path(args.packet).read_text(encoding="utf-8"))
    for pkt in data if isinstance(data, list) else [data]:
        print(json.dumps(check(pkt, explain=not args.no_explain), indent=2, ensure_ascii=False))
    sys.exit(0)
