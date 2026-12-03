import pytest

import rules
from conftest import packet
from feedback import Feedback


def add(fb, section, real, false):
    for _ in range(real):
        fb.record(section, 30, "real")
    for _ in range(false):
        fb.record(section, 30, "false_alarm")


def test_scale_limits(tmp_path):
    fb = Feedback(tmp_path)
    add(fb, "S01", 0, 4)
    assert fb.scale("S01") == 1.0                        # fewer than 5 verdicts: no change
    add(fb, "S01", 0, 1)
    assert fb.scale("S01") == 1.1                        # all false alarms: +10% (max)
    add(fb, "S02", 10, 0)
    assert fb.scale("S02") == 0.9                        # all real: -10% (max)
    add(fb, "S03", 3, 3)
    assert fb.scale("S03") == 1.0
    st = fb.stats()["S01"]
    assert st["precision"] == 0.0 and st["suspicious_limits"]["z"] == 2.2
    assert st["threat_limits"] == {"temp_c": 65.0, "z": 3.0, "stress_mpa": 60.0}


def test_bad_verdict(tmp_path):
    with pytest.raises(ValueError):
        Feedback(tmp_path).record("S01", 3, "maybe")


def test_threat_limits_never_move(baseline):
    for scale in (0.9, 1.1):
        assert rules.vib_status(3.01, scale) == "threat" and rules.vib_status(3.0, scale) == "suspicious"
        assert rules.temp_status(65, scale) == "threat"
        assert rules.stress_status(60.1, scale) == "threat"
    assert rules.vib_status(2.1, 1.1) == "normal" and rules.vib_status(2.1) == "suspicious"
    assert rules.vib_status(1.85, 0.9) == "suspicious"
    assert rules.temp_status(37, 1.1) == "normal" and rules.stress_status(42, 1.1) == "normal"


def test_checker_uses_section_feedback(checker):
    add(checker.feedback, "S05", 0, 5)
    r = checker.check(packet(vib_rms_g=0.20 + 2.1 * 0.02), explain=False)     # z 2.1
    assert r["suspicious_limit_scale"] == 1.1 and r["status"] == "normal"
    r = checker.check(packet(timestamp=1733240001, vib_rms_g=0.20 + 3.2 * 0.02), explain=False)
    assert r["status"] == "threat" and r["alert"]


def test_feedback_routes(tmp_path, monkeypatch):
    import config
    from fastapi.testclient import TestClient
    import api
    from checker import Checker
    from conftest import BASELINE
    monkeypatch.setattr(config, "ENABLE_WEATHER", False)
    monkeypatch.setattr(api, "checker", Checker(state_dir=tmp_path / "s", out_dir=tmp_path / "o", baseline=BASELINE))
    c = TestClient(api.app)
    for v in ["false_alarm"] * 5:
        r = c.post("/feedback", json={"track_section": "S02", "defect_bin": 12, "verdict": v})
        assert r.status_code == 200
    assert c.post("/feedback", json={"track_section": "S02", "defect_bin": 12, "verdict": "x"}).status_code == 422
    st = c.get("/feedback/stats").json()["S02"]
    assert st["precision"] == 0.0 and st["suspicious_limit_scale"] == 1.1
    assert (tmp_path / "s" / "feedback.jsonl").exists()
