"""Display rule (A2) and the dashboard endpoints (A3)."""
import json

import pytest
from fastapi.testclient import TestClient

import config
import display
from conftest import BASELINE, packet

FORBIDDEN_FOR_SUSPICIOUS = {"solution", "alert", "alert_hi", "tools", "techniques", "steps", "crew_size",
                            "time_hours", "cost_inr", "speed_restriction_kmph", "safety"}
FAULTS = ["rail_crack", "rail_wear", "misalignment", "thermal_expansion", "thermal_contraction",
          "buckling_risk", "load_change", "track_distortion"]
FULL = {"cause": "c", "solution": "s", "alert": "a", "alert_hi": "h", "sources": [{"source": "x.md"}]}


@pytest.fixture(autouse=True)
def tmp_cache(tmp_path, monkeypatch):
    from rag import explain
    monkeypatch.setattr(explain, "CACHE_PATH", tmp_path / "cache.json")
    monkeypatch.setattr(explain, "_cache", {})


def fake(status, fault="rail_crack", health=35):
    return {"status": status, "primary_fault": fault, "health_score": health}


# ---------------------------------------------------------------- the rule itself
def test_catalog_has_every_fault_with_all_fields():
    cat = display.catalog()
    assert cat["_note"] == "DEMO ESTIMATES - verify with real railway rates"
    for f in FAULTS:
        assert set(display.CATALOG_KEYS) <= set(cat[f]), f
        assert cat[f]["cost_inr"]["min"] <= cat[f]["cost_inr"]["max"]
        assert cat[f]["time_hours"]["min"] <= cat[f]["time_hours"]["max"]


def test_normal_and_sensor_error_get_nothing():
    assert display.shape(fake("normal"), FULL) is None
    assert display.shape(fake("sensor_error"), FULL) is None


@pytest.mark.parametrize("fault", FAULTS)
def test_suspicious_only_cause_and_sources(fault):
    out = display.shape(fake("suspicious", fault, 60), FULL)
    assert set(out) == {"cause", "sources"}
    assert not FORBIDDEN_FOR_SUSPICIOUS & set(out)


@pytest.mark.parametrize("fault", FAULTS)
@pytest.mark.parametrize("health", [40, 25, 19, 0])
def test_threat_has_every_field_and_a_cost_range(fault, health):
    out = display.shape(fake("threat", fault, health), FULL)
    assert set(display.THREAT_KEYS) <= set(out)
    assert all(out[k] not in (None, [], "") for k in display.CATALOG_KEYS)
    c = out["cost_inr"]
    assert isinstance(c["min"], int) and isinstance(c["max"], int) and c["min"] < c["max"]
    full = display.catalog()[fault]["cost_inr"]
    assert full["min"] <= c["min"] and c["max"] <= full["max"]
    if health < 20:
        assert c["max"] == full["max"] and c["min"] > full["min"]     # max side
    else:
        assert c["min"] == full["min"] and c["max"] < full["max"]     # min side


def test_threat_tools_come_from_the_catalog_not_the_llm():
    llm = dict(FULL, tools=["laser sword"], cost_inr=1, steps=["invented"])
    out = display.shape(fake("threat"), llm)
    assert out["tools"] == display.catalog()["rail_crack"]["tools"]
    assert "laser sword" not in out["tools"] and out["steps"] != ["invented"]


# ---------------------------------------------------------------- through the checker
def test_checker_threat_and_confirmed_suspicious(checker):
    thr = checker.check(packet(vib_rms_g=0.30, kurtosis=6.0, vib_peak_g=2.4), explain=True)
    assert thr["status"] == "threat" and set(display.THREAT_KEYS) <= set(thr["explanation"])
    assert thr["explanation"]["alert_hi"]                       # Hindi alert for the dashboard toggle
    s1 = checker.check(packet(timestamp=1733240100, track_section="S04", vib_rms_g=0.25, pos_m=0.50), explain=True)
    assert s1["status"] == "suspicious" and s1["explanation"] is None   # watch: no RAG yet
    checker.check(packet(timestamp=1733240101, track_section="S05", pos_m=0.70), explain=True)
    s2 = checker.check(packet(timestamp=1733240200, track_section="S04", vib_rms_g=0.25, pos_m=0.50), explain=True)
    assert s2["confirmed"] and set(s2["explanation"]) == {"cause", "sources"}
    norm = checker.check(packet(timestamp=1733240300, pos_m=0.70), explain=True)
    assert norm["status"] == "normal" and norm["explanation"] is None


