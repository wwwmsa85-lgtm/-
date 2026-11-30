"""Проверка живого сайта «Сказочный домик»: страницы, аудио, обложки, раскраски, защита служебных файлов.
Запуск из папки site:  python tools/check-live.py  → результат в ../проверка/check-live.json"""
import json, re, ssl, sys, time, urllib.request, urllib.error
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

BASE = "https://xn----7sbnkhdegqgke4a2gxc.xn--p1ai/"
OUT = Path(__file__).resolve().parents[2] / "проверка" / "check-live.json"
UA = {"User-Agent": "Mozilla/5.0 (site-check)"}


def fetch(url, method="GET", follow=True):
    t = time.time()
    req = urllib.request.Request(url, method=method, headers=UA)
    try:
        if follow:
            r = urllib.request.urlopen(req, timeout=30)
        else:
            class NoRedir(urllib.request.HTTPRedirectHandler):
                def redirect_request(self, *a, **k): return None
            r = urllib.request.build_opener(NoRedir).open(req, timeout=30)
        body = r.read() if method == "GET" else b""
        return {"url": url, "status": r.status, "ms": int((time.time() - t) * 1000),
                "type": r.headers.get("Content-Type", ""), "size": int(r.headers.get("Content-Length") or len(body)),
                "location": r.headers.get("Location", ""), "body": body}
    except urllib.error.HTTPError as e:
        return {"url": url, "status": e.code, "ms": int((time.time() - t) * 1000), "type": "", "size": 0,
                "location": e.headers.get("Location", ""), "body": b""}
    except Exception as e:
        return {"url": url, "status": 0, "ms": int((time.time() - t) * 1000), "type": "", "size": 0,
                "location": "", "body": b"", "error": str(e)[:120]}


def js_obj(text, name):
    m = re.search(r"const " + name + r"\s*=\s*", text)
    if not m: return None
    dec = json.JSONDecoder()
    return dec.raw_decode(text[m.end():])[0]


