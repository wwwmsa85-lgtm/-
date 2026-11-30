# -*- coding: utf-8 -*-
"""Выкладка сайта на хостинг Timeweb по SSH — без ручной работы владельца.

Запуск из корня проекта:
    python site/tools/deploy.py            — только код (архив --code; сказки из админки не трогает)
    python site/tools/deploy.py --full     — полный архив (ТОЛЬКО если админка не используется)
    python site/tools/deploy.py --no-zip   — выложить уже собранный архив из для-загрузки/

Что делает: собирает архив (make-upload-zip.py), делает резервную копию public_html на сервере
(~/backups/before-deploy-*.tgz, без audio/), загружает архив, распаковывает с заменой, удаляет архив,
пересобирает страницы (как кнопка «Пересобрать страницы» в админке) и проверяет сайт.
Перед запуском: python site/tools/bump-version.py (новые ?v= у файлов).

Доступ: SSH-ключ ~/.ssh/timeweb_skazki (без пароля), логин cs626698@vh474.timeweb.ru.
Откат: ssh … 'cd ~/public_html && tar xzf ~/backups/<файл>.tgz'
"""
import os
import subprocess
import sys
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
HOST = "cs626698@vh474.timeweb.ru"
KEY = os.path.expanduser("~/.ssh/timeweb_skazki")
SSH = ["ssh", "-i", KEY, "-o", "IdentitiesOnly=yes", "-o", "BatchMode=yes", "-o", "ConnectTimeout=20", HOST]
SITE = "https://xn----7sbnkhdegqgke4a2gxc.xn--p1ai/"
REBUILD = ('cd ~/public_html/api && test -f data/content.json && php -r \'$_SERVER["REQUEST_METHOD"]="CLI"; '
           'require "_inc/lib.php"; require "_inc/content.php"; $c = content_update(fn($c) => $c); '
           'echo "страницы пересобраны: ", count($c["stories"] ?? []), " записей\\n";\' || echo "админка не запущена — пересборка не нужна"')


def run(cmd, **kw):
    print("›", " ".join(cmd) if isinstance(cmd, list) else cmd)
    return subprocess.run(cmd, check=True, **kw)


def check_ssh():
    """Timeweb не отвечает по SSH на зарубежные адреса (VPN, например Happ): соединение висит без «баннера».
    Проверяем заранее и объясняем по-русски, а не падаем с непонятной ошибкой."""
    r = subprocess.run(SSH[:-1] + ["-o", "ConnectTimeout=15", HOST, "echo ok"], capture_output=True, text=True)
    if r.returncode == 0:
        return
    country = "?"
    try:
        import json
        info = json.load(urllib.request.urlopen("https://ipinfo.io/json", timeout=10))
        country = f"{info.get('country')} ({info.get('ip')}, {info.get('org', '')})"
    except Exception:
        pass
    sys.exit("Нет доступа к хостингу по SSH: " + (r.stderr.strip() or "без ответа") + "\n"
             f"Выход в интернет сейчас из страны: {country}.\n"
             "Если это не RU — включён VPN (Happ). Выключите его на время выкладки или добавьте в Happ\n"
             "прямое подключение для vh474.timeweb.ru / 92.53.96.212 (или «Россия — напрямую»). На сервере ничего не изменено.")


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    full = "--full" in sys.argv
    name = "skazochny-domik-site.zip" if full else "skazochny-domik-code.zip"
    zpath = os.path.join(ROOT, "для-загрузки", name)
    if "--no-zip" not in sys.argv:
        run([sys.executable, os.path.join(ROOT, "site", "tools", "make-upload-zip.py")] + ([] if full else ["--code"]))
    if not os.path.exists(zpath):
        sys.exit("Нет архива " + zpath)
    check_ssh()
    run(SSH + ["mkdir -p ~/backups && cd ~/public_html && tar czf ~/backups/before-deploy-$(date +%Y%m%d-%H%M%S).tgz "
               "--exclude=./audio . && ls -1t ~/backups | tail -n +11 | sed 's|^|~/backups/|' | xargs -r rm -f "
               "&& echo 'резервная копия готова'"])
    run(["scp", "-i", KEY, "-o", "IdentitiesOnly=yes", "-q", zpath, HOST + ":~/deploy.zip"])
    run(SSH + ["cd ~/public_html && unzip -o -q ~/deploy.zip && rm ~/deploy.zip && echo 'архив распакован'"])
    run(SSH + [REBUILD])
    html = urllib.request.urlopen(SITE, timeout=30).read().decode("utf-8", "replace")
    import re
    v = re.search(r"app\.js\?v=([0-9a-z]+)", html)
    print("Сайт отвечает, версия app.js на главной:", v.group(1) if v else "не найдена")


if __name__ == "__main__":
    main()
