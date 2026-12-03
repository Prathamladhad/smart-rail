"""Threshold rules: per-parameter status, fault types and the 0-100 health score.

Pure functions, no state: the checker, the tests and the what-if endpoint all call evaluate().
No machine learning here: every status comes from the limits in config.py.
"""
import config
import calibrate

RANK = {"normal": 0, "suspicious": 1, "threat": 2}


def worst(*statuses):
    return max(statuses, key=lambda s: RANK[s])


def clamp(x, lo=0.0, hi=1.0):
    return max(lo, min(hi, x))


# ---------------------------------------------------------------- per-parameter status
# susp_scale (P2.4 crew feedback) moves only the SUSPICIOUS limits, never the threat limits.
def temp_status(temp_c, susp_scale=1.0):
    if temp_c < min(config.TEMP_SUSPICIOUS_C * susp_scale, config.TEMP_THREAT_C):
        return "normal"
    if temp_c < config.TEMP_THREAT_C:
        return "suspicious"
    return "threat"


def vib_status(z, susp_scale=1.0):
    if z < min(config.Z_SUSPICIOUS * susp_scale, config.Z_THREAT):
        return "normal"
    if z <= config.Z_THREAT:
        return "suspicious"
    return "threat"


def stress_status(total_mpa, susp_scale=1.0):
    if total_mpa < min(config.STRESS_SUSPICIOUS_MPA * susp_scale, config.STRESS_THREAT_MPA):
        return "normal"
    if total_mpa <= config.STRESS_THREAT_MPA:
        return "suspicious"
    return "threat"


# ---------------------------------------------------------------- physics
def thermal(temp_c):
    dT = temp_c - config.T_NEUTRAL_C
    effect = "thermal_expansion" if dT > 0 else "thermal_contraction" if dT < 0 else "neutral"
    strain_ue = config.STEEL_ALPHA_PER_C * dT * 1e6
    stress_mpa = config.STEEL_E_MPA * config.STEEL_ALPHA_PER_C * dT   # ~2.3 MPa per deg C
    return dT, effect, strain_ue, stress_mpa


def stress(load_t, temp_c):
    load_mpa = load_t * 1000.0 * config.G_MS2 / config.RAIL_AREA_MM2
    _, _, _, thermal_mpa = thermal(temp_c)
    total = load_mpa + abs(thermal_mpa)
    buckling = clamp(max(thermal_mpa, 0.0) / config.BUCKLE_LIMIT_MPA)
    return load_mpa, thermal_mpa, total, buckling


def health_score(z, temp_c, total_mpa, status):
    vib_sev = clamp(z / config.VIB_SEV_Z)
    temp_sev = clamp((temp_c - config.TEMP_SEV_BASE_C) / config.TEMP_SEV_SPAN_C)
    stress_sev = clamp(total_mpa / config.STRESS_SEV_MPA)
    h = round(100 - 100 * (config.W_VIB * vib_sev + config.W_STRESS * stress_sev + config.W_TEMP * temp_sev))
    if status == "threat":
        h = min(h, config.HEALTH_CAP_THREAT)
    elif status == "suspicious":
        h = min(h, config.HEALTH_CAP_SUSPICIOUS)
    return int(h)


# ---------------------------------------------------------------- faults
def faults_for(p, t_stat, v_stat, s_stat, crest):
    """Returns [(fault, severity)] sorted most severe first (ties broken by FAULT_PRIORITY)."""
    out = {}

    def add(name, sev):
        if name not in out or RANK[sev] > RANK[out[name]]:
            out[name] = sev

    if v_stat != "normal":
        if p["kurtosis"] > config.KURTOSIS_CRACK or crest > config.CREST_CRACK:
            add("rail_crack", v_stat)
        else:
            add("rail_wear", v_stat)
    if abs(p["lateral_x"]) > config.LATERAL_LIMIT_G:
        add("misalignment", "suspicious")

    dT, effect, _, thermal_mpa = thermal(p["temp_c"])
    _, _, _, buckling = stress(p["load_t"], p["temp_c"])
    thermal_driven = abs(thermal_mpa) >= config.THERMAL_FAULT_STRESS_MPA
    if (t_stat != "normal" or thermal_driven) and effect != "neutral":
        sev = t_stat if t_stat != "normal" else s_stat
        add(effect, sev if sev != "normal" else "suspicious")
        if buckling > config.BUCKLING_FAULT_RISK:
            add("buckling_risk", worst(t_stat, s_stat, "suspicious"))

    if s_stat == "suspicious":
        add("load_change", "suspicious")
    elif s_stat == "threat":
        add("track_distortion", "threat")

    prio = {f: i for i, f in enumerate(config.FAULT_PRIORITY)}
    return sorted(out.items(), key=lambda kv: (-RANK[kv[1]], prio.get(kv[0], 99)))


# ---------------------------------------------------------------- everything for one packet
def evaluate(p, baseline, baseline_method=None, susp_scale=1.0):
    """Apply all threshold rules to one (already sensor-checked) packet."""
    temp_c = float(p["temp_c"])
    dT, effect, strain_ue, _ = thermal(temp_c)
    t_stat = temp_status(temp_c, susp_scale)
    flags = ["sensor_check"] if temp_c > config.TEMP_SENSOR_CHECK_C else []

    mean, std, method = calibrate.expected(baseline, p["track_section"], float(p["speed_cms"]), baseline_method)
    z = (float(p["vib_rms_g"]) - mean) / std
    v_stat = vib_status(z, susp_scale)
    rms = float(p["vib_rms_g"])
    crest = float(p["vib_peak_g"]) / rms if rms > 0 else 0.0

    load_mpa, thermal_mpa, total, buckling = stress(float(p["load_t"]), temp_c)
    s_stat = stress_status(total, susp_scale)

    status = worst(t_stat, v_stat, s_stat)
    faults = faults_for(p, t_stat, v_stat, s_stat, crest)
    stress_effect = ("compression: rail wants to expand" if thermal_mpa > 0 else
                     "tension: rail wants to contract" if thermal_mpa < 0 else "load only")
    return {
        "status": status,
        "health_score": health_score(z, temp_c, total, status),
        "parameters": {
            "temperature": {"value_c": temp_c, "status": t_stat, "delta_c": round(dT, 2),
                            "effect": effect, "thermal_strain_ue": round(strain_ue, 1)},
            "vibration": {"rms_g": rms, "peak_g": float(p["vib_peak_g"]), "kurtosis": float(p["kurtosis"]),
                          "crest": round(crest, 2), "speed_cms": float(p["speed_cms"]), "z_score": round(z, 2),
                          "baseline_mean": round(mean, 4), "baseline_std": round(std, 4),
                          "baseline_method": method, "status": v_stat},
            "stress": {"load_mpa": round(load_mpa, 2), "thermal_mpa": round(thermal_mpa, 2),
                       "total_mpa": round(total, 2), "buckling_risk": round(buckling, 3),
                       "status": s_stat, "effect": stress_effect},
        },
        "faults": [f for f, _ in faults],
        "fault_severity": dict(faults),
        "primary_fault": faults[0][0] if faults else "none",
        "flags": flags,
    }
