"""Healthy-track vibration baseline, adjusted for speed.

Per section:  vib_rms_g = a + b * speed_cms   (np.polyfit deg=1), std = std of the residuals.
Also stored: plain mean/std per section and one global fit.
A section falls back to plain mean/std with < CALIB_MIN_READINGS readings or a speed spread
under CALIB_MIN_SPEED_SPREAD_CMS. Unknown sections use the global fit.

    python calibrate.py            -> reads data/healthy/*.jsonl, writes models/baseline.json
"""
import json
import math
import time

import numpy as np

import config
import demo_data


def _valid(r):
    try:
        return all(math.isfinite(float(r[k])) for k in ("vib_rms_g", "speed_cms")) and r.get("track_section")
    except (KeyError, TypeError, ValueError):
        return False


def load_healthy(folder=None):
    folder = folder or config.DATA_HEALTHY_DIR
    rows = []
    for path in sorted(folder.glob("*.jsonl")) if folder.exists() else []:
        for line in path.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if line:
                rows.append(json.loads(line))
    return [r for r in rows if _valid(r)]


def _fit(speed, vib):
    b, a = np.polyfit(speed, vib, 1)
    resid = vib - (a + b * speed)
    return float(a), float(b), max(float(np.std(resid)), config.STD_FLOOR)


def build_baseline(rows):
    speed = np.array([float(r["speed_cms"]) for r in rows])
    vib = np.array([float(r["vib_rms_g"]) for r in rows])
    ga, gb, gstd = _fit(speed, vib)
    sections = {}
    for sec in sorted({r["track_section"] for r in rows}):
        m = np.array([r["track_section"] == sec for r in rows])
        s, v = speed[m], vib[m]
        entry = {"n": int(m.sum()),
                 "speed_min": float(s.min()), "speed_max": float(s.max()),
                 "mean": float(v.mean()), "std": max(float(v.std()), config.STD_FLOOR)}
        if entry["n"] >= config.CALIB_MIN_READINGS and s.max() - s.min() >= config.CALIB_MIN_SPEED_SPREAD_CMS:
            entry["a"], entry["b"], entry["resid_std"] = _fit(s, v)
            entry["method"] = "speed_fit"
        else:
            entry["method"] = "plain"
        sections[sec] = entry
    return {
        "created": int(time.time()),
        "simulated_data": any(bool(r.get("simulated")) for r in rows),
        "n_total": len(rows),
        "global": {"a": ga, "b": gb, "std": gstd, "n": len(rows)},
        "sections": sections,
    }


def expected(baseline, section, speed_cms, method=None):
    """(baseline_mean, baseline_std, method_used) for a reading. method='plain' forces plain mean/std."""
    entry = baseline.get("sections", {}).get(section)
    if entry is None:
        g = baseline["global"]
        return g["a"] + g["b"] * speed_cms, g["std"], "global_fit"
    if method == "plain" or entry.get("method") != "speed_fit":
        return entry["mean"], entry["std"], "plain"
    return entry["a"] + entry["b"] * speed_cms, entry["resid_std"], "speed_fit"


def calibrate(folder=None, out_path=None, verbose=True):
    rows = load_healthy(folder)
    if not rows:
        print("WARNING: no healthy runs in data/healthy/*.jsonl -> using a GENERATED DEMO healthy set "
              "(simulated=true). Record real healthy runs and re-run calibrate.py before trusting z-scores.")
        rows = demo_data.healthy_set()
    elif any(r.get("simulated") for r in rows):
        print("WARNING: some healthy readings are marked simulated=true.")
    base = build_baseline(rows)
    out_path = out_path or config.BASELINE_PATH
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(base, indent=2), encoding="utf-8")
    if verbose:
        print(f"baseline from {base['n_total']} readings -> {out_path}")
        print(f"  global: vib = {base['global']['a']:.4f} + {base['global']['b']:.5f}*speed, std {base['global']['std']:.4f}")
        for sec, e in base["sections"].items():
            fit = (f"vib = {e['a']:.4f} + {e['b']:.5f}*speed, resid std {e['resid_std']:.4f}"
                   if e["method"] == "speed_fit" else "plain")
            print(f"  {sec}: n={e['n']:4d} speeds {e['speed_min']:.0f}-{e['speed_max']:.0f} cm/s  "
                  f"mean {e['mean']:.4f} std {e['std']:.4f} | {fit}")
    return base


def load_or_build(path=None):
    path = path or config.BASELINE_PATH
    if path.exists():
        return json.loads(path.read_text(encoding="utf-8"))
    return calibrate(out_path=path)


if __name__ == "__main__":
    calibrate()
