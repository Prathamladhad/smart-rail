import json

import pytest

import rules
from conftest import ROOT, packet


@pytest.mark.parametrize("t, want", [(34.9, "normal"), (35, "suspicious"), (64.9, "suspicious"),
                                     (65, "threat"), (86, "threat")])
def test_temperature_boundaries(t, want):
    assert rules.temp_status(t) == want


def test_above_85_flags_sensor_check(baseline):
    assert rules.evaluate(packet(temp_c=86), baseline)["flags"] == ["sensor_check"]
    assert rules.evaluate(packet(temp_c=85), baseline)["flags"] == []


@pytest.mark.parametrize("z, want", [(1.99, "normal"), (2, "suspicious"), (3, "suspicious"), (3.01, "threat")])
def test_vibration_boundaries(z, want):
    assert rules.vib_status(z) == want


@pytest.mark.parametrize("s, want", [(39.9, "normal"), (40, "suspicious"), (60, "suspicious"), (60.1, "threat")])
def test_stress_boundaries(s, want):
    assert rules.stress_status(s) == want


def test_sample_packet_load_stress_is_suspicious(baseline):
    p = json.loads((ROOT / "sample_packet.json").read_text())
    ev = rules.evaluate(p, baseline)
    s = ev["parameters"]["stress"]
    assert s["load_mpa"] == pytest.approx(46.1, abs=0.05)
    assert s["status"] == "suspicious"
    assert ev["parameters"]["vibration"]["status"] == "normal"      # z = 0.5 with this baseline
    assert ev["status"] == "suspicious"


def test_thermal_physics():
    dT, effect, strain, stress = rules.thermal(37.0)
    assert dT == 10 and effect == "thermal_expansion"
    assert strain == pytest.approx(115.0)
    assert stress == pytest.approx(23.0)                            # ~2.3 MPa per deg C
    assert rules.thermal(17.0)[1] == "thermal_contraction"
    assert rules.stress(0.0, 87.0)[3] == 1.0                        # buckling risk clamps at 1


def test_health_score_and_caps(baseline):
    assert rules.evaluate(packet(), baseline)["health_score"] == 99          # all quiet: only temp_sev 2/60
    sus = rules.evaluate(packet(vib_rms_g=0.20 + 2.5 * 0.02), baseline)
    assert sus["status"] == "suspicious" and sus["health_score"] <= 70
    thr = rules.evaluate(packet(vib_rms_g=0.20 + 3.5 * 0.02), baseline)
    assert thr["status"] == "threat" and thr["health_score"] <= 40


def test_crack_vs_wear(baseline):
    v = 0.20 + 2.5 * 0.02
    assert rules.evaluate(packet(vib_rms_g=v, kurtosis=5.0, vib_peak_g=v * 3), baseline)["primary_fault"] == "rail_crack"
    assert rules.evaluate(packet(vib_rms_g=v, kurtosis=3.0, vib_peak_g=v * 7), baseline)["primary_fault"] == "rail_crack"
    assert rules.evaluate(packet(vib_rms_g=v, kurtosis=3.0, vib_peak_g=v * 3), baseline)["primary_fault"] == "rail_wear"


def test_primary_fault_is_most_severe(baseline):
    # suspicious wear + threat stress -> track_distortion first
    ev = rules.evaluate(packet(vib_rms_g=0.25, load_t=0.0135), baseline)
    assert ev["faults"][0] == "track_distortion" and "rail_wear" in ev["faults"]
