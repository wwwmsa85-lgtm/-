"""Собирает архив сайта для загрузки на хостинг: только то, что нужно посетителям.

Не попадают: tools/ (скрипты, ключ .env, пробы голосов), заметки, служебные файлы.
Результат: ../для-загрузки/skazochny-domik-site.zip (папка рядом с site, в git не сохраняется).
Запуск из папки site:  python tools/make-upload-zip.py
Перед сборкой обновляет страницы сказок (tools/build-pages.py), чтобы всё было свежим.

Когда сайт уже ведётся через админку (/admin/), сказки, озвучка и обложки живут на хостинге.
Тогда для обновления кода собирайте архив с ключом --code: в него НЕ попадут js/data.js, audio/, covers/,
skazka/, sitemap.xml, robots.txt — то, что делает админка. После загрузки нажмите в админке
«Сайт → Пересобрать страницы».
"""
import os
import subprocess
import sys
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_DIR = os.path.join(os.path.dirname(ROOT), "для-загрузки")
INCLUDE_DIRS = ["css", "fonts", "js", "audio", "icons", "skazka", "api", "admin", "covers", "coloring"]
INCLUDE_FILES = ["index.html", "politika.html", "soglasie.html", "manifest.webmanifest", "sw.js", "robots.txt", "sitemap.xml", ".htaccess"]
SKIP_EXT = {".wav", ".py", ".ps1", ".md", ".log", ".sqlite"}
# Никогда не выкладывать: пароль базы и локальную тестовую базу
SKIP_NAMES = {"config.local.php"}
# То, что создаёт и меняет админка на хостинге (в режиме --code не перезаписываем)
CONTENT = ("js/data.js", "audio/", "covers/", "skazka/", "sitemap.xml", "robots.txt")


def skip(arc, code_only):
    if arc.startswith("api/data/") and arc != "api/data/.htaccess":
        return True   # данные кабинета и админки (база, сказки, резервные копии) — только на хостинге
    return code_only and arc.startswith(CONTENT)


def main():
    code_only = "--code" in sys.argv
    if not code_only:
        subprocess.run([sys.executable, "-I", os.path.join(ROOT, "tools", "build-pages.py")], check=True)
    os.makedirs(OUT_DIR, exist_ok=True)
    out = os.path.join(OUT_DIR, "skazochny-domik-code.zip" if code_only else "skazochny-domik-site.zip")
    count, size = 0, 0
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        for f in INCLUDE_FILES:
            p = os.path.join(ROOT, f)
            if os.path.exists(p) and not skip(f, code_only):
                z.write(p, f); count += 1; size += os.path.getsize(p)
        for d in INCLUDE_DIRS:
            for root, _, files in os.walk(os.path.join(ROOT, d)):
                for f in files:
                    if os.path.splitext(f)[1].lower() in SKIP_EXT or f in SKIP_NAMES or "sqlite" in f:
                        continue
                    p = os.path.join(root, f)
                    arc = os.path.relpath(p, ROOT).replace(os.sep, "/")
                    if skip(arc, code_only):
                        continue
                    z.write(p, arc); count += 1; size += os.path.getsize(p)
        # словарь ударений — для первого запуска админки (дальше он живёт в админке)
        stress = os.path.join(ROOT, "tools", "udareniya.json")
        if os.path.exists(stress):
            z.write(stress, "api/_inc/udareniya.json"); count += 1
    print(f"Архив: {out}")
    if code_only:
        print("Режим --code: сказки, озвучка и обложки не входят. После загрузки: админка, вкладка «Сайт», кнопка «Пересобрать страницы».")
    print(f"Файлов: {count}, размер сайта: {size / 1024 / 1024:.1f} МБ, архив: {os.path.getsize(out) / 1024 / 1024:.1f} МБ")


if __name__ == "__main__":
    main()
