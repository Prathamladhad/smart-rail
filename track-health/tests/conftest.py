import os
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
os.environ["TRACK_HEALTH_NO_LLM"] = "1"          # tests never load Qwen

# fixed baseline: S05 plain mean 0.20 g, std 0.02 g -> vib_rms_g = 0.20 + z * 0.02
BASELINE = {
    "global": {"a": 0.20, "b": 0.0, "std": 0.02, "n": 100},
    "sections": {"S05": {"method": "plain", "mean": 0.20, "std": 0.02, "n": 100,
                         "speed_min": 30, "speed_max": 40}},
}


def packet(**over):
    p = {"sensor_id": "N01", "timestamp": 1733240000, "track_section": "S05", "vib_rms_g": 0.20,
         "vib_peak_g": 0.60, "kurtosis": 3.0, "lateral_x": 0.0, "temp_c": 27.0, "load_t": 0.0,
         "pos_m": 0.60, "speed_cms": 38.0, "simulated": True}
    p.update(over)
    return p


@pytest.fixture
def baseline():
    return BASELINE


@pytest.fixture
def checker(tmp_path):
    from checker import Checker
    return Checker(state_dir=tmp_path / "state", out_dir=tmp_path / "out", baseline=BASELINE)
