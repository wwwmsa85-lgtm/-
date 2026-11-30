"""Собирает отдельные страницы сказок для «Сказочного домика».

Создаёт:
  skazka/<id>.html      — страница каждой озвученной сказки (текст, кнопка «Слушать», похожие сказки)
  index.html            — список «Все сказки» между метками TALES-LIST (ссылки для Яндекса и Google)
  sitemap.xml, robots.txt — если в tools/site-config.json указан адрес сайта (base_url)

Запуск из папки site:  python tools/build-pages.py
Запускать после добавления сказок или озвучки.
"""
import html
import json
import os
import re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def read(path):
    return open(os.path.join(ROOT, path), encoding="utf-8").read()


def write(path, text):
    full = os.path.join(ROOT, path)
    os.makedirs(os.path.dirname(full), exist_ok=True)
    open(full, "w", encoding="utf-8", newline="\n").write(text)


def load_js_json(path, var, end=None):
    src = read(path)
    pat = rf"const {var} = (\[.*?\]|\{{.*?\}});" + (rf"\s*{re.escape(end)}" if end else r"\s*(?:\n|$)")
    m = re.search(pat, src, re.S)
    if not m:
        raise SystemExit(f"Не нашёл {var} в {path}")
    return json.loads(m.group(1))


# Плеер прямо на странице сказки (как в api/_inc/content.php → tale_player)
PLAYER = '''      <div class="tale__listen tp" id="tp" data-id="{sid}" data-title="{title}" data-sec="{sec}" data-art="{art}">
        <audio id="tpAudio" src="../{file}" preload="auto"></audio>
        <button class="btn btn--main tp-play" id="tpPlay" type="button" aria-label="Слушать">
          <svg class="tp-i-play" width="26" height="26" viewBox="0 0 24 24" fill="currentColor"><path d="M7 4.5v15l13-7.5z"/></svg><svg class="tp-i-pause" width="26" height="26" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>
          <span id="tpLabel">{listen}</span>
        </button>
        <div class="tp-bar">
          <button class="ctrl" id="tpBack" type="button" aria-label="Назад 15 секунд"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/><text x="12" y="15.5" font-size="7" fill="currentColor" stroke="none" text-anchor="middle" font-family="Nunito" font-weight="800">15</text></svg></button>
          <span class="tp-time" id="tpCur">0:00</span>
          <input class="seek tp-seek" id="tpSeek" type="range" min="0" max="1000" value="0" aria-label="Перемотка">
          <span class="tp-time" id="tpDur">{dur}</span>
          <button class="ctrl" id="tpFwd" type="button" aria-label="Вперёд 15 секунд"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/><text x="12" y="15.5" font-size="7" fill="currentColor" stroke="none" text-anchor="middle" font-family="Nunito" font-weight="800">15</text></svg></button>
        </div>
        <a class="tp-more" href="../#{sid}">Слушать на главной — с таймером сна и сказками подряд</a>
      </div>
      <script src="../js/tale.js?v={ver}" defer></script>'''


