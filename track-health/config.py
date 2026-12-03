"""Every number track-health uses lives here.

Anything marked GUESS has to be measured on the real rig before the output means anything.
"""
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DATA_HEALTHY_DIR = ROOT / "data" / "healthy"
MODELS_DIR = ROOT / "models"
BASELINE_PATH = MODELS_DIR / "baseline.json"
STATE_DIR = ROOT / "state"
OUTPUT_DIR = ROOT / "outputs"
RAG_DIR = ROOT / "rag"
KB_DIR = RAG_DIR / "kb"
INDEX_PATH = RAG_DIR / "index.faiss"
CHUNKS_PATH = RAG_DIR / "chunks.json"
EMBEDDINGS_PATH = RAG_DIR / "embeddings.npy"   # same vectors, for numpy search if faiss is blocked


def write_atomic(path, text):
    """Write via a temp file + rename, so Ctrl+C mid-save can't leave a truncated state file."""
    tmp = Path(path).with_suffix(".tmp")
    tmp.write_text(text, encoding="utf-8")
    os.replace(tmp, path)

# ---------------------------------------------------------------- temperature (deg C)
TEMP_SUSPICIOUS_C = 35.0      # suspicious from here (the "40 +/- 5" band starts at 35)
TEMP_THREAT_C = 65.0          # threat from here
TEMP_SENSOR_CHECK_C = 85.0    # above this: still threat, plus a "sensor_check" flag
T_NEUTRAL_C = 27.0            # GUESS: rail neutral (stress-free) temperature
STEEL_ALPHA_PER_C = 11.5e-6   # thermal expansion of rail steel
STEEL_E_MPA = 200000.0        # Young's modulus of steel

# ---------------------------------------------------------------- vibration (z-score)
Z_SUSPICIOUS = 2.0            # 2 <= z <= 3 suspicious
Z_THREAT = 3.0                # z > 3 threat

# ---------------------------------------------------------------- stress (MPa)
G_MS2 = 9.81
RAIL_AREA_MM2 = 2.0           # GUESS: cross-section of the model rail; MUST be measured
STRESS_SUSPICIOUS_MPA = 40.0  # 40..60 suspicious
STRESS_THREAT_MPA = 60.0      # > 60 threat
BUCKLE_LIMIT_MPA = 60.0       # GUESS: compressive thermal stress that counts as full buckling risk

# ---------------------------------------------------------------- fault types
KURTOSIS_CRACK = 4.0          # impulsive vibration (crack) above this
CREST_CRACK = 6.0             # crest factor = vib_peak_g / vib_rms_g
LATERAL_LIMIT_G = 0.10        # GUESS: |lateral_x| above this = misalignment
BUCKLING_FAULT_RISK = 0.7     # buckling_risk above this adds the "buckling_risk" fault
# Temperature only has upper limits, so a cold rail never makes the temperature status abnormal.
# To let "thermal_contraction" (and expansion) fire from the stress side too, a thermal fault is
# also raised when the thermal stress ALONE reaches the stress suspicious limit (cold: below ~9.6 C).
THERMAL_FAULT_STRESS_MPA = STRESS_SUSPICIOUS_MPA

# order used to pick primary_fault when two faults have the same severity (first wins)
FAULT_PRIORITY = ["rail_crack", "buckling_risk", "track_distortion", "misalignment",
                  "rail_wear", "thermal_expansion", "thermal_contraction", "load_change"]

# ---------------------------------------------------------------- health score 0..100
W_VIB, W_STRESS, W_TEMP = 0.45, 0.30, 0.25
VIB_SEV_Z = 4.0               # vib_sev = clamp(z / 4)
TEMP_SEV_BASE_C = 25.0        # temp_sev = clamp((temp_c - 25) / 60)
TEMP_SEV_SPAN_C = 60.0
STRESS_SEV_MPA = 80.0         # stress_sev = clamp(total / 80)
HEALTH_CAP_THREAT = 40
HEALTH_CAP_SUSPICIOUS = 70

# ---------------------------------------------------------------- location
BASE_CHAINAGE_KM = 12.000         # GUESS: chainage of pos_m = 0
MODEL_TO_REAL_KM_PER_M = 1.0      # GUESS: 1 m of model track stands for 1 km of real line
POS_BIN_M = 0.02                  # 2 cm bins used to pin defects

# GUESS demo route (Mysuru area). Interpolated by pos_m; GPS fields in a packet win over this.
ROUTE_POINTS = [
    {"pos_m": 0.00, "lat": 12.3100, "lon": 76.6100},
    {"pos_m": 0.60, "lat": 12.3160, "lon": 76.6160},
    {"pos_m": 1.20, "lat": 12.3250, "lon": 76.6190},
]

