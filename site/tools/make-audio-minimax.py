"""Озвучка сказок «Сказочного домика» нейросетевым голосом MiniMax.

Ключ берётся из файла site/tools/.env (строка MINIMAX_API_KEY=...). Ключ никуда не печатается.

Примеры (из папки site):
  python tools/make-audio-minimax.py --dry-run                 # только посчитать символы и цену, без запросов
  python tools/make-audio-minimax.py --trial kurochka-ryaba    # пробная озвучка в tools/voices/trial/, сайт не меняется
  python tools/make-audio-minimax.py --only kolobok,repka      # озвучить выбранные сказки для сайта
  python tools/make-audio-minimax.py                           # озвучить все сказки, у которых ещё нет mp3
  python tools/make-audio-minimax.py --force                   # переозвучить всё заново (платно!)

Настройки голоса можно поменять флагами: --voice, --speed, --pitch, --emotion, --model.
"""
import argparse
import json
import os
import re
import sys
import urllib.error
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))  # папка site
API_URL = "https://api.minimax.io/v1/t2a_v2"
PRICE_PER_MILLION = {"hd": 100.0, "turbo": 60.0}  # $ за 1 млн символов, ориентировочно (ноябрь 2026)
MAX_CHARS = 8000  # API принимает < 10 000 символов за запрос; берём с запасом

DEFAULTS = {
    "voice": "Russian_Gentle_Storyteller_v3",  # Gentle Storyteller — мягкий женский голос для сказок на ночь
    "model": "speech-2.8-hd",
    "speed": 0.9,       # чуть медленнее обычного — для засыпания
    "pitch": 0,
    "emotion": "auto",  # auto — нейросеть сама подбирает эмоции под текст (выбрано 5 ноября, «вариант 4»)
    "vol": 1.0,         # громкость записи (0..10], 1.0 — обычная
    "soft": 0,          # мягкость голоса -100..100 (voice_modify.intensity): больше — мягче, меньше — твёрже
    "label": "",        # подпись для пробного файла
}


def load_env():
    env = {}
    path = os.path.join(ROOT, "tools", ".env")
    if os.path.exists(path):
        with open(path, encoding="utf-8-sig") as f:
            for line in f:
                line = line.strip()
                if line and not line.startswith("#") and "=" in line:
                    k, v = line.split("=", 1)
                    env[k.strip()] = v.strip().strip('"').strip("'")
    return env


def load_stories():
    src = open(os.path.join(ROOT, "js", "data.js"), encoding="utf-8").read()
    m = re.search(r"const STORIES = (\[.*\]);\s*// END STORIES", src, re.S)
    if not m:
        sys.exit("Не нашёл блок STORIES в js/data.js")
    return json.loads(m.group(1))


def manifest_path():
    return os.path.join(ROOT, "audio", "manifest.js")


def load_manifest():
    p = manifest_path()
    if not os.path.exists(p):
        return {}
    m = re.search(r"const AUDIO = (\{.*\});", open(p, encoding="utf-8").read(), re.S)
    return json.loads(m.group(1)) if m else {}


def save_manifest(data):
    text = ("/* Озвучка сказок. narrator: minimax = нейроголос MiniMax, live = живая запись, "
            "tts = временный голос Windows. */\nconst AUDIO = "
            + json.dumps(data, ensure_ascii=False, indent=2) + ";\n")
    open(manifest_path(), "w", encoding="utf-8").write(text)


def load_stress():
    """Словарь ударений tools/udareniya.json: слово -> слово со знаком ударения."""
    path = os.path.join(ROOT, "tools", "udareniya.json")
    if not os.path.exists(path):
        return {}
    data = json.load(open(path, encoding="utf-8"))
    return {k.lower(): v for k, v in data.items() if not k.startswith("_")}


STRESS = load_stress()


def apply_stress(text):
    if not STRESS:
        return text
    # сначала сочетания с дефисом или пробелом («ку-ка-ре-ку») — заменяются как есть, без учёта регистра
    for key, repl in STRESS.items():
        if re.search(r"[-\s]", key):
            text = re.sub(re.escape(key),
                          lambda m: repl[0].upper() + repl[1:] if m.group(0)[0].isupper() else repl,
                          text, flags=re.IGNORECASE)

    def fix(m):
        word = m.group(0)
        repl = STRESS.get(word.lower())
        if not repl:
            return word
        return repl[0].upper() + repl[1:] if word[0].isupper() else repl

    # слово целиком; уже размеченные ударением (U+0301) не трогаем
    return re.sub(r"(?<![\ẃ])[А-Яа-яЁё]+(?![\ẃ])", fix, text)


def chunks_for(story):
    """Текст для озвучки, разбитый на куски < MAX_CHARS. Между абзацами — паузы <#x#>."""
    # tts_title — необязательное поле в data.js: как произносить название, если голос читает его неправильно
    spoken_title = story.get("tts_title", story["title"])
    parts = [apply_stress(f"{spoken_title}."), "<#0.8#>", apply_stress(f"{story['author']}."), "<#1.5#>"]
    for i, p in enumerate(story["text"]):
        if i:
            parts.append("<#1.0#>")
        parts.append(apply_stress(p))
    chunks, cur = [], ""
    for part in parts:
        if len(cur) + len(part) + 1 > MAX_CHARS and cur:
            chunks.append(cur.strip().removesuffix("<#1.0#>").strip())
            cur = ""
        cur += part + "\n"
    if cur.strip():
        chunks.append(cur.strip())
    return chunks


