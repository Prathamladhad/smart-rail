"""P2.4 Crew feedback: was an alert real or a false alarm?

POST /feedback {"track_section","defect_bin","verdict":"real|false_alarm"} -> state/feedback.jsonl
Each section's SUSPICIOUS limits (temperature, z-score, stress) move by at most +/-FEEDBACK_MAX_SHIFT:
    precision = real / (real + false_alarm)
    scale     = 1 + MAX_SHIFT * (1 - 2 * precision)      # all false alarms -> +10%, all real -> -10%
Needs FEEDBACK_MIN_COUNT verdicts first. THREAT limits are never changed by feedback (safety).
"""
import json
import time

import config

VERDICTS = ("real", "false_alarm")


class Feedback:
    def __init__(self, state_dir=None):
        self.path = (state_dir or config.STATE_DIR) / "feedback.jsonl"
        self._counts = None

    def _load(self):
        counts = {}
        if self.path.exists():
            for line in self.path.read_text(encoding="utf-8").splitlines():
                try:
                    r = json.loads(line)
                    c = counts.setdefault(r["track_section"], {"real": 0, "false_alarm": 0})
                    c[r["verdict"]] += 1
                except (ValueError, KeyError):
                    continue
        self._counts = counts

    def record(self, track_section, defect_bin, verdict, note=None):
        if verdict not in VERDICTS:
            raise ValueError(f"verdict must be one of {VERDICTS}")
        if not isinstance(track_section, str) or not track_section:
            raise ValueError("track_section is required")
        rec = {"at": int(time.time()), "track_section": track_section, "defect_bin": int(defect_bin),
               "verdict": verdict, "note": note}
        self.path.parent.mkdir(parents=True, exist_ok=True)
        with open(self.path, "a", encoding="utf-8") as f:
            f.write(json.dumps(rec) + "\n")
        self._counts = None
        return rec

    def counts(self):
        if self._counts is None:
            self._load()
        return self._counts

    def scale(self, section):
        c = self.counts().get(section)
        n = c["real"] + c["false_alarm"] if c else 0
        if n < config.FEEDBACK_MIN_COUNT:
            return 1.0
        precision = c["real"] / n
        s = 1.0 + config.FEEDBACK_MAX_SHIFT * (1.0 - 2.0 * precision)
        return round(min(1 + config.FEEDBACK_MAX_SHIFT, max(1 - config.FEEDBACK_MAX_SHIFT, s)), 4)

    def stats(self):
        out = {}
        for sec, c in sorted(self.counts().items()):
            n = c["real"] + c["false_alarm"]
            s = self.scale(sec)
            out[sec] = {**c, "total": n, "precision": round(c["real"] / n, 3) if n else None,
                        "suspicious_limit_scale": s,
                        "suspicious_limits": {"temp_c": round(config.TEMP_SUSPICIOUS_C * s, 2),
                                              "z": round(config.Z_SUSPICIOUS * s, 3),
                                              "stress_mpa": round(config.STRESS_SUSPICIOUS_MPA * s, 2)},
                        "threat_limits": {"temp_c": config.TEMP_THREAT_C, "z": config.Z_THREAT,
                                          "stress_mpa": config.STRESS_THREAT_MPA}}
        return out