# GUESS demo sections: equal 0.15 m pieces of a 1.2 m model track (sample packet: S05 at 0.60 m)
SECTIONS = {
    "S01": {"landmark": "Yard approach",          "start_m": 0.00, "end_m": 0.15},
    "S02": {"landmark": "Level crossing LC-14",   "start_m": 0.15, "end_m": 0.30},
    "S03": {"landmark": "Open cutting (sun-exposed)", "start_m": 0.30, "end_m": 0.45},
    "S04": {"landmark": "Curve C3",               "start_m": 0.45, "end_m": 0.60},
    "S05": {"landmark": "Girder bridge B21",      "start_m": 0.60, "end_m": 0.75},
    "S06": {"landmark": "Culvert CV-7",           "start_m": 0.75, "end_m": 0.90},
    "S07": {"landmark": "Station platform",       "start_m": 0.90, "end_m": 1.05},
    "S08": {"landmark": "Home signal S8",         "start_m": 1.05, "end_m": 1.20},
}

# ---------------------------------------------------------------- healthy baseline (calibrate.py)
CALIB_MIN_READINGS = 30           # fewer than this in a section -> plain mean/std
CALIB_MIN_SPEED_SPREAD_CMS = 5.0  # smaller speed spread -> plain mean/std
STD_FLOOR = 1e-3

# ---------------------------------------------------------------- sensor self-check
NUMERIC_FIELDS = ["timestamp", "vib_rms_g", "vib_peak_g", "kurtosis", "lateral_x",
                  "temp_c", "load_t", "pos_m", "speed_cms"]
TEXT_FIELDS = ["sensor_id", "track_section"]
TEMP_MIN_C, TEMP_MAX_C = -20.0, 100.0
VIB_RMS_MIN_G, VIB_RMS_MAX_G = 0.0, 16.0
LOAD_MIN_T = 0.0
STUCK_REPEATS = 25
# Temperature and load can legitimately sit on one value for seconds, so only the
# fast-moving vibration channels are checked for "stuck".
STUCK_FIELDS = ["vib_rms_g", "vib_peak_g", "kurtosis", "lateral_x"]
SPIKE_RATIO = 10.0                # > 10x the median of the last readings
SPIKE_WINDOW = 10
SPIKE_MIN_HISTORY = 5             # need this many past readings before judging a spike
SPIKE_FIELDS = ["vib_rms_g"]

# ---------------------------------------------------------------- repeated passes
PASS_GAP_S = 5.0                  # GUESS: a gap longer than this starts a new pass
PASS_WINDOW = 3                   # look at the last 3 passes
CONFIRM_MIN_PASSES = 2            # confirmed = flagged in >= 2 of the last 3
BIN_MATCH_TOLERANCE = 1           # readings land on slightly different 2 cm bins each pass;
                                  # a flag within +/-1 bin counts as the same defect

# ---------------------------------------------------------------- failure prediction
PRED_MAX_POINTS = 20              # one point per section per pass (worst health in that pass)
PRED_MIN_POINTS = 5
PRED_MIN_R2 = 0.5
PRED_THREAT_HEALTH = HEALTH_CAP_THREAT

# ---------------------------------------------------------------- RAG
EMBED_MODEL = "sentence-transformers/all-MiniLM-L6-v2"
CHUNK_CHARS = 400
RAG_TOP_K = 3
QWEN_DEFAULT_MODEL = "Qwen/Qwen2.5-1.5B-Instruct"
QWEN_MAX_NEW_TOKENS = 200
# Set TRACK_HEALTH_NO_LLM=1 to skip Qwen and always use the knowledge-base text.
USE_LLM = os.getenv("TRACK_HEALTH_NO_LLM", "0") != "1"

DISPLAY_STATUS = {"normal": "Healthy", "suspicious": "Suspicious",
                  "threat": "Critical", "sensor_error": "Sensor fault"}

# ================================================================ PHASE 2 (each one optional)
# Turn any of these off and Phase 1 keeps working exactly as before.
ENABLE_WEATHER = True         # P2.1 forecast_risk per section in GET /sections (Open-Meteo, no key)
ENABLE_WHATIF = True          # P2.2 POST /whatif
ENABLE_NOTIFY = True          # P2.3 Telegram crew alerts (logs only if no token is set)
ENABLE_FEEDBACK = True        # P2.4 POST /feedback, GET /feedback/stats, per-section suspicious limits
# P2.5 has no switch: set QWEN_GGUF_PATH to use llama-cpp-python instead of transformers.

# P2.1 weather
WEATHER_URL = "https://api.open-meteo.com/v1/forecast"
WEATHER_CACHE_S = 3600
WEATHER_TIMEOUT_S = 5
# Air temperature is not rail temperature: a rail in full sun often runs 15-20 C above the air.
FORECAST_RAIL_OFFSET_C = 0.0  # GUESS: measure rail minus air temperature on a sunny day, then set this
FORECAST_DEFAULT_LOAD_T = 0.0  # used if the section has no reading yet

# P2.3 notifications
NOTIFY_LOG = OUTPUT_DIR / "notifications.log"
NOTIFY_TIMEOUT_S = 5

# P2.4 crew feedback
FEEDBACK_MIN_COUNT = 5        # feedback needed before a section's limits move at all
FEEDBACK_MAX_SHIFT = 0.10     # suspicious limits move at most +/-10%; THREAT limits never move
