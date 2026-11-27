"""Поднять номер версии файлов сайта, чтобы браузеры и установленное приложение загрузили свежие версии.

Меняет ?v=N в index.html и sw.js, SHELL_VERSION в sw.js, затем пересобирает страницы сказок.
Запускать после ЛЮБЫХ изменений css/js/data.js/озвучки (из папки site):  python tools/bump-version.py
"""
import os
import re
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def main():
    idx = os.path.join(ROOT, "index.html")
    sw = os.path.join(ROOT, "sw.js")
    t = open(idx, encoding="utf-8").read()
    # только числовые версии (у js/data.js и audio/manifest.js версия — хэш, её ставит сборка страниц)
    cur = max(int(x) for x in re.findall(r"\?v=(\d+)\"", t))
    new = cur + 1
    t = re.sub(r"\?v=\d+\"", f"?v={new}\"", t)
    open(idx, "w", encoding="utf-8", newline="\n").write(t)
    s = open(sw, encoding="utf-8").read()
    s = re.sub(r"\?v=\d+", f"?v={new}", s)
    s = re.sub(r'SHELL_VERSION = "shell-v\d+"', f'SHELL_VERSION = "shell-v{new}"', s)
    open(sw, "w", encoding="utf-8", newline="\n").write(s)
    print(f"Версия: {cur} -> {new}")
    subprocess.run([sys.executable, "-I", os.path.join(ROOT, "tools", "build-pages.py")], check=True)


if __name__ == "__main__":
    main()
