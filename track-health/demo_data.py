"""Synthetic readings for the demo (all marked simulated=true).

One simple model is shared by calibrate.py (healthy demo set) and simulate_passes.py,
so the speed effect in the demo is the same everywhere:
    vib_rms_g = SECTION_BASE_G + VIB_PER_CMS * speed_cms + noise
"""
import numpy as np

import config

SECTION_BASE_G = {"S01": 0.050, "S02": 0.065, "S03": 0.055, "S04": 0.070,
                  "S05": 0.080, "S06": 0.060, "S07": 0.050, "S08": 0.058}
VIB_PER_CMS = 0.0035     # extra rms g per cm/s of speed
VIB_NOISE_G = 0.012
SAMPLE_HZ = 20.0
LOAD_T = 0.006           # demo cart load (see README: the sample packet's 0.0094 t already reads "suspicious")
HEALTHY_SPEEDS = [20.0, 30.0, 40.0, 50.0]


def section_at(pos_m):
    for name, s in config.SECTIONS.items():
        if s["start_m"] <= pos_m < s["end_m"]:
            return name
    return list(config.SECTIONS)[-1]


def track_length():
    return max(s["end_m"] for s in config.SECTIONS.values())


def healthy_reading(rng, t, pos_m, speed_cms, temp_c=27.5, sensor_id="N01"):
    sec = section_at(pos_m)
    rms = SECTION_BASE_G[sec] + VIB_PER_CMS * speed_cms + rng.normal(0, VIB_NOISE_G)
    rms = max(rms, 0.005)
    return {
        "sensor_id": sensor_id,
        "timestamp": round(t, 3),
        "track_section": sec,
        "vib_rms_g": round(rms, 4),
        "vib_peak_g": round(rms * rng.uniform(2.8, 3.6), 4),
        "kurtosis": round(rng.normal(3.0, 0.25), 3),
        "lateral_x": round(rng.normal(0.0, 0.015), 4),
        "temp_c": round(temp_c + rng.normal(0, 0.2), 2),
        "load_t": round(LOAD_T + rng.normal(0, 0.0002), 5),
        "pos_m": round(pos_m, 4),
        "speed_cms": round(speed_cms, 2),
        "simulated": True,
    }


def lap(rng, t0, speed_cms, speed_jitter=2.0):
    """Positions/times/speeds for one lap of the track at ~speed_cms, sampled at SAMPLE_HZ."""
    out, t, pos = [], t0, 0.0
    length = track_length()
    while pos < length:
        v = max(5.0, speed_cms + rng.normal(0, speed_jitter))
        out.append((t, pos, v))
        t += 1.0 / SAMPLE_HZ
        pos += v / 100.0 / SAMPLE_HZ
    return out, t


def healthy_set(seed=1, laps_per_speed=3):
    """Demo healthy runs over several speeds, all sections."""
    rng = np.random.default_rng(seed)
    rows, t = [], 1733200000.0
    for speed in HEALTHY_SPEEDS:
        for _ in range(laps_per_speed):
            pts, t = lap(rng, t, speed)
            rows += [healthy_reading(rng, ti, p, v) for ti, p, v in pts]
            t += 30.0
    return rows
