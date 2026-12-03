"""P2.1 Weather-aware warning: tomorrow's max temperature (Open-Meteo, free, no key) run through
the thermal + stress rules for each section.

forecast_risk(sections) -> {section: {"date","max_temp_c","predicted_status","buckling_risk"} or None}
One request covers every section; results are cached for WEATHER_CACHE_S. Offline -> None.
"""
import time

import config
import rules

_cache = {"at": 0.0, "key": None, "data": None}


def fetch_tomorrow_max(points, timeout=None):
    """points: [(lat, lon), ...] -> [(date, max_temp_c), ...] for tomorrow, or None if offline."""
    import requests
    params = {"latitude": ",".join(f"{la:.4f}" for la, _ in points),
              "longitude": ",".join(f"{lo:.4f}" for _, lo in points),
              "daily": "temperature_2m_max", "timezone": "auto", "forecast_days": 2}
    try:
        r = requests.get(config.WEATHER_URL, params=params, timeout=timeout or config.WEATHER_TIMEOUT_S)
        r.raise_for_status()
        data = r.json()
    except Exception as e:
        print(f"[weather] forecast unavailable: {e.__class__.__name__}: {e}")
        return None
    data = data if isinstance(data, list) else [data]
    out = []
    for d in data:
        daily = d.get("daily") or {}
        dates, temps = daily.get("time") or [], daily.get("temperature_2m_max") or []
        out.append((dates[1], temps[1]) if len(dates) > 1 and len(temps) > 1 and temps[1] is not None else None)
    return out


def risk_for(max_air_c, load_t, date=None):
    """Thermal + stress rules for a forecast temperature (vibration is unknown, so it is left out)."""
    rail_c = max_air_c + config.FORECAST_RAIL_OFFSET_C
    _, _, total, buckling = rules.stress(load_t, rail_c)
    return {"date": date, "max_temp_c": round(max_air_c, 1), "rail_temp_c": round(rail_c, 1),
            "predicted_status": rules.worst(rules.temp_status(rail_c), rules.stress_status(total)),
            "buckling_risk": round(buckling, 3)}


def forecast_risk(sections, fetch=fetch_tomorrow_max, now=None):
    """sections: {name: {"lat", "lon", "load_t"}}. Never raises."""
    if not config.ENABLE_WEATHER:
        return {}
    try:
        names = sorted(sections)
        key = tuple((n, round(sections[n]["lat"], 3), round(sections[n]["lon"], 3), sections[n].get("load_t"))
                    for n in names)
        now = time.time() if now is None else now
        if _cache["key"] == key and now - _cache["at"] < config.WEATHER_CACHE_S:
            return _cache["data"]
        temps = fetch([(sections[n]["lat"], sections[n]["lon"]) for n in names])
        if temps is None:                       # offline: null, and try again next time
            return {n: None for n in names}
        data = {n: (risk_for(t[1], sections[n].get("load_t") or config.FORECAST_DEFAULT_LOAD_T, t[0]) if t else None)
                for n, t in zip(names, temps)}
        _cache.update(at=now, key=key, data=data)
        return data
    except Exception as e:
        print(f"[weather] skipped: {e}")
        return {n: None for n in sections}


if __name__ == "__main__":
    import json
    import location
    secs = {}
    for name, s in config.SECTIONS.items():
        loc = location.locate({"track_section": name, "pos_m": (s["start_m"] + s["end_m"]) / 2})
        secs[name] = {"lat": loc["lat"], "lon": loc["lon"], "load_t": config.FORECAST_DEFAULT_LOAD_T}
    print(json.dumps(forecast_risk(secs), indent=1))
