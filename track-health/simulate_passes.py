"""Demo: 10 passes over S01-S08 at mixed speeds, with noise.

 - a crack at a FIXED pos_m in S05 that grows every pass
 - random one-off vibration bumps elsewhere (track noise) and one sensor glitch (12x spike) per pass
 - S03 slowly heating up

Prints a per-pass table, then the three slide numbers:
 (a) false alarms without vs with the repeated-pass rule
 (b) z-score false alarms, plain mean/std vs speed-adjusted baseline
 (c) predicted vs actual pass when S05 reached threat

    python simulate_passes.py [--seed 7] [--export]
--export also writes the slide numbers to outputs/novelty.json (GET /novelty, shown on the dashboard).
Uses its own state/sim and outputs/sim folders, so the live state is not touched.
"""
import argparse
import json
import math
import shutil

import numpy as np

import calibrate
import config
import demo_data
import location
import rules
from checker import Checker

PASS_SPEEDS = [25, 40, 55, 30, 65, 45, 35, 60, 50, 70]   # cm/s; 60-70 is above the healthy runs (15-56)
PASS_INTERVAL_S = 600.0                                  # one pass every 10 min
CRACK_SECTION, CRACK_POS = "S05", 0.66
CRACK_ZONE_M = 0.04                                      # readings this close to the crack are "real"
CRACK_START, CRACK_GROWTH = 0.4, 0.3                     # extra vibration at the crack, x noise std, per pass
BUMP_SIZE = (2.2, 3.6)                                   # one-off bumps, x noise std


def crack_severity(k):
    """Extra vibration at the crack, in units of the healthy noise std, on pass k (1-based)."""
    return CRACK_START + CRACK_GROWTH * (k - 1)


def crack_gain(d):
    d = abs(d)
    return 1.0 if d <= 0.02 else math.exp(-((d - 0.02) / 0.01) ** 2)


def s03_temp(k):
    return 28.0 + 2.2 * (k - 1)


def make_pass(rng, k, t0):
    pts, t_end = demo_data.lap(rng, t0, PASS_SPEEDS[k - 1])
    rows = []
    for t, pos, v in pts:
        sec = demo_data.section_at(pos)
        temp = s03_temp(k) if sec == "S03" else 27.5 + 0.2 * rng.normal()
        r = demo_data.healthy_reading(rng, t, pos, v, temp_c=temp)
        tag = "healthy"
        d = pos - CRACK_POS
        if abs(d) <= CRACK_ZONE_M:
            g = crack_gain(d) * crack_severity(k)
            r["vib_rms_g"] = round(r["vib_rms_g"] + g * demo_data.VIB_NOISE_G, 4)
            r["kurtosis"] = round(3.0 + 0.8 * g + rng.normal(0, 0.2), 3)
            r["vib_peak_g"] = round(r["vib_rms_g"] * (3.2 + 0.6 * g), 4)
            tag = "crack"
        rows.append([r, tag])
    far = [i for i, (r, _) in enumerate(rows) if r["track_section"] != CRACK_SECTION]   # bumps go "elsewhere"
    picks = rng.choice(far, size=4, replace=False)
    for i in picks[:3]:                                    # one-off track bumps (z ~ 2.2-3.6)
        r = rows[i][0]
        r["vib_rms_g"] = round(r["vib_rms_g"] + rng.uniform(*BUMP_SIZE) * demo_data.VIB_NOISE_G, 4)
        r["kurtosis"] = round(rng.uniform(3.0, 6.0), 3)
        rows[i][1] = "bump"
    r = rows[picks[3]][0]                                  # sensor glitch: 12x one sample
    r["vib_rms_g"] = round(r["vib_rms_g"] * 12, 4)
    rows[picks[3]][1] = "glitch"
    return rows


def is_real(res, tag):
    if tag == "crack":
        return True
    p = res.get("parameters")
    sec = res["location"]["track_section"]
    return bool(p and sec == "S03" and (p["temperature"]["status"] != "normal" or p["stress"]["status"] != "normal"))


