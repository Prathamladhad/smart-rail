"""P2.6 Estimate the radio bytes saved by event-triggered transmission, from outputs/history.jsonl.

Full rate      : every reading sent as one JSON packet.
Event-triggered: while normal, one 1 Hz summary packet per second; around an abnormal reading,
                 every reading at full rate from PRE_S before it (ring buffer) to POST_S after it.

    python estimate_tx.py [path/to/history.jsonl]
    python estimate_tx.py --with-healthy-demo     (also a quiet-track history from the demo healthy runs)
Uses outputs/history.jsonl if it has >= 100 readings, else outputs/sim/history.jsonl.
"""
import json
import math
import sys
from pathlib import Path

import config

PRE_S, POST_S = 1.0, 2.0


def packet_of(r):
    """Rebuild the raw ESP32 packet from a status record."""
    v, t, s = r["parameters"]["vibration"], r["parameters"]["temperature"], r["parameters"]["stress"]
    load_t = s["load_mpa"] * config.RAIL_AREA_MM2 / (1000 * config.G_MS2)
    return {"sensor_id": r["sensor_id"], "timestamp": r["timestamp"], "track_section": r["location"]["track_section"],
            "vib_rms_g": v["rms_g"], "vib_peak_g": v["peak_g"], "kurtosis": v["kurtosis"], "lateral_x": 0.0,
            "temp_c": t["value_c"], "load_t": round(load_t, 5), "pos_m": r["location"]["pos_m"],
            "speed_cms": v["speed_cms"], "simulated": r["simulated"]}


def summary_of(pkts):
    return {"sensor_id": pkts[0]["sensor_id"], "t0": pkts[0]["timestamp"], "t1": pkts[-1]["timestamp"],
            "track_section": pkts[-1]["track_section"], "n": len(pkts),
            "vib_rms_max": max(p["vib_rms_g"] for p in pkts), "vib_peak_max": max(p["vib_peak_g"] for p in pkts),
            "kurtosis_max": max(p["kurtosis"] for p in pkts), "lateral_max": max(abs(p["lateral_x"]) for p in pkts),
            "temp_c": round(sum(p["temp_c"] for p in pkts) / len(pkts), 2), "load_max": max(p["load_t"] for p in pkts),
            "pos0": pkts[0]["pos_m"], "pos1": pkts[-1]["pos_m"],
            "speed_cms": round(sum(p["speed_cms"] for p in pkts) / len(pkts), 1), "summary": True}


def size(obj):
    return len(json.dumps(obj, separators=(",", ":")).encode())


def estimate(path, pre_s=PRE_S, post_s=POST_S):
    recs = [json.loads(line) for line in Path(path).read_text(encoding="utf-8").splitlines() if line.strip()]
    recs = [r for r in recs if r.get("type", "status") == "status" and r.get("parameters")]
    recs.sort(key=lambda r: r["timestamp"])
    pkts = [packet_of(r) for r in recs]
    abn_t = [r["timestamp"] for r in recs if r["status"] in ("suspicious", "threat")]
    full_bytes = sum(size(p) for p in pkts)

    j, full_mode = 0, []
    for p in pkts:                       # is this reading inside a full-rate window?
        t = p["timestamp"]
        while j < len(abn_t) and abn_t[j] < t - post_s:
            j += 1
        full_mode.append(j < len(abn_t) and abn_t[j] <= t + pre_s)

    ev_bytes, n_full, n_summ, bucket = 0, 0, 0, []
    for p, full in zip(pkts, full_mode):
        if full:
            ev_bytes += size(p)
            n_full += 1
            continue
        if bucket and math.floor(p["timestamp"]) != math.floor(bucket[0]["timestamp"]):
            ev_bytes += size(summary_of(bucket))
            n_summ += 1
            bucket = []
        bucket.append(p)
    if bucket:
        ev_bytes += size(summary_of(bucket))
        n_summ += 1

    span = recs[-1]["timestamp"] - recs[0]["timestamp"] if len(recs) > 1 else 0
    dts = sorted(b["timestamp"] - a["timestamp"] for a, b in zip(recs, recs[1:]) if 0 < b["timestamp"] - a["timestamp"] < 1)
    rate = 1 / dts[len(dts) // 2] if dts else None
    return {"source": str(path), "pre_s": pre_s, "post_s": post_s, "readings": len(recs), "abnormal": len(abn_t),
            "sample_hz": round(rate, 1) if rate else None,
            "full_bytes": full_bytes, "event_bytes": ev_bytes, "full_rate_packets": n_full, "summary_packets": n_summ,
            "avg_packet_bytes": round(full_bytes / len(recs)), "avg_summary_bytes":
                round((ev_bytes - sum(size(p) for p, f in zip(pkts, full_mode) if f)) / n_summ) if n_summ else 0,
            "saved_pct": round(100 * (1 - ev_bytes / full_bytes), 1), "span_s": span}


def pick_history():
    main = config.OUTPUT_DIR / "history.jsonl"
    if main.exists() and sum(1 for _ in open(main, encoding="utf-8")) >= 100:
        return main
    return config.OUTPUT_DIR / "sim" / "history.jsonl"


def healthy_demo_history():
    """History of the demo healthy runs (a quiet track), written to outputs/healthy_demo/history.jsonl."""
    import shutil
    import tempfile
    import demo_data
    from checker import Checker
    out = config.OUTPUT_DIR / "healthy_demo"
    shutil.rmtree(out, ignore_errors=True)
    chk = Checker(state_dir=Path(tempfile.mkdtemp()), out_dir=out, autosave=False)
    for p in demo_data.healthy_set(seed=99, laps_per_speed=1):
        chk.check(p, explain=False)
    return out / "history.jsonl"


def table(path):
    rows = [estimate(path, pre, post) for pre, post in ((0.0, 0.0), (0.25, 0.5), (PRE_S, POST_S))]
    r0 = rows[0]
    print(f"\n{path}\n{r0['readings']} readings at {r0['sample_hz']} Hz, {r0['abnormal']} abnormal "
          f"({100 * r0['abnormal'] / r0['readings']:.1f}%), avg packet {r0['avg_packet_bytes']} B")
    print("full-rate window (before/after abnormal) | full-rate bytes | event bytes | saved")
    for r in rows:
        print(f"  -{r['pre_s']:<4} s / +{r['post_s']:<4} s"
              f"                    | {r['full_bytes']:>9,} | {r['event_bytes']:>9,} | {r['saved_pct']:5.1f}%")
    return rows


if __name__ == "__main__":
    if len(sys.argv) > 1 and sys.argv[1] != "--with-healthy-demo":
        table(sys.argv[1])
    else:
        table(pick_history())
        if "--with-healthy-demo" in sys.argv:
            table(healthy_demo_history())