def main():
    res = {"checked_at": time.strftime("%Y-%m-%d %H:%M"), "groups": {}}

    def group(name, items):
        res["groups"][name] = [{k: v for k, v in it.items() if k != "body"} for it in items]

    home = fetch(BASE)
    html = home["body"].decode("utf-8", "replace")
    data_url = re.search(r'src="(js/data\.js\?v=[^"]+)"', html).group(1)
    man_url = re.search(r'src="(audio/manifest\.js\?v=[^"]+)"', html).group(1)
    data = fetch(BASE + data_url); man = fetch(BASE + man_url)
    dtext = data["body"].decode("utf-8", "replace"); mtext = man["body"].decode("utf-8", "replace")
    stories = js_obj(dtext, "STORIES") or []
    extras = js_obj(dtext, "EXTRAS") or {}
    audio = js_obj(mtext, "AUDIO") or {}

    # 1. Главные страницы и служебные файлы
    ver = re.search(r'css/style\.css\?v=(\d+)', html).group(1); res["version"] = ver
    core = ["", "index.html", "politika.html", "soglasie.html", "sitemap.xml", "robots.txt", "manifest.webmanifest", "sw.js",
            f"css/style.css?v={ver}", f"js/app.js?v={ver}", f"js/tale.js?v={ver}", f"js/sleep.js?v={ver}", data_url, man_url,
            "admin/", "api/index.php?a=me"]
    with ThreadPoolExecutor(8) as ex:
        items = list(ex.map(lambda p: fetch(BASE + p), core))
    for it, p in zip(items, core): it["name"] = p or "/"
    me = next(i for i in items if i["name"] == "api/index.php?a=me")
    try: me["json_ok"] = "user" in json.loads(me["body"])
    except Exception: me["json_ok"] = False
    group("Главные страницы и файлы", items)

    # 2. Страницы сказок (опубликованные, с аудио)
    pub = [s for s in stories if s.get("id") in audio]
    def tale(s):
        r = fetch(BASE + f"skazka/{s['id']}.html")
        b = r["body"].decode("utf-8", "replace")
        r["name"] = s.get("title", s["id"]); r["kind"] = s.get("kind", "tale")
        r["has_player"] = 'id="tpPlay"' in b and "tale.js" in b
        m = re.search(r'<audio id="tpAudio" src="\.\./([^"]+)"', b)
        r["audio_in_page"] = m.group(1) if m else ""
        return r
    with ThreadPoolExecutor(8) as ex:
        tales = list(ex.map(tale, pub))
    group("Страницы сказок", tales)

    # 3. Аудиофайлы
    def aud(kv):
        k, v = kv
        r = fetch(BASE + v["file"], "HEAD"); r["name"] = k; r["seconds"] = v.get("seconds")
        r["is_mp3"] = "audio" in r["type"] or r["url"].endswith(".mp3")
        return r
    with ThreadPoolExecutor(8) as ex:
        auds = list(ex.map(aud, audio.items()))
    group("Аудиофайлы сказок", auds)

    # 4. Обложки
    covers = [(s["id"], s["cover"]) for s in stories if s.get("cover") and s.get("id") in audio]
    with ThreadPoolExecutor(8) as ex:
        cov = list(ex.map(lambda kv: dict(fetch(BASE + kv[1], "HEAD"), name=kv[0]), covers))
    group("Обложки", cov)

    # 5. Файлы разделов (раскраски, озвучка карточек)
    files = []
    def walk(o, sec):
        if isinstance(o, dict):
            for k, v in o.items():
                if isinstance(v, str) and re.match(r"^(coloring|audio|covers|extras)/[^ ]+\.(pdf|png|svg|mp3|jpg|webp)$", v):
                    files.append((sec, v))
                else: walk(v, sec)
        elif isinstance(o, list):
            for v in o: walk(v, sec)
    for sec, v in extras.items(): walk(v, sec)
    with ThreadPoolExecutor(8) as ex:
        ext = list(ex.map(lambda kv: dict(fetch(BASE + kv[1], "HEAD"), name=f"{kv[0]}: {kv[1]}"), files))
    group("Файлы разделов", ext)
    res["sections"] = {k: (len(v) if isinstance(v, list) else len(v.get("items", v)) if isinstance(v, dict) else 0)
                       for k, v in extras.items()}
    res["kinds"] = {}
    for s in pub: res["kinds"][s.get("kind", "tale")] = res["kinds"].get(s.get("kind", "tale"), 0) + 1

    # 6. Карта сайта
    sm = fetch(BASE + "sitemap.xml")["body"].decode("utf-8", "replace")
    locs = re.findall(r"<loc>([^<]+)</loc>", sm)
    with ThreadPoolExecutor(8) as ex:
        smr = list(ex.map(lambda u: dict(fetch(u, "HEAD"), name=u.replace(BASE, "/")), locs))
    group("Адреса из карты сайта", smr)

    # 7. Защита: эти адреса должны быть закрыты
    secret = ["api/_inc/config.local.php", "api/data/content.json", "api/_inc/content.php", "api/data/skazki.sqlite",
              "tools/.env", ".env", ".git/config", "api/admin.php?a=state"]
    sec = []
    for p in secret:
        r = fetch(BASE + p); r["name"] = p
        b = r["body"][:400].decode("utf-8", "replace")
        r["closed"] = r["status"] in (401, 403, 404) or (p.startswith("api/admin.php") and ("err" in b or "auth" in b.lower() or "вход" in b.lower()))
        r["preview"] = b[:120] if r["status"] == 200 else ""
        sec.append(r)
    group("Закрытые служебные файлы", sec)

    # 8. Переадресации
    red = []
    for u in ["http://xn----7sbnkhdegqgke4a2gxc.xn--p1ai/", "https://skazochni-domik.ru/", "http://skazochni-domik.ru/",
              "https://www.xn----7sbnkhdegqgke4a2gxc.xn--p1ai/"]:
        r = fetch(u, follow=False); r["name"] = u; red.append(r)
    group("Переадресации", red)

    OUT.parent.mkdir(exist_ok=True)
    OUT.write_text(json.dumps(res, ensure_ascii=False, indent=1), encoding="utf-8")
    for g, its in res["groups"].items():
        bad = [i for i in its if not (200 <= i["status"] < 400)]
        print(f"{g}: {len(its)}, с ошибкой {len(bad)}", [ (i['name'], i['status']) for i in bad][:8])
    print("kinds", res["kinds"], "sections", res["sections"])


if __name__ == "__main__":
    main()