def main(seed=7, passes=10):
    rng = np.random.default_rng(seed)
    baseline = calibrate.load_or_build()
    state_dir, out_dir = config.STATE_DIR / "sim", config.OUTPUT_DIR / "sim"
    shutil.rmtree(state_dir, ignore_errors=True)
    shutil.rmtree(out_dir, ignore_errors=True)
    chk = Checker(state_dir=state_dir, out_dir=out_dir, baseline=baseline, autosave=False)

    fa_no_rule, fa_rule, fa_rule_threat = set(), set(), set()
    plain = {"fa": 0, "crack_hit": 0}
    speed = {"fa": 0, "crack_hit": 0}
    n_healthy = n_crack = glitches_ignored = 0
    actual_threat_pass = crack_alert_no_rule = crack_alert_rule = None
    predicted = None
    table = []
    t0 = 1733240000.0
    for k in range(1, passes + 1):
        rows = make_pass(rng, k, t0 + (k - 1) * PASS_INTERVAL_S)
        crack_z, s05_status, s05_alert, s05_conf = -9.0, "normal", False, False
        pass_fa_nr, pass_fa_r = set(), set()
        for pkt, tag in rows:
            res = chk.check(pkt, explain=False)
            if res["sensor_check"].get("held"):
                continue
            if tag == "glitch":
                continue
            if any("ignored as a one-sample spike" in i for i in res["sensor_check"]["issues"]):
                glitches_ignored += 1
            sec, pos = pkt["track_section"], pkt["pos_m"]
            key = (sec, location.defect_bin(pos), k)
            abnormal = res["status"] in ("suspicious", "threat")
            real = is_real(res, tag)
            if abnormal and not real:
                pass_fa_nr.add(key)
            if res["alert"] and not real:
                pass_fa_r.add(key)
                if res["status"] == "threat":
                    fa_rule_threat.add(key)
            # (b) plain vs speed-adjusted z on the same reading
            for name, acc in (("plain", plain), ("speed_fit", speed)):
                mean, std, _ = calibrate.expected(baseline, sec, pkt["speed_cms"], "plain" if name == "plain" else None)
                flagged = rules.vib_status((pkt["vib_rms_g"] - mean) / std) != "normal"
                if tag == "healthy" and not (sec == "S03" and real):
                    acc["fa"] += flagged
                if tag == "crack" and abs(pos - CRACK_POS) <= 0.02:
                    acc["crack_hit"] += flagged
            n_healthy += tag == "healthy"
            n_crack += tag == "crack" and abs(pos - CRACK_POS) <= 0.02
            if tag == "crack":
                v = res["parameters"]["vibration"]
                if v["z_score"] > crack_z:
                    crack_z = v["z_score"]
                if rules.RANK[res["status"]] > rules.RANK[s05_status]:
                    s05_status = res["status"]
                s05_alert |= res["alert"]
                s05_conf |= res["confirmed"]
                if abnormal and crack_alert_no_rule is None:
                    crack_alert_no_rule = k
                if res["alert"] and crack_alert_rule is None:
                    crack_alert_rule = k
                if res["status"] == "threat" and actual_threat_pass is None:
                    actual_threat_pass = k
        fa_no_rule |= pass_fa_nr
        fa_rule |= pass_fa_r
        pred = chk.predictor.get("S05")
        s03 = chk.sections.get("S03", {})
        if predicted is None and pred["passes_to_threat"] and (actual_threat_pass is None or actual_threat_pass > k):
            predicted = {"made_at_pass": k, "pass": k + pred["passes_to_threat"], "text": pred["eta_threat_text"]}
        h05 = chk.predictor.points["S05"][-1][2]
        table.append((k, PASS_SPEEDS[k - 1], crack_z, s05_status, s05_conf, s05_alert, h05,
                      pred["eta_threat_text"], s03_temp(k), s03.get("status", "-"), len(pass_fa_nr), len(pass_fa_r)))
    chk.save()

    print("\npass speed | S05 crack: max z  status      conf  alert health  prediction                       "
          "| S03 temp status     | false alarms no-rule / rule")
    for (k, sp, z, st, cf, al, h, pt, t3, st3, a, b) in table:
        print(f"{k:4d} {sp:5d} |          {z:6.2f}  {st:<10}  {str(cf):<5} {str(al):<5} {h:5d}   {pt:<32} "
              f"| {t3:5.1f} {st3:<10} | {a:3d} / {b:3d}")

    print("\n=== slide numbers ===")
    print(f"(a) false alarms (distinct section/2cm-bin/pass, excluding the real crack and S03 heat): "
          f"{len(fa_no_rule)} without the repeated-pass rule -> {len(fa_rule)} with it")
    print(f"    of those {len(fa_rule)}: {len(fa_rule_threat)} are single threat readings (z > 3, alert at once by design), "
          f"{len(fa_rule) - len(fa_rule_threat)} are suspicious flags confirmed by chance on 2 of 3 passes")
    print(f"    (bumps: 3 per pass, +{BUMP_SIZE[0]}..{BUMP_SIZE[1]} noise-std on vib_rms_g)")
    print(f"    crack first alerted on pass {crack_alert_no_rule} without the rule, pass {crack_alert_rule} with it; "
          f"{glitches_ignored} sensor glitches ignored by the spike check")
    print(f"(b) healthy readings with z >= 2: plain mean/std {plain['fa']} of {n_healthy} "
          f"({100 * plain['fa'] / n_healthy:.1f}%) vs speed-adjusted {speed['fa']} ({100 * speed['fa'] / n_healthy:.1f}%)")
    print(f"    readings on the crack (within 2 cm) flagged: plain {plain['crack_hit']} of {n_crack} vs speed-adjusted "
          f"{speed['crack_hit']} of {n_crack}")
    if predicted:
        print(f"(c) at pass {predicted['made_at_pass']} the trend predicted S05 threat at pass {predicted['pass']} "
              f"({predicted['text']}); actual: pass {actual_threat_pass}")
    else:
        print(f"(c) no prediction was available before S05 reached threat (actual: pass {actual_threat_pass}); "
              f"a trend needs {config.PRED_MIN_POINTS} passes")
    return {"fa_no_rule": len(fa_no_rule), "fa_rule": len(fa_rule), "fa_rule_threat": len(fa_rule_threat),
            "plain_fa": plain["fa"], "speed_fa": speed["fa"], "n_healthy": n_healthy,
            "predicted": predicted, "actual_threat_pass": actual_threat_pass, "seed": seed, "passes": passes}


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--seed", type=int, default=7)
    ap.add_argument("--export", action="store_true", help="write outputs/novelty.json for GET /novelty")
    args = ap.parse_args()
    numbers = main(args.seed)
    if args.export:
        config.OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
        path = config.OUTPUT_DIR / "novelty.json"
        path.write_text(json.dumps(numbers, indent=2, default=str), encoding="utf-8")
        print(f"\nwrote {path}")
