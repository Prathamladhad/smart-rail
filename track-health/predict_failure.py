"""Failure prediction: straight-line trend of each section's health score.

One point per section per pass: the WORST (lowest) health seen in that pass, so a defect at one
spot is not averaged away by the healthy rest of the section. The last PRED_MAX_POINTS are kept.
With >= PRED_MIN_POINTS points, fit health vs time (np.polyfit deg=1) and work out R^2.
"""
import json
import math

import numpy as np

import config

EMPTY = {"trend_per_hour": None, "eta_threat_s": None, "eta_threat_text": "not enough data",
         "passes_to_threat": None, "r2": None}


def _fmt_time(s):
    if s < 90:
        return f"about {round(s)} s"
    if round(s / 60) < 60:
        return f"about {round(s / 60)} min"
    h = s / 3600
    return f"about {h:.1f} h" if h < 10 else f"about {round(h)} h"


def predict(points, threat_health=None):
    """points: [[timestamp, pass_no, health], ...] oldest first."""
    threat_health = config.PRED_THREAT_HEALTH if threat_health is None else threat_health
    if len(points) < config.PRED_MIN_POINTS:
        return dict(EMPTY)
    t = np.array([p[0] for p in points], float)
    n = np.array([p[1] for p in points], float)
    h = np.array([p[2] for p in points], float)
    t0 = t[0]
    slope, icpt = np.polyfit(t - t0, h, 1)
    fitted = icpt + slope * (t - t0)
    ss_tot = float(np.sum((h - h.mean()) ** 2))
    r2 = 1.0 - float(np.sum((h - fitted) ** 2)) / ss_tot if ss_tot > 0 else 0.0
    out = {"trend_per_hour": round(float(slope) * 3600, 2), "eta_threat_s": None,
           "eta_threat_text": "stable", "passes_to_threat": None, "r2": round(r2, 3)}
    if slope >= 0 or ss_tot == 0:
        return out
    if r2 < config.PRED_MIN_R2:
        out["eta_threat_text"] = "not enough data (no clear trend)"
        return out
    now = h[-1]
    if now <= threat_health:
        out.update(eta_threat_s=0, eta_threat_text="already at threat level", passes_to_threat=0)
        return out
    eta_s = (now - threat_health) / -slope
    out["eta_threat_s"] = round(float(eta_s))
    text = _fmt_time(eta_s)
    if len(set(n)) >= 2:
        slope_p = np.polyfit(n, h, 1)[0]
        if slope_p < 0:
            out["passes_to_threat"] = int(math.ceil((now - threat_health) / -slope_p - 1e-6))
            text += f" / about {out['passes_to_threat']} passes"
    out["eta_threat_text"] = text
    return out


class Predictor:
    def __init__(self, state_dir=None):
        self.path = (state_dir or config.STATE_DIR) / "health_history.json"
        self.points = json.loads(self.path.read_text(encoding="utf-8")) if self.path.exists() else {}

    def save(self):
        self.path.parent.mkdir(parents=True, exist_ok=True)
        config.write_atomic(self.path, json.dumps(self.points))

    def update(self, section, ts, pass_no, health):
        pts = self.points.setdefault(section, [])
        if pts and pts[-1][1] == pass_no:
            if health < pts[-1][2]:
                pts[-1] = [ts, pass_no, health]
        else:
            pts.append([ts, pass_no, health])
            del pts[:-config.PRED_MAX_POINTS]
        return predict(pts)

    def get(self, section):
        return predict(self.points.get(section, []))