def speakable_len(text):
    return len(re.sub(r"<#[\d.]+#>", "", text))


def synthesize(key, text, opts):
    body = {
        "model": opts.model,
        "text": text,
        "stream": False,
        "language_boost": "Russian",
        "output_format": "hex",
        "voice_setting": {"voice_id": opts.voice, "speed": opts.speed, "vol": opts.vol, "pitch": opts.pitch},
        "audio_setting": {"sample_rate": 32000, "bitrate": 64000, "format": "mp3", "channel": 1},
    }
    if opts.soft:
        body["voice_modify"] = {"intensity": opts.soft}
    if opts.emotion and opts.emotion != "auto":
        body["voice_setting"]["emotion"] = opts.emotion
    req = urllib.request.Request(
        API_URL, data=json.dumps(body).encode("utf-8"), method="POST",
        headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json"},
    )
    try:
        with urllib.request.urlopen(req, timeout=300) as r:
            resp = json.loads(r.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        raise RuntimeError(f"HTTP {e.code}: {e.read().decode('utf-8', 'replace')[:300]}")
    base = resp.get("base_resp") or {}
    if base.get("status_code") != 0:
        hints = {1004: "ключ не подошёл — проверьте MINIMAX_API_KEY в tools/.env",
                 1008: "на балансе MiniMax нет денег — пополните баланс на platform.minimax.io",
                 1002: "слишком частые запросы — подождите минуту", 1039: "лимит запросов — подождите минуту",
                 2013: "неверные параметры (возможно, голос или модель недоступны)"}
        code = base.get("status_code")
        raise RuntimeError(f"MiniMax ответил ошибкой {code}: {base.get('status_msg')}"
                           + (f" ({hints[code]})" if code in hints else ""))
    audio = bytes.fromhex(resp["data"]["audio"])
    extra = resp.get("extra_info") or {}
    return audio, extra.get("audio_length", 0) / 1000.0, extra.get("usage_characters", 0)


def main():
    ap = argparse.ArgumentParser(description="Озвучка сказок голосом MiniMax")
    ap.add_argument("--only", help="id сказок через запятую")
    ap.add_argument("--trial", help="пробная озвучка одной сказки (id) в tools/voices/trial/, сайт не меняется")
    ap.add_argument("--force", action="store_true", help="переозвучить, даже если mp3 уже есть")
    ap.add_argument("--dry-run", action="store_true", help="ничего не отправлять, только посчитать символы и цену")
    for k, v in DEFAULTS.items():
        ap.add_argument(f"--{k}", type=type(v), default=v)
    opts = ap.parse_args()

    stories = {s["id"]: s for s in load_stories()}
    if opts.trial:
        ids = [opts.trial]
    elif opts.only:
        ids = [i.strip() for i in opts.only.split(",") if i.strip()]
    else:
        ids = list(stories)
    unknown = [i for i in ids if i not in stories]
    if unknown:
        sys.exit("Нет таких сказок: " + ", ".join(unknown))

    audio_dir = os.path.join(ROOT, "audio")
    if not opts.trial and not opts.force:
        ids = [i for i in ids if not os.path.exists(os.path.join(audio_dir, f"{i}.mp3"))]
    if not ids:
        print("Все выбранные сказки уже озвучены (mp3 есть). Для переозвучки добавьте --force.")
        return

    total = sum(speakable_len(c) for i in ids for c in chunks_for(stories[i]))
    tier = "turbo" if "turbo" in opts.model else "hd"
    cost = total / 1_000_000 * PRICE_PER_MILLION[tier]
    print(f"Сказок: {len(ids)}, символов: {total}, примерная цена: ${cost:.2f} "
          f"(голос {opts.voice}, модель {opts.model}, скорость {opts.speed})")
    if opts.dry_run:
        return

    key = load_env().get("MINIMAX_API_KEY", "")
    if not key or "вставьте" in key.lower():
        sys.exit("Нет ключа. Откройте файл site/tools/.env и вставьте ключ после MINIMAX_API_KEY=")

    manifest = load_manifest()
    used = 0
    for sid in ids:
        story = stories[sid]
        audio, seconds = b"", 0.0
        for chunk in chunks_for(story):
            part, sec, chars = synthesize(key, chunk, opts)
            audio += part
            seconds += sec
            used += chars
        if opts.trial:
            out_dir = os.path.join(ROOT, "tools", "voices", "trial")
            os.makedirs(out_dir, exist_ok=True)
            name = f"{sid}--{opts.label}.mp3" if opts.label else f"{sid}--{opts.voice}--speed{opts.speed}.mp3"
            open(os.path.join(out_dir, name), "wb").write(audio)
            print(f"Пробная запись: tools/voices/trial/{name} ({seconds:.0f} сек)")
        else:
            open(os.path.join(audio_dir, f"{sid}.mp3"), "wb").write(audio)
            manifest[sid] = {"file": f"audio/{sid}.mp3", "seconds": round(seconds), "narrator": "minimax"}
            save_manifest(manifest)  # сохраняем после каждой сказки — ничего не потеряется при обрыве
            print(f"Готово: {story['title']} ({seconds:.0f} сек)")
    print(f"Израсходовано символов: {used}")


if __name__ == "__main__":
    main()
