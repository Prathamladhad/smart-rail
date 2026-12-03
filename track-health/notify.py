"""P2.3 Crew alerts in English + Hindi via Telegram.

notify(result, explanation) is called for alerts only (threat, or confirmed suspicious).
 - env TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID set -> sendMessage
 - not set (or sending fails)                   -> the message is only logged (outputs/notifications.log)
Hindi: asks Qwen to translate; if that fails, a Hindi template is filled in.
One message per (section, defect bin, fault, status, pass), so a defect does not spam the crew.
"""
import json
import os
import re
import time

import config

FAULT_HI = {
    "rail_crack": "रेल में दरार",
    "rail_wear": "रेल का घिसाव",
    "misalignment": "ट्रैक का संरेखण बिगड़ा",
    "thermal_expansion": "गर्मी से रेल का फैलाव",
    "thermal_contraction": "ठंड से रेल का सिकुड़ना",
    "buckling_risk": "रेल के मुड़ने (बकलिंग) का खतरा",
    "load_change": "भार में बदलाव",
    "track_distortion": "ट्रैक में विकृति",
}
FIX_HI = {
    "rail_crack": "तुरंत गति प्रतिबंध लगाएँ और USFD से जाँच करें",
    "rail_wear": "रेल प्रोफ़ाइल मापें और ग्राइंडिंग की योजना बनाएँ",
    "misalignment": "गेज और संरेखण मापें, फास्टनिंग कसें",
    "thermal_expansion": "गर्म घंटों में गश्त करें, गिट्टी का कंधा भरा रखें",
    "thermal_contraction": "ठंडे घंटों में वेल्ड और जोड़ों की जाँच करें",
    "buckling_risk": "गर्मी के कारण गति प्रतिबंध लगाएँ और ट्रैक में मोड़ की जाँच करें",
    "load_change": "धुरी भार और लटकते स्लीपरों की जाँच करें",
    "track_distortion": "गति सीमित करें या यातायात रोकें, ट्रैक ज्यामिति मापें",
}
FIX_EN = {
    "rail_crack": "Restrict speed now and test with USFD",
    "rail_wear": "Measure the rail profile and plan grinding",
    "misalignment": "Measure gauge and alignment, tighten fastenings",
    "thermal_expansion": "Patrol in the hot hours, keep the ballast shoulder full",
    "thermal_contraction": "Check welds and joints in the cold hours",
    "buckling_risk": "Apply a heat speed restriction and look for kinks",
    "load_change": "Check axle load and hanging sleepers",
    "track_distortion": "Restrict or stop traffic, measure track geometry",
}
STATUS_HI = {"threat": "गंभीर खतरा", "suspicious": "संदिग्ध (पुष्टि हुई)"}

_sent = set()


def _first_sentence(text):
    return re.split(r"(?<=[.!?])\s+", (text or "").strip())[0].rstrip(".") if text else ""


def _eta_hi(pred):
    if not pred or not pred.get("eta_threat_s"):
        return None
    s = pred["eta_threat_s"]
    t = f"लगभग {round(s / 60)} मिनट" if s < 3600 else f"लगभग {s / 3600:.1f} घंटे"
    return t + (f" / लगभग {pred['passes_to_threat']} पास" if pred.get("passes_to_threat") else "")


def english(result, explanation=None):
    loc = result["location"]
    pred = result.get("prediction") or {}
    fault = result["primary_fault"]
    fix = _first_sentence((explanation or {}).get("solution")) or FIX_EN.get(fault, "Inspect the location")
    eta = pred.get("eta_threat_text") if pred.get("eta_threat_s") else None
    head = "CRITICAL" if result["status"] == "threat" else "CONFIRMED SUSPICIOUS"
    return (f"{head}: {fault.replace('_', ' ')}\n"
            f"Where: {loc['landmark']}, section {loc['track_section']}, km {loc['chainage_km']}\n"
            + (f"Threat expected: {eta}\n" if eta else "")
            + f"Fix: {fix}.")


def hindi_template(result):
    loc = result["location"]
    fault = result["primary_fault"]
    eta = _eta_hi(result.get("prediction"))
    return (f"{STATUS_HI.get(result['status'], result['status'])}: {FAULT_HI.get(fault, fault)}\n"
            f"स्थान: {loc['landmark']}, सेक्शन {loc['track_section']}, किमी {loc['chainage_km']}\n"
            + (f"खतरे का अनुमान: {eta}\n" if eta else "")
            + f"उपाय: {FIX_HI.get(fault, 'स्थान की जाँच करें')}।")


def hindi(result, english_text, use_llm=True):
    """Qwen translation if it looks right (Devanagari + the section code kept), else the template."""
    if use_llm and config.USE_LLM:
        try:
            from rag.explain import generate
            out = generate([
                {"role": "system", "content": "You translate railway crew alerts into simple Hindi."},
                {"role": "user", "content": "Translate this alert into Hindi. Keep numbers, km values and "
                                            f"section codes exactly as they are. Output only the Hindi text.\n\n{english_text}"},
            ], max_new_tokens=160)
            sec = result["location"]["track_section"]
            if out and re.search(r"[ऀ-ॿ]", out) and sec in out:
                return out.strip(), "qwen"
        except Exception as e:
            print(f"[notify] Hindi via Qwen failed: {e}")
    return hindi_template(result), "template"


def send_telegram(text, token, chat_id):
    import requests
    r = requests.post(f"https://api.telegram.org/bot{token}/sendMessage",
                      json={"chat_id": chat_id, "text": text}, timeout=config.NOTIFY_TIMEOUT_S)
    r.raise_for_status()


def notify(result, explanation=None, use_llm=True, log_path=None):
    """Returns a record of what was sent/logged, or None if skipped (switched off, not an alert, duplicate)."""
    if not config.ENABLE_NOTIFY or not result.get("alert"):
        return None
    loc = result["location"]
    key = (loc["track_section"], loc["defect_bin"], result["primary_fault"], result["status"], result.get("pass_no"))
    if key in _sent:
        return None
    _sent.add(key)
    en = english(result, explanation)
    hi, hi_src = hindi(result, en, use_llm)
    text = f"{en}\n\n{hi}"
    token, chat = os.getenv("TELEGRAM_BOT_TOKEN"), os.getenv("TELEGRAM_CHAT_ID")
    channel = "log_only"
    if token and chat:
        try:
            send_telegram(text, token, chat)
            channel = "telegram"
        except Exception as e:
            channel = f"telegram_failed: {e.__class__.__name__}"
    rec = {"at": int(time.time()), "channel": channel, "hindi_source": hi_src, "key": list(key), "text": text}
    try:
        path = log_path or config.NOTIFY_LOG
        path.parent.mkdir(parents=True, exist_ok=True)
        with open(path, "a", encoding="utf-8") as f:
            f.write(json.dumps(rec, ensure_ascii=False) + "\n")
    except Exception as e:
        print(f"[notify] could not log: {e}")
    print(f"[notify] {channel}: {en.splitlines()[0]} @ {loc['track_section']}")
    return rec
