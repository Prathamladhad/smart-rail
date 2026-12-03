from passes import PassTracker


def run_pass(pt, t, status, bin_no=33, section="S05"):
    pt.update("N01", "S04", t, 25, "normal", "none")              # cart was in another section
    return pt.update("N01", section, t + 1, bin_no, status, "rail_wear")


def test_one_pass_suspicious_is_not_confirmed(tmp_path):
    r = run_pass(PassTracker(tmp_path), 0, "suspicious")
    assert r["pass_no"] == 1 and not r["confirmed"] and not r["alert"]


def test_two_of_three_passes_confirms(tmp_path):
    pt = PassTracker(tmp_path)
    run_pass(pt, 0, "suspicious")
    r = run_pass(pt, 100, "suspicious", bin_no=34)     # next pass lands one bin over: same defect
    assert r["pass_no"] == 2 and r["confirmed"] and r["alert"] and r["defect_bin"] == 33


def test_flags_outside_the_last_three_passes_do_not_confirm(tmp_path):
    pt = PassTracker(tmp_path)
    run_pass(pt, 0, "suspicious")
    run_pass(pt, 100, "normal")
    run_pass(pt, 200, "normal")
    r = run_pass(pt, 300, "suspicious")                 # pass 4: pass 1 is out of the window
    assert r["pass_no"] == 4 and not r["confirmed"] and not r["alert"]


def test_threat_alerts_on_first_pass(tmp_path):
    r = run_pass(PassTracker(tmp_path), 0, "threat")
    assert r["pass_no"] == 1 and r["alert"] and not r["confirmed"]


def test_gap_starts_new_pass_and_state_persists(tmp_path):
    pt = PassTracker(tmp_path)
    assert pt.update("N01", "S05", 0, 30, "suspicious", "rail_wear")["pass_no"] == 1
    assert pt.update("N01", "S05", 3, 30, "normal", "none")["pass_no"] == 1      # same pass
    assert pt.update("N01", "S05", 10, 30, "suspicious", "rail_wear")["pass_no"] == 2   # gap > 5 s
    pt.save()
    again = PassTracker(tmp_path)
    d = again.defect_map()[0]
    assert d["confirmed"] and d["flagged_passes"] == [1, 2] and d["location"]["chainage_km"] == 12.6
