import json

import pytest

from conftest import ROOT, packet

KEYS = {"type", "sensor_id", "timestamp", "simulated", "status", "display_status", "track_status", "confirmed",
        "alert", "pass_no", "health_score", "location", "parameters", "faults", "primary_fault", "prediction",
        "sensor_check", "explanation"}


@pytest.fixture(autouse=True)
def tmp_cache(tmp_path, monkeypatch):
    from rag import explain
    monkeypatch.setattr(explain, "CACHE_PATH", tmp_path / "cache.json")
    monkeypatch.setattr(explain, "_cache", {})


def test_output_shape_and_files(checker):
    r = checker.check(json.loads((ROOT / "sample_packet.json").read_text()), explain=False)
    assert KEYS <= set(r)
    assert set(r["location"]) == {"track_section", "pos_m", "chainage_km", "lat", "lon", "landmark", "defect_bin"}
    assert set(r["parameters"]["temperature"]) >= {"value_c", "status", "delta_c", "effect", "thermal_strain_ue"}
    assert set(r["parameters"]["vibration"]) >= {"rms_g", "peak_g", "kurtosis", "speed_cms", "z_score",
                                                  "baseline_mean", "baseline_std", "status"}
    assert set(r["parameters"]["stress"]) >= {"load_mpa", "thermal_mpa", "total_mpa", "buckling_risk", "status", "effect"}
    assert set(r["prediction"]) == {"trend_per_hour", "eta_threat_s", "eta_threat_text", "passes_to_threat", "r2"}
    assert r["status"] == "suspicious" and r["confirmed"] is False and r["explanation"] is None
    assert json.loads((checker.out_dir / "latest.json").read_text())["timestamp"] == r["timestamp"]
    assert len((checker.out_dir / "history.jsonl").read_text().splitlines()) == 1


def test_threat_gets_explanation_with_location(checker):
    r = checker.check(packet(vib_rms_g=0.30, kurtosis=6.0, vib_peak_g=2.4), explain=True)   # z 5
    assert r["status"] == "threat" and r["alert"] and r["primary_fault"] == "rail_crack"
    e = r["explanation"]
    assert e["cause"] and e["solution"] and e["sources"]
    assert "S05" in e["alert"] and "12.6" in e["alert"] and "Girder bridge B21" in e["alert"]


def test_unconfirmed_suspicious_is_not_explained(checker):
    r = checker.check(packet(vib_rms_g=0.25), explain=True)
    assert r["status"] == "suspicious" and not r["alert"] and r["explanation"] is None


def test_explain_never_crashes_on_garbage():
    from rag.explain import explain
    out = explain({"status": "threat"})
    assert out["alert"] is None and "error" in out
