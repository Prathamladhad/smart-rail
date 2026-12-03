"""Same defect on repeated passes.

A new pass of a section starts when the cart enters it after being in a different section,
or after a gap of more than PASS_GAP_S. The defect map remembers, per (track_section,
defect_bin), which of the last PASS_WINDOW passes flagged it.

    confirmed = flagged in >= CONFIRM_MIN_PASSES of the last PASS_WINDOW passes
    alert     = threat (immediately, safety) or suspicious AND confirmed
"""
import json

import config
import location
from rules import RANK


class PassTracker:
    def __init__(self, state_dir=None):
        self.state_dir = state_dir or config.STATE_DIR
        self.sections = {}   # section -> {"pass_no", "last_ts"}
        self.sensors = {}    # sensor_id -> {"section", "ts"}
        self.defects = {}    # "S05|33" -> defect record
        self.load()

    # ------------------------------------------------------------ persistence
    def _paths(self):
        return self.state_dir / "passes.json", self.state_dir / "defect_map.json"

    def load(self):
        p_path, d_path = self._paths()
        if p_path.exists():
            s = json.loads(p_path.read_text(encoding="utf-8"))
            self.sections, self.sensors = s.get("sections", {}), s.get("sensors", {})
        if d_path.exists():
            self.defects = json.loads(d_path.read_text(encoding="utf-8"))

    def save(self):
        self.state_dir.mkdir(parents=True, exist_ok=True)
        p_path, d_path = self._paths()
        config.write_atomic(p_path, json.dumps({"sections": self.sections, "sensors": self.sensors}))
        config.write_atomic(d_path, json.dumps(self.defects, indent=1))

    # ------------------------------------------------------------ logic
    def pass_no(self, section):
        return self.sections.get(section, {}).get("pass_no", 0)

    def _recent(self, defect, current_pass):
        return [n for n in defect["flagged_passes"] if n > current_pass - config.PASS_WINDOW]

    def is_confirmed(self, defect, current_pass=None):
        cur = self.pass_no(defect["track_section"]) if current_pass is None else current_pass
        return len(self._recent(defect, cur)) >= config.CONFIRM_MIN_PASSES

    def _find(self, section, bin_no):
        best = None
        for d in self.defects.values():
            if d["track_section"] == section:
                gap = abs(d["defect_bin"] - bin_no)
                if gap <= config.BIN_MATCH_TOLERANCE and (best is None or gap < best[0]):
                    best = (gap, d)
        return best[1] if best else None

    def update(self, sensor_id, section, ts, bin_no, status, primary_fault):
        sec = self.sections.setdefault(section, {"pass_no": 0, "last_ts": None})
        prev = self.sensors.get(sensor_id)
        if (sec["pass_no"] == 0 or prev is None or prev["section"] != section
                or sec["last_ts"] is None or ts - sec["last_ts"] > config.PASS_GAP_S):
            sec["pass_no"] += 1
        sec["last_ts"] = ts
        self.sensors[sensor_id] = {"section": section, "ts": ts}
        cur = sec["pass_no"]

        flagged = status in ("suspicious", "threat")
        if not flagged:
            return {"pass_no": cur, "confirmed": False, "alert": False, "defect_bin": bin_no}

        d = self._find(section, bin_no)
        if d is None:
            d = {"track_section": section, "defect_bin": bin_no, "flagged_passes": [],
                 "worst_status": status, "primary_fault": primary_fault,
                 "last_status": status, "first_seen": ts, "last_seen": ts}
            self.defects[f"{section}|{bin_no}"] = d
        if cur not in d["flagged_passes"]:
            d["flagged_passes"].append(cur)
        d["flagged_passes"] = self._recent(d, cur)
        if RANK[status] >= RANK[d["worst_status"]]:
            d["worst_status"], d["primary_fault"] = status, primary_fault
        d["last_status"], d["last_seen"] = status, ts

        confirmed = self.is_confirmed(d, cur)
        return {"pass_no": cur, "confirmed": confirmed,
                "alert": status == "threat" or confirmed, "defect_bin": d["defect_bin"]}

    def defect_map(self):
        """For GET /defects: every defect with its location so the 3D twin can pin it."""
        out = []
        for d in self.defects.values():
            cur = self.pass_no(d["track_section"])
            recent = self._recent(d, cur)
            out.append({**d, "flagged_passes": recent, "current_pass": cur,
                        "confirmed": len(recent) >= config.CONFIRM_MIN_PASSES,
                        "active": bool(recent),
                        "location": location.locate_bin(d["track_section"], d["defect_bin"])})
        return sorted(out, key=lambda d: (-RANK[d["worst_status"]], d["track_section"], d["defect_bin"]))
