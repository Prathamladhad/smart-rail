import pytest

from predict_failure import Predictor, predict


def series(healths, dt=600.0):
    return [[1733240000 + i * dt, i + 1, h] for i, h in enumerate(healths)]


def test_falling_health_gives_eta():
    out = predict(series([90, 85, 80, 75, 70]))         # -5 per 600 s, now 70 -> 30 to go
    assert out["eta_threat_s"] == 3600
    assert out["passes_to_threat"] == 6
    assert out["trend_per_hour"] == pytest.approx(-30.0)
    assert out["r2"] == pytest.approx(1.0)
    assert "about 1.0 h" in out["eta_threat_text"] and "about 6 passes" in out["eta_threat_text"]


def test_flat_series_gives_null():
    out = predict(series([80, 80, 80, 80, 80, 80]))
    assert out["eta_threat_s"] is None and out["eta_threat_text"] == "stable"


def test_rising_series_is_stable():
    assert predict(series([60, 65, 70, 75, 80]))["eta_threat_s"] is None


def test_too_few_points_or_noisy():
    assert predict(series([90, 80, 70, 60]))["eta_threat_text"] == "not enough data"
    noisy = predict(series([90, 50, 88, 52, 85, 55, 80]))
    assert noisy["eta_threat_s"] is None and noisy["r2"] < 0.5


def test_predictor_keeps_worst_health_per_pass(tmp_path):
    p = Predictor(tmp_path)
    p.update("S05", 0, 1, 90)
    p.update("S05", 1, 1, 60)
    p.update("S05", 2, 1, 80)
    assert p.points["S05"] == [[1, 1, 60]]
