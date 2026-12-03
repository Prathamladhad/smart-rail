"""Where on the line a reading is: section, chainage, lat/lon, landmark and 2 cm defect bin."""
import math

import numpy as np

import config


def defect_bin(pos_m):
    """round(pos_m / POS_BIN_M), with halves always rounded up (Python's round() goes to even)."""
    return int(math.floor(pos_m / config.POS_BIN_M + 0.5 + 1e-9))


def chainage_km(pos_m):
    return round(config.BASE_CHAINAGE_KM + pos_m * config.MODEL_TO_REAL_KM_PER_M, 3)


def route_latlon(pos_m, route=None):
    """Linear interpolation along ROUTE_POINTS by pos_m (clamped at both ends)."""
    pts = sorted(route or config.ROUTE_POINTS, key=lambda p: p["pos_m"])
    xs = [p["pos_m"] for p in pts]
    lat = float(np.interp(pos_m, xs, [p["lat"] for p in pts]))
    lon = float(np.interp(pos_m, xs, [p["lon"] for p in pts]))
    return round(lat, 6), round(lon, 6)


def _number(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)


def locate(packet):
    section = packet.get("track_section")
    pos = packet.get("pos_m")
    if not _number(pos):
        return {"track_section": section, "pos_m": None, "chainage_km": None, "lat": None,
                "lon": None, "landmark": config.SECTIONS.get(section, {}).get("landmark"),
                "defect_bin": None}
    if _number(packet.get("gps_lat")) and _number(packet.get("gps_lon")):
        lat, lon = float(packet["gps_lat"]), float(packet["gps_lon"])
    else:
        lat, lon = route_latlon(pos)
    return {
        "track_section": section,
        "pos_m": pos,
        "chainage_km": chainage_km(pos),
        "lat": lat,
        "lon": lon,
        "landmark": config.SECTIONS.get(section, {}).get("landmark", "unknown"),
        "defect_bin": defect_bin(pos),
    }


def locate_bin(section, bin_no):
    """Location of the centre of a defect bin (used by GET /defects)."""
    loc = locate({"track_section": section, "pos_m": round(bin_no * config.POS_BIN_M, 4)})
    loc["defect_bin"] = bin_no
    return loc
