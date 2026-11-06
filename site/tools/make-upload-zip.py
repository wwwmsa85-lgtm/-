"""Собирает архив сайта для загрузки на хостинг: только то, что нужно посетителям.

Не попадают: tools/ (скрипты, ключ .env, пробы голосов), заметки, служебные файлы.
Результат: ../для-загрузки/skazochny-domik-site.zip (папка рядом с site, в git не сохраняется).
Запуск из папки site:  python tools/make-upload-zip.py
Перед сборкой обновляет страницы сказок (tools/build-pages.py), чтобы всё было свежим.
"""
import os
import subprocess
import sys
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_DIR = os.path.join(os.path.dirname(ROOT), "для-загрузки")
INCLUDE_DIRS = ["css", "js", "audio", "icons", "skazka", "api"]
INCLUDE_FILES = ["index.html", "politika.html", "manifest.webmanifest", "sw.js", "robots.txt", "sitemap.xml", ".htaccess"]
SKIP_EXT = {".wav", ".py", ".ps1", ".md", ".log", ".sqlite"}
# Никогда не выкладывать: пароль базы и локальную тестовую базу
SKIP_NAMES = {"config.local.php"}


def main():
    subprocess.run([sys.executable, "-I", os.path.join(ROOT, "tools", "build-pages.py")], check=True)
    os.makedirs(OUT_DIR, exist_ok=True)
    out = os.path.join(OUT_DIR, "skazochny-domik-site.zip")
    count, size = 0, 0
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        for f in INCLUDE_FILES:
            p = os.path.join(ROOT, f)
            if os.path.exists(p):
                z.write(p, f); count += 1; size += os.path.getsize(p)
        for d in INCLUDE_DIRS:
            for root, _, files in os.walk(os.path.join(ROOT, d)):
                for f in files:
                    if os.path.splitext(f)[1].lower() in SKIP_EXT or f in SKIP_NAMES or "sqlite" in f:
                        continue
                    p = os.path.join(root, f)
                    arc = os.path.relpath(p, ROOT).replace(os.sep, "/")
                    z.write(p, arc); count += 1; size += os.path.getsize(p)
    print(f"Архив: {out}")
    print(f"Файлов: {count}, размер сайта: {size / 1024 / 1024:.1f} МБ, архив: {os.path.getsize(out) / 1024 / 1024:.1f} МБ")


if __name__ == "__main__":
    main()
