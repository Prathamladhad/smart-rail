"""Sensor self-check, run BEFORE the track rules. A broken sensor must never look like a broken track.

check() returns {"action": "ok" | "error" | "hold", "issues": [...]}
  error -> missing / NaN / non-numeric field, out of physical range, or stuck sensor
  hold  -> possible one-sample spike (> SPIKE_RATIO x median of the last readings). The reading is
           held back. If the next reading is back to normal the spike is ignored; if the next one is
           still high it was real, and that next reading is processed normally.
"""
import math
from collections import deque

import config


def _is_number(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)


def validate(p):
    """Stateless checks: fields present, numeric, inside physical range."""
    issues = []
    if not isinstance(p, dict):
        return ["packet is not a JSON object"]
    for f in config.TEXT_FIELDS:
        if not isinstance(p.get(f), str) or not p.get(f):
            issues.append(f"missing field {f}")
    for f in config.NUMERIC_FIELDS:
        if f not in p or p[f] is None:
            issues.append(f"missing field {f}")
        elif not _is_number(p[f]):
            issues.append(f"{f} is NaN or not a number ({p[f]!r})")
    if issues:
        return issues
    if not config.TEMP_MIN_C <= p["temp_c"] <= config.TEMP_MAX_C:
        issues.append(f"temp_c {p['temp_c']} outside {config.TEMP_MIN_C}..{config.TEMP_MAX_C}")
    if not config.VIB_RMS_MIN_G <= p["vib_rms_g"] <= config.VIB_RMS_MAX_G:
        issues.append(f"vib_rms_g {p['vib_rms_g']} outside {config.VIB_RMS_MIN_G}..{config.VIB_RMS_MAX_G}")
    if p["load_t"] < config.LOAD_MIN_T:
        issues.append(f"load_t {p['load_t']} below {config.LOAD_MIN_T}")
    return issues


class SensorChecker:
    """Keeps per-sensor history (in memory) for the stuck and spike checks."""

    def __init__(self):
        self.runs = {}      # sensor_id -> {field: [last_value, count]}
        self.recent = {}    # sensor_id -> {field: deque of accepted values}
        self.pending = {}   # sensor_id -> held spike info

    def check(self, p):
        issues = validate(p)
        if issues:
            return {"action": "error", "issues": issues}
        sid = p["sensor_id"]

        runs = self.runs.setdefault(sid, {})
        stuck = []
        for f in config.STUCK_FIELDS:
            last = runs.get(f)
            runs[f] = [p[f], last[1] + 1] if last and last[0] == p[f] else [p[f], 1]
            if runs[f][1] >= config.STUCK_REPEATS:
                stuck.append(f"stuck sensor: {f} = {p[f]} repeated {runs[f][1]} times in a row")
        if stuck:
            return {"action": "error", "issues": stuck}

        recent = self.recent.setdefault(sid, {f: deque(maxlen=config.SPIKE_WINDOW) for f in config.SPIKE_FIELDS})
        spikes = []
        for f in config.SPIKE_FIELDS:
            hist = sorted(recent[f])
            if len(hist) >= config.SPIKE_MIN_HISTORY:
                n = len(hist)
                med = hist[n // 2] if n % 2 else (hist[n // 2 - 1] + hist[n // 2]) / 2
                if med > 0 and abs(p[f]) > config.SPIKE_RATIO * med:
                    spikes.append(f"{f} {p[f]} > {config.SPIKE_RATIO:g}x median {med:.4g}")

        notes = []
        held = self.pending.pop(sid, None)
        if spikes and not held:
            self.pending[sid] = {"timestamp": p["timestamp"], "issues": spikes}
            return {"action": "hold", "issues": ["possible one-sample spike, held: " + "; ".join(spikes)]}
        if spikes and held:
            notes.append("high reading persisted on the next sample: not a spike, processing it")
        elif held:
            notes.append(f"reading at t={held['timestamp']} ignored as a one-sample spike")
        for f in config.SPIKE_FIELDS:
            recent[f].append(p[f])
        return {"action": "ok", "issues": notes}
