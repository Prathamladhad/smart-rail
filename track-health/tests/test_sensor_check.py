import math

from conftest import packet
from sensor_check import SensorChecker, validate


def test_nan_missing_and_non_numeric():
    assert validate(packet(temp_c=math.nan))
    assert validate(packet(vib_rms_g="0.2"))
    p = packet()
    del p["load_t"]
    assert any("missing" in i for i in validate(p))
    assert validate(packet(kurtosis=True))


def test_out_of_range():
    for bad in (dict(temp_c=-21), dict(temp_c=101), dict(vib_rms_g=-0.1), dict(vib_rms_g=16.5), dict(load_t=-0.001)):
        assert validate(packet(**bad)), bad
    assert validate(packet(temp_c=100)) == []


def test_stuck_sensor_after_25_repeats():
    sc = SensorChecker()
    acts = [sc.check(packet(timestamp=i, temp_c=27 + i * 0.01))["action"] for i in range(25)]
    assert acts[:24] == ["ok"] * 24 and acts[24] == "error"


def test_one_sample_spike_is_ignored():
    sc = SensorChecker()
    for i in range(10):
        assert sc.check(packet(timestamp=i, vib_rms_g=0.20 + 0.001 * i))["action"] == "ok"
    assert sc.check(packet(timestamp=10, vib_rms_g=2.5))["action"] == "hold"
    nxt = sc.check(packet(timestamp=11, vib_rms_g=0.21))
    assert nxt["action"] == "ok" and "ignored as a one-sample spike" in nxt["issues"][0]


def test_spike_that_stays_is_processed():
    sc = SensorChecker()
    for i in range(10):
        sc.check(packet(timestamp=i, vib_rms_g=0.20 + 0.001 * i))
    assert sc.check(packet(timestamp=10, vib_rms_g=2.5))["action"] == "hold"
    assert sc.check(packet(timestamp=11, vib_rms_g=2.6))["action"] == "ok"


def test_sensor_error_keeps_last_good_track_status(checker):
    good = checker.check(packet(vib_rms_g=0.25, pos_m=0.60), explain=False)   # z 2.5 suspicious
    assert good["status"] == "suspicious"
    bad = checker.check(packet(timestamp=1733240001, temp_c=math.nan), explain=False)
    assert bad["status"] == "sensor_error" and bad["display_status"] == "Sensor fault"
    assert bad["track_status"] == "suspicious" and bad["health_score"] == good["health_score"]
    assert bad["faults"] == [] and bad["explanation"] is None and not bad["alert"]
    assert checker.sections["S05"]["status"] == "suspicious"