def main():
    stories = load_js_json("js/data.js", "STORIES", "// END STORIES")
    collections = {c["id"]: c for c in load_js_json("js/data.js", "COLLECTIONS")}
    audio = load_js_json("audio/manifest.js", "AUDIO")
    config_path = os.path.join(ROOT, "tools", "site-config.json")
    config = json.load(open(config_path, encoding="utf-8")) if os.path.exists(config_path) else {}
    base = (config.get("base_url") or "").rstrip("/")

    metrika_path = os.path.join(ROOT, "tools", "metrika.html")   # счётчик Яндекс Метрики
    metrika = open(metrika_path, encoding="utf-8").read().rstrip("\n") if os.path.exists(metrika_path) else ""
    index_src = read("index.html")
    ver = (re.search(r"style\.css\?v=(\d+)", index_src) or [None, "1"])[1]
    tales = [s for s in stories if s["id"] in audio and not s.get("hidden")]
    esc = lambda s: html.escape(str(s), quote=True)

    def cover(s, cls):
        # своя картинка (загружается в админке) или значок на цветном фоне — как в api/_inc/content.php
        if s.get("cover"):
            return f'<div class="{cls} {esc(s["bg"])} has-cover" style="background-image:url(\'../{esc(s["cover"])}\')"></div>'
        return f'<div class="{cls} {esc(s["bg"])}">{esc(s["emoji"])}</div>'

    def minutes(sid):
        sec = audio[sid].get("seconds") or 0
        return max(1, round(sec / 60)) if sec else None

    for i, s in enumerate(tales):
        sid = s["id"]
        mins = minutes(sid)
        plain = " ".join(s["text"]).replace("\n", " ")
        desc = f"Аудиосказка «{s['title']}» ({s['author'].lower() if s['author'].startswith(('Русская', 'Украинская')) else s['author']}) — слушать онлайн бесплатно" \
               + (f", {mins} мин" if mins else "") + ". " + plain[:120].rsplit(" ", 1)[0] + "…"
        tags = "".join(f'<span class="chip">{collections[t]["emoji"]} {esc(collections[t]["title"])}</span>'
                       for t in s["tags"] if t in collections)
        text = "".join(f"<p>{esc(p)}</p>" for p in s["text"])
        # похожие: с общими подборками, иначе соседние
        others = [o for o in tales if o["id"] != sid and set(o["tags"]) & set(s["tags"])][:3]
        if len(others) < 3:
            others += [o for o in tales if o["id"] != sid and o not in others][: 3 - len(others)]
        more = "".join(f'''
        <a class="story" href="{o['id']}.html">
          {cover(o, "story__img")}
          <div class="story__body"><div class="story__title">{esc(o['title'])}</div>
          <div class="story__meta">{minutes(o['id']) or ''} мин</div></div>
        </a>''' for o in others)
        canonical = f'<link rel="canonical" href="{base}/skazka/{sid}.html">\n  ' if base else ""
        og_url = f'<meta property="og:url" content="{base}/skazka/{sid}.html">\n  ' if base else ""
        og_img = f'<meta property="og:image" content="{base}/{esc(s.get("cover") or "icons/icon-512.png")}">\n  ' if base else ""
        ld = {
            "@context": "https://schema.org", "@type": "AudioObject",
            "name": s["title"], "description": desc, "inLanguage": "ru",
            "contentUrl": (f"{base}/" if base else "../") + audio[sid]["file"],
            "encodingFormat": "audio/mpeg",
            "duration": f"PT{audio[sid].get('seconds', 0)}S",
            "author": {"@type": "Organization" if s["author"].startswith(("Русская", "Украинская")) else "Person", "name": s["author"]},
            "audience": {"@type": "PeopleAudience", "suggestedMaxAge": 7},
        }
        sec = int(audio[sid].get("seconds") or 0)
        player = PLAYER.format(sid=esc(sid), title=esc(s["title"]), file=esc(audio[sid]["file"]), sec=sec,
                               dur=f"{sec // 60}:{sec % 60:02d}", art=esc(f"{base}/icons/icon-512.png" if base else "../icons/icon-512.png"),
                               listen="Слушать сказку", ver=ver)
        page = f"""<!DOCTYPE html>
<!-- Эта страница создана автоматически скриптом tools/build-pages.py — правьте js/data.js, а не этот файл. -->
<html lang="ru">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <meta name="theme-color" content="#17153a">
  <title>{esc(s['title'])} — слушать аудиосказку онлайн | Сказочный домик</title>
  <meta name="description" content="{esc(desc)}">
  {canonical}<meta property="og:type" content="article">
  <meta property="og:title" content="{esc(s['title'])} — аудиосказка | Сказочный домик">
  <meta property="og:description" content="{esc(desc)}">
  {og_url}{og_img}<link rel="manifest" href="../manifest.webmanifest">
  <link rel="icon" href="../icons/favicon.png" type="image/png">
  <link rel="apple-touch-icon" href="../icons/apple-touch-icon.png">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Comfortaa:wght@700&family=Nunito:wght@400;700;800&display=swap" rel="stylesheet">
  <link rel="stylesheet" href="../css/style.css?v={ver}">
  <script type="application/ld+json">{json.dumps(ld, ensure_ascii=False)}</script>
</head>
<body style="padding-bottom: 20px">
{metrika}
  <header class="header">
    <div class="container header__inner">
      <a class="logo" href="../">
        <svg class="logo__mark" viewBox="0 0 40 40" aria-hidden="true">
          <path d="M6 19 20 7l14 12" fill="none" stroke="#f5b04a" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
          <path d="M10 17v15a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V17" fill="#f1efff"/>
          <rect x="16.5" y="21" width="7" height="7" rx="1.5" fill="#f5b04a"/>
          <path d="M20 21v7M16.5 24.5h7" stroke="#f1efff" stroke-width="1.2"/>
          <path d="M33 3.5a4.5 4.5 0 1 0 3.5 7.3A3.6 3.6 0 0 1 33 3.5z" fill="#f5b04a"/>
        </svg>
        <span class="logo__text">Сказочный <span>домик</span></span>
      </a>
    </div>
  </header>
  <!-- Меню слева (на телефоне — панель внизу) -->
  <nav class="sidebar" id="sidebar" aria-label="Меню">
    <a class="side-link" href="../#/" data-view="home"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 11 12 4l9 7"/><path d="M5 10v9a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1v-9"/></svg><span>Главная</span></a>
    <a class="side-link" href="../#/my" data-view="my"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20s-7-4.3-8.8-8.5C2 8.4 4 5.5 7 5.5c1.9 0 3.2 1 4 2.2.8-1.2 2.1-2.2 4-2.2 3 0 5 2.9 3.8 6C19 15.7 12 20 12 20z"/></svg><span>Мои сказки</span></a>
    <a class="side-link side-link--cats" href="../#/cats" data-view="cats"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg><span>Категории</span></a>
    <a class="side-link" href="../#/sub" data-view="sub"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m12 3 2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.4 6.8 19.1l1-5.8L3.5 9.2l5.9-.9z"/></svg><span>Подписка</span></a>
    <a class="side-link" href="../#/login" data-view="login"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/></svg><span id="accLabel">Войти</span></a>
    <div class="side-cats" aria-label="Категории">
      <div class="side-title">Категории</div>
      <a class="cat-link" href="../#/" data-cat="skazki"><span class="cat-link__ico" aria-hidden="true">📚</span><span>Сказки</span></a>
      <a class="cat-link" href="../#/c/lullabies" data-cat="lullabies"><span class="cat-link__ico" aria-hidden="true">🌙</span><span>Колыбельные</span></a>
      <a class="cat-link" href="../#/c/sleep" data-cat="sleep"><span class="cat-link__ico" aria-hidden="true">🌧</span><span>Звуки для сна</span></a>
      <a class="cat-link" href="../#/c/coloring" data-cat="coloring"><span class="cat-link__ico" aria-hidden="true">🎨</span><span>Раскраски</span></a>
      <a class="cat-link" href="../#/c/riddles" data-cat="riddles"><span class="cat-link__ico" aria-hidden="true">❓</span><span>Загадки</span></a>
      <a class="cat-link" href="../#/c/fables" data-cat="fables"><span class="cat-link__ico" aria-hidden="true">🦊</span><span>Басни</span></a>
      <a class="cat-link" href="../#/c/alphabet" data-cat="alphabet"><span class="cat-link__ico" aria-hidden="true">🔤</span><span>Алфавит</span></a>
      <a class="cat-link" href="../#/c/numbers" data-cat="numbers"><span class="cat-link__ico" aria-hidden="true">🔢</span><span>Цифры</span></a>
      <a class="cat-link" href="../#/c/animals" data-cat="animals"><span class="cat-link__ico" aria-hidden="true">🐮</span><span>Голоса животных</span></a>
      <a class="cat-link" href="../#/c/rhymes" data-cat="rhymes"><span class="cat-link__ico" aria-hidden="true">👐</span><span>Потешки и стихи</span></a>
    </div>
  </nav>
  <main class="container">
    <article class="tale">
      <nav class="crumbs"><a href="../">Все сказки</a> / {esc(s['title'])}</nav>
      {cover(s, "tale__cover")}
      <h1>{esc(s['title'])}</h1>
      <p class="tale__meta">{esc(s['author'])}{f' · {mins} мин' if mins else ''} · аудиосказка</p>
{player}
      <div class="tale__tags">{tags}</div>
      <div class="tale__text">{text}</div>
      <aside class="ad-slot" data-ad="tale" hidden aria-label="Реклама"><div class="ad-slot__label">Реклама</div><div class="ad-slot__box"></div></aside>
      <script src="../js/ads.js?v={ver}" defer></script>
      <section class="tale__more">
        <h2>Послушайте ещё</h2>
        <div class="stories">{more}
        </div>
      </section>
    </article>
    <footer class="footer">© «Сказочный домик» — аудиосказки для детей на ночь</footer>
  </main>
</body>
</html>
"""
        write(f"skazka/{sid}.html", page)

    # список всех сказок на главной
    items = "\n".join(f'        <li><a href="skazka/{s["id"]}.html">{esc(s["title"])}</a></li>' for s in tales)
    block = f"<!-- TALES-LIST:START (генерирует tools/build-pages.py) -->\n      <ul>\n{items}\n      </ul>\n      <!-- TALES-LIST:END -->"
    new_index, n = re.subn(r"<!-- TALES-LIST:START.*?<!-- TALES-LIST:END -->", block, index_src, flags=re.S)
    if n != 1:
        raise SystemExit("В index.html не нашёл метки TALES-LIST")
    write("index.html", new_index)

    # удалить страницы сказок, которых больше нет
    for f in os.listdir(os.path.join(ROOT, "skazka")):
        if f.endswith(".html") and f[:-5] not in audio:
            os.remove(os.path.join(ROOT, "skazka", f))

    if base:
        urls = [f"{base}/"] + [f"{base}/skazka/{s['id']}.html" for s in tales]
        write("sitemap.xml", '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
              + "".join(f"  <url><loc>{u}</loc></url>\n" for u in urls) + "</urlset>\n")
        write("robots.txt", f"User-agent: *\nDisallow: /tools/\nDisallow: /admin/\nDisallow: /api/\nSitemap: {base}/sitemap.xml\n")
    print(f"Страниц сказок: {len(tales)}; sitemap: {'да' if base else 'нет (не указан base_url в tools/site-config.json)'}")


if __name__ == "__main__":
    main()
