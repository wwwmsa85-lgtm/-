"""Скачивает PHP 8.2 (как на хостинге Timeweb) для проверки личного кабинета на этом компьютере.

Источник — официальный windows.php.net, файл сверяется по контрольной сумме SHA-256.
Ничего не устанавливается в систему: PHP распаковывается в указанную папку (по умолчанию ../.php82, в git не попадает).
Запуск из папки site:  python tools/get-php.py [папка]
"""
import hashlib
import os
import re
import sys
import urllib.request
import zipfile

URL = "https://windows.php.net/downloads/releases/php-8.2.35-1-nts-Win32-vs16-x64.zip"
SHA256 = "ebe75134c03869826cb1714d31fd5eb96afefa6d9fd35d786971c03020e7bce2"
EXTENSIONS = ["pdo_sqlite", "sqlite3", "pdo_mysql", "mbstring", "openssl", "curl", "fileinfo"]
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def main():
    dst = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(ROOT), ".php82"))
    if os.path.exists(os.path.join(dst, "php.exe")):
        print("PHP уже есть:", os.path.join(dst, "php.exe"))
        return
    print("Скачиваю", URL)
    try:
        data = urllib.request.urlopen(urllib.request.Request(URL, headers={"User-Agent": "Mozilla/5.0"}), timeout=300).read()
    except Exception as e:
        sys.exit(f"Не получилось скачать ({e}). Если версия устарела, возьмите новую 8.2.x на windows.php.net "
                 "и обновите URL и SHA256 в этом скрипте (список: downloads/releases/releases.json).")
    if hashlib.sha256(data).hexdigest() != SHA256:
        sys.exit("Контрольная сумма НЕ совпала — файл не сохранён.")
    os.makedirs(dst, exist_ok=True)
    tmp = os.path.join(dst, "_php.zip")
    open(tmp, "wb").write(data)
    zipfile.ZipFile(tmp).extractall(dst)
    os.remove(tmp)
    ini = open(os.path.join(dst, "php.ini-development"), encoding="utf-8", errors="replace").read()
    ini = ini.replace(';extension_dir = "ext"', 'extension_dir = "ext"')
    for ext in EXTENSIONS:
        ini = re.sub(rf"^;extension={ext}\s*$", f"extension={ext}", ini, flags=re.M)
    ini = ini.replace(";date.timezone =", "date.timezone = Europe/Moscow")
    open(os.path.join(dst, "php.ini"), "w", encoding="utf-8").write(ini)
    print("Готово:", os.path.join(dst, "php.exe"))


if __name__ == "__main__":
    main()
