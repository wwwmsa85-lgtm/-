# -*- coding: utf-8 -*-
"""Получение и обновление OAuth-токена Яндекса для API Директа.

Шаги (их выполняет Claude, владелец только входит в Яндекс):
  1) python реклама/direct_auth.py app <ClientID> <ClientSecret>   — сохранить данные приложения
  2) python реклама/direct_auth.py url                               — ссылка на разрешение доступа
     (открыть её в браузере, нажать «Разрешить», скопировать код подтверждения)
  3) python реклама/direct_auth.py code <КОД>                        — обменять код на токены
  4) python реклама/direct_auth.py check                             — проверить связь с Директом
  python реклама/direct_auth.py refresh                              — обновить токен вручную

Токены пишутся в реклама/.env и никогда не печатаются.
"""
import datetime
import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from direct_api import load_env, save_env  # noqa: E402

TOKEN_URL = "https://oauth.yandex.ru/token"


def _token_request(fields):
    env = load_env()
    fields = dict(fields, client_id=env["YANDEX_CLIENT_ID"], client_secret=env["YANDEX_CLIENT_SECRET"])
    req = urllib.request.Request(TOKEN_URL, data=urllib.parse.urlencode(fields).encode(),
                                 headers={"Content-Type": "application/x-www-form-urlencoded"})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return json.loads(r.read().decode())
    except urllib.error.HTTPError as e:
        return json.loads(e.read().decode() or "{}")


def _store(data):
    if "access_token" not in data:
        print("Ошибка Яндекс OAuth:", data.get("error"), data.get("error_description"))
        return False
    exp = datetime.date.today() + datetime.timedelta(seconds=int(data.get("expires_in", 0)))
    upd = {"YANDEX_DIRECT_TOKEN": data["access_token"], "YANDEX_TOKEN_EXPIRES": exp.isoformat()}
    if data.get("refresh_token"):
        upd["YANDEX_REFRESH_TOKEN"] = data["refresh_token"]
    save_env(upd)
    return exp


def refresh(quiet=False):
    rt = load_env().get("YANDEX_REFRESH_TOKEN")
    if not rt:
        return False
    exp = _store(_token_request({"grant_type": "refresh_token", "refresh_token": rt}))
    if exp and not quiet:
        print("Токен обновлён, действует до", exp)
    return bool(exp)


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    cmd = sys.argv[1] if len(sys.argv) > 1 else ""
    if cmd == "app":
        save_env({"YANDEX_CLIENT_ID": sys.argv[2], "YANDEX_CLIENT_SECRET": sys.argv[3]})
        print("Данные приложения сохранены в реклама/.env")
    elif cmd == "url":
        cid = load_env()["YANDEX_CLIENT_ID"]
        print("https://oauth.yandex.ru/authorize?response_type=code&force_confirm=yes&client_id=" + cid)
    elif cmd == "code":
        exp = _store(_token_request({"grant_type": "authorization_code", "code": sys.argv[2]}))
        if exp:
            print("Токен получен и сохранён, действует до", exp,
                  "| refresh_token:", "есть" if load_env().get("YANDEX_REFRESH_TOKEN") else "нет")
    elif cmd == "refresh":
        if not refresh():
            print("Не удалось обновить токен — получите новый: url → code")
    elif cmd == "check":
        from direct_api import v5, LAST_UNITS  # noqa
        import direct_api
        try:
            res = v5("campaigns", "get", {"SelectionCriteria": {}, "FieldNames": ["Id", "Name", "Type", "State"]})
        except RuntimeError as e:
            if ": 58 " in str(e):
                print("Токен работает, но заявка на доступ к API ещё не одобрена (ошибка 58). "
                      "Статус: direct.yandex.ru → Инструменты → API → «Мои заявки».")
                sys.exit(2)
            raise
        camps = res.get("Campaigns", [])
        print("Связь с Директом есть. Кампаний:", len(camps))
        for c in camps:
            print(" ", c["Id"], c.get("Type"), c.get("State"), c["Name"])
        print("Баллы API (потрачено/осталось/лимит):", direct_api.LAST_UNITS)
    else:
        print(__doc__)


if __name__ == "__main__":
    main()
