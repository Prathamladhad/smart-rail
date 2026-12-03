import json

import pytest

import config
import notify
from conftest import packet


@pytest.fixture(autouse=True)
def clean(monkeypatch):
    notify._sent.clear()
    monkeypatch.delenv("TELEGRAM_BOT_TOKEN", raising=False)
    monkeypatch.delenv("TELEGRAM_CHAT_ID", raising=False)


def threat_result(checker):
    return checker.check(packet(vib_rms_g=0.30, kurtosis=6.0, vib_peak_g=2.4), explain=False)


def test_no_token_logs_both_languages(checker, tmp_path):
    log = tmp_path / "n.log"
    rec = notify.notify(threat_result(checker), {"solution": "Clamp the rail. Then weld."}, log_path=log)
    assert rec["channel"] == "log_only" and rec["hindi_source"] == "template"
    t = rec["text"]
    assert "CRITICAL: rail crack" in t and "Girder bridge B21" in t and "km 12.6" in t and "Fix: Clamp the rail." in t
    assert "रेल में दरार" in t and "किमी 12.6" in t and "सेक्शन S05" in t
    assert json.loads(log.read_text(encoding="utf-8").splitlines()[0])["key"][0] == "S05"


def test_dedupe_and_non_alerts(checker, tmp_path):
    r = threat_result(checker)
    assert notify.notify(r, log_path=tmp_path / "n.log")
    assert notify.notify(r, log_path=tmp_path / "n.log") is None          # same defect, same pass
    quiet = checker.check(packet(timestamp=1733240001), explain=False)
    assert notify.notify(quiet, log_path=tmp_path / "n.log") is None      # not an alert


def test_telegram_used_when_token_set(checker, tmp_path, monkeypatch):
    sent = []
    monkeypatch.setenv("TELEGRAM_BOT_TOKEN", "x")
    monkeypatch.setenv("TELEGRAM_CHAT_ID", "1")
    monkeypatch.setattr(notify, "send_telegram", lambda text, tok, chat: sent.append(text))
    assert notify.notify(threat_result(checker), log_path=tmp_path / "n.log")["channel"] == "telegram"
    assert sent


def test_eta_in_hindi():
    assert notify._eta_hi({"eta_threat_s": 10800, "passes_to_threat": 12}) == "लगभग 3.0 घंटे / लगभग 12 पास"
    assert notify._eta_hi({"eta_threat_s": None}) is None


def test_switched_off(checker, monkeypatch, tmp_path):
    monkeypatch.setattr(config, "ENABLE_NOTIFY", False)
    assert notify.notify(threat_result(checker), log_path=tmp_path / "n.log") is None
