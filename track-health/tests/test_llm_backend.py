from rag import explain


def test_qwen_chat_prompt():
    p = explain.qwen_chat_prompt([{"role": "system", "content": "S"}, {"role": "user", "content": "U"}])
    assert p == "<|im_start|>system\nS<|im_end|>\n<|im_start|>user\nU<|im_end|>\n<|im_start|>assistant\n"


def test_gguf_missing_does_not_crash(monkeypatch):
    monkeypatch.setenv("QWEN_GGUF_PATH", "C:/no/such/model.gguf")
    assert explain.load_backend("gguf") is None


def test_parse_json_variants():
    assert explain._parse_json('noise {"cause": "a", "solution": "b", "alert": null} tail')["cause"] == "a"
    assert explain._parse_json('{"cause": "a"') is None
    assert explain._parse_json(None) is None
