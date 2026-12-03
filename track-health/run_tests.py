"""Run the hand-written cases in test_cases.json (one per fault type) and print a pass/fail table.

    python run_tests.py
"""
import json
import os
import sys
import tempfile
from pathlib import Path

os.environ.setdefault("TRACK_HEALTH_NO_LLM", "1")
from checker import Checker  # noqa: E402

HERE = Path(__file__).resolve().parent


def run(path=HERE / "test_cases.json"):
    spec = json.loads(Path(path).read_text(encoding="utf-8"))
    rows, failed = [], 0
    for case in spec["cases"]:
        with tempfile.TemporaryDirectory() as tmp:
            chk = Checker(state_dir=Path(tmp) / "s", out_dir=Path(tmp) / "o", baseline=spec["baseline"])
            r = chk.check({**spec["defaults"], **case["packet"]}, explain=False)
        exp = case["expect"]
        problems = [f"{k}={r[k]!r} (want {exp[k]!r})" for k in ("status", "primary_fault") if r[k] != exp[k]]
        problems += [f"missing fault {f}" for f in exp.get("faults_include", []) if f not in r["faults"]]
        failed += bool(problems)
        rows.append((case["name"], r["status"], r["primary_fault"], ",".join(r["faults"]) or "-",
                     "PASS" if not problems else "FAIL: " + "; ".join(problems)))
    w = [max(len(str(x[i])) for x in rows + [("case", "status", "primary", "faults", "result")]) for i in range(5)]
    for row in [("case", "status", "primary", "faults", "result")] + rows:
        print("  ".join(str(c).ljust(w[i]) for i, c in enumerate(row)))
    print(f"\n{len(rows) - failed}/{len(rows)} cases passed")
    return failed


if __name__ == "__main__":
    sys.exit(1 if run() else 0)