# ---------------------------------------------------------------- endpoints
@pytest.fixture
def client(tmp_path, monkeypatch):
    import api
    from checker import Checker
    monkeypatch.setattr(config, "OUTPUT_DIR", tmp_path / "out")
    monkeypatch.setattr(config, "STATE_DIR", tmp_path / "state")
    monkeypatch.setattr(config, "ENABLE_WEATHER", False)
    monkeypatch.setattr(api, "checker", Checker(state_dir=tmp_path / "state", out_dir=tmp_path / "out",
                                                 baseline=BASELINE))
    return TestClient(api.app)


def test_ws_second_message_follows_display_rule(client):
    with client.websocket_connect("/ws/live") as ws:
        client.post("/ingest", json=packet(vib_rms_g=0.30, kurtosis=6.0, vib_peak_g=2.4))
        assert ws.receive_json()["type"] == "status"
        msg = ws.receive_json()
        assert msg["type"] == "explanation" and set(display.THREAT_KEYS) <= set(msg["explanation"])


def test_history_endpoint(client):
    t0 = 1733240000
    pk = [packet(timestamp=t0 + i * 60, track_section="S05" if i % 2 else "S04", pos_m=0.7 if i % 2 else 0.5)
          for i in range(40)]
    client.post("/ingest", json=pk)
    h = client.get("/history", params={"section": "S05", "minutes": 10}).json()   # S05 at i = 29, 31 .. 39 (ends included)
    assert h["count"] == 6 and h["to"] == t0 + 39 * 60 and h["from"] >= h["to"] - 600
    assert all(r["location"]["track_section"] == "S05" for r in h["records"])
    assert client.get("/history", params={"minutes": 1000}).json()["count"] == 40


def test_history_merges_explanations(client):
    client.post("/ingest", json=packet(vib_rms_g=0.30, kurtosis=6.0, vib_peak_g=2.4))
    recs = client.get("/history").json()["records"]
    assert recs[-1]["explanation"] and recs[-1]["explanation"]["cost_inr"]["min"] <= recs[-1]["explanation"]["cost_inr"]["max"]


def test_repair_catalog_endpoint(client):
    cat = client.get("/repair_catalog").json()
    assert set(FAULTS) <= set(cat) and "_note" in cat


def test_sensors_endpoint(client):
    client.post("/ingest", json=[packet(timestamp=1733240000 + i) for i in range(5)])
    client.post("/ingest", json=packet(sensor_id="N02", timestamp=1733240010, temp_c="hot"))
    s = {r["sensor_id"]: r for r in client.get("/sensors").json()}
    assert s["N01"]["status"] == "ok" and s["N01"]["packets_per_min"] == 5 and s["N01"]["last_seen"] == 1733240004
    assert s["N02"]["status"] == "sensor_error" and "temp_c" in s["N02"]["reason"]


def test_existing_routes_still_work(client):
    for path in ("/sections", "/defects", "/feedback/stats", "/"):
        assert client.get(path).status_code == 200
    assert client.post("/whatif", json={"track_section": "S03", "temp_c": 30}).status_code == 200
    assert client.post("/feedback", json={"track_section": "S03", "defect_bin": 1,
                                          "verdict": "real"}).status_code == 200
    assert json.dumps(client.get("/sections").json())


def test_novelty_404_then_served(client):
    assert client.get("/novelty").status_code == 404
    config.OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    (config.OUTPUT_DIR / "novelty.json").write_text(json.dumps({"fa_no_rule": 9, "fa_rule": 2}), encoding="utf-8")
    r = client.get("/novelty")
    assert r.status_code == 200 and r.json()["fa_rule"] == 2
