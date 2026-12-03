"""Display rule for explanations, enforced in the backend (the dashboard enforces it again).

    normal / sensor_error -> None
    suspicious            -> {"cause", "sources"} ONLY
    threat                -> cause, solution, alert (Qwen / knowledge base)
                             + tools, techniques, steps, crew_size, time_hours, cost_inr,
                               speed_restriction_kmph, safety (ONLY from rag/repair_catalog.json)
                             + sources, and alert_hi (Hindi) when available
cost_inr is always a {min, max} range, scaled by severity:
    health 20..40 -> lower half of the catalog range, health < 20 -> upper half.
"""
import json

import config

CATALOG_PATH = config.RAG_DIR / "repair_catalog.json"
SUSPICIOUS_KEYS = ("cause", "sources")
CATALOG_KEYS = ("tools", "techniques", "steps", "crew_size", "time_hours", "cost_inr",
                "speed_restriction_kmph", "safety")
THREAT_KEYS = ("cause", "solution", "alert") + CATALOG_KEYS + ("sources",)
_catalog = None


def catalog():
    global _catalog
    if _catalog is None:
        _catalog = json.loads(CATALOG_PATH.read_text(encoding="utf-8"))
    return _catalog


def cost_range(cost, health):
    """Half of the catalog range picked by severity. Always a range (min <= max), never one number."""
    lo, hi = int(cost["min"]), int(cost["max"])
    mid = int(round((lo + hi) / 2 / 100.0) * 100)
    if health is not None and health < 20:
        return {"min": mid, "max": hi, "currency": "INR", "basis": "health < 20: upper half of the estimate"}
    return {"min": lo, "max": mid, "currency": "INR", "basis": "health 20-40: lower half of the estimate"}


def catalog_entry(fault):
    cat = catalog()
    return cat.get(fault) or cat.get("track_distortion")


def shape(result, expl):
    """Apply the display rule to one explanation. Never raises."""
    status = result.get("status")
    if status not in ("suspicious", "threat") or expl is None:
        return None
    expl = expl or {}
    sources = expl.get("sources") or []
    if status == "suspicious":
        return {"cause": expl.get("cause"), "sources": sources}
    entry = catalog_entry(result.get("primary_fault"))
    out = {"cause": expl.get("cause"), "solution": expl.get("solution"), "alert": expl.get("alert")}
    for k in CATALOG_KEYS:
        out[k] = entry[k]
    out["cost_inr"] = cost_range(entry["cost_inr"], result.get("health_score"))
    out["cost_note"] = catalog().get("_note")
    out["sources"] = sources + [{"source": "repair_catalog.json", "section": result.get("primary_fault"),
                                 "score": None}]
    out["reference"] = entry.get("reference")
    if expl.get("alert_hi"):
        out["alert_hi"] = expl["alert_hi"]
    if expl.get("generator"):
        out["generator"] = expl["generator"]
    return out
