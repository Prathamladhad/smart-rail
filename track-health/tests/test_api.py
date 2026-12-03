import json

import pytest
from fastapi.testclient import TestClient

import config
from conftest import BASELINE, ROOT


@pytest.fixture
def client(tmp_path, monkeypatch):
    import api
    from checker import Checker
    from rag import explain
    monkeypatch.setattr(explain, "CACHE_PATH", tmp_path / "cache.json")
    monkeypatch.setattr(explain, "_cache", {})
    monkeypatch.setattr(config, "OUTPUT_DIR", tmp_path / "out")
    monkeypatch.setattr(config, "STATE_DIR", tmp_path / "state")
    monkeypatch.setattr(config, "ENABLE_WEATHER", False)
    monkeypatch.setattr(api, "checker", Checker(state_dir=tmp_path / "state", out_dir=tmp_path / "out",
                                                 baseline=BASELINE))
    return TestClient(api.app), api


def sample():
    return json.loads((ROOT / "sample_packet.json").read_text())


def test_ingest_and_ws_two_messages(client):
    c, _ = client
    with c.websocket_connect("/ws/live") as ws:
        first = c.post("/ingest", json=sample()).json()
        assert first["status"] == "suspicious" and first["explanation"] is None
        assert ws.receive_json()["type"] == "status"
        t = dict(sample(), timestamp=1733240005, vib_rms_g=0.32, vib_peak_g=2.6)
        res = c.post("/ingest", json=[t]).json()
        assert res[0]["alert"] and res[0]["explanation"] is None
        assert ws.receive_json()["type"] == "status"
        msg = ws.receive_json()
        assert msg["type"] == "explanation" and msg["timestamp"] == t["timestamp"]
        assert msg["track_section"] == "S05" and msg["defect_bin"] == res[0]["location"]["defect_bin"]
        assert "S05" in msg["explanation"]["alert"]
    assert c.get("/defects").json()[0]["worst_status"] == "threat"
    assert c.get("/sections").json()["S05"]["status"] == "threat"


def test_whatif_does_not_save(client):
    c, api = client
    before = json.dumps(api.checker.sections)
    hot = c.post("/whatif", json={"track_section": "S03", "temp_c": 55, "load_t": 0.006, "speed_cms": 60}).json()
    assert hot["status"] == "threat" and hot["primary_fault"] == "buckling_risk"
    assert hot["parameters"]["vibration"]["z_score"] == 0      # healthy vibration at that speed
    cool = c.post("/whatif", json={"track_section": "S03", "temp_c": 28, "load_t": 0.006, "speed_cms": 60}).json()
    assert cool["status"] == "normal" and cool["health_score"] > 80
    assert json.dumps(api.checker.sections) == before
    assert not (config.OUTPUT_DIR / "history.jsonl").exists()
