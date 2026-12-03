import calibrate
import demo_data
import rules


def test_higher_speed_on_healthy_track_is_not_flagged():
    base = calibrate.build_baseline(demo_data.healthy_set())         # healthy runs at 20-50 cm/s
    vib = demo_data.SECTION_BASE_G["S05"] + demo_data.VIB_PER_CMS * 70  # healthy track, 70 cm/s, no noise
    mean, std, method = calibrate.expected(base, "S05", 70.0)
    assert method == "speed_fit"
    assert rules.vib_status((vib - mean) / std) == "normal"
    # the same reading against plain mean/std IS flagged: that is the false alarm the fit removes
    pmean, pstd, _ = calibrate.expected(base, "S05", 70.0, "plain")
    assert rules.vib_status((vib - pmean) / pstd) != "normal"


def test_plain_fallback_rules():
    few = [{"track_section": "S01", "speed_cms": 20 + i, "vib_rms_g": 0.1} for i in range(20)]
    narrow = [{"track_section": "S02", "speed_cms": 30 + (i % 4), "vib_rms_g": 0.1 + 0.001 * i} for i in range(40)]
    base = calibrate.build_baseline(few + narrow)
    assert base["sections"]["S01"]["method"] == "plain"      # < 30 readings
    assert base["sections"]["S02"]["method"] == "plain"      # speed spread < 5 cm/s
    assert base["sections"]["S01"]["std"] == 1e-3            # floored
    assert calibrate.expected(base, "S99", 40.0)[2] == "global_fit"


def test_calibrate_writes_baseline_with_demo_warning(tmp_path, capsys):
    out = tmp_path / "baseline.json"
    base = calibrate.calibrate(folder=tmp_path / "empty", out_path=out, verbose=False)
    assert out.exists() and base["simulated_data"] is True
    assert "WARNING" in capsys.readouterr().out
