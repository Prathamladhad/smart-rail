import config
import weather

SECS = {"S03": {"lat": 12.31, "lon": 76.61, "load_t": 0.0}, "S05": {"lat": 12.32, "lon": 76.62, "load_t": 0.006}}


def setup_function():
    weather._cache.update(at=0.0, key=None, data=None)


def test_forecast_through_rules():
    calls = []

    def fake(points):
        calls.append(points)
        return [("2026-12-04", 31.0), ("2026-12-04", 40.0)]
    out = weather.forecast_risk(SECS, fetch=fake, now=1000)
    assert out["S03"] == {"date": "2026-12-04", "max_temp_c": 31.0, "rail_temp_c": 31.0,
                          "predicted_status": "normal", "buckling_risk": 0.153}
    assert out["S05"]["predicted_status"] == "suspicious"       # 40 C: 29.4 load + 29.9 thermal = 59.3 MPa
    assert out["S05"]["buckling_risk"] == 0.498
    weather.forecast_risk(SECS, fetch=fake, now=1000 + config.WEATHER_CACHE_S - 1)
    assert len(calls) == 1                                        # cached for 1 h
    weather.forecast_risk(SECS, fetch=fake, now=1000 + config.WEATHER_CACHE_S + 1)
    assert len(calls) == 2


def test_offline_gives_null():
    assert weather.forecast_risk(SECS, fetch=lambda pts: None) == {"S03": None, "S05": None}


def test_switched_off(monkeypatch):
    monkeypatch.setattr(config, "ENABLE_WEATHER", False)
    assert weather.forecast_risk(SECS, fetch=lambda pts: 1 / 0) == {}
