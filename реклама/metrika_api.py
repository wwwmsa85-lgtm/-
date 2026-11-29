# -*- coding: utf-8 -*-
"""Клиент API Яндекс Метрики для «Сказочного домика» (тот же OAuth-токен, что и для Директа).

    from metrika_api import mget, mpost, mput, mdelete, stat, COUNTER
    mget(f"/management/v1/counter/{COUNTER}/goals")
    stat(metrics="ym:s:visits", dimensions="ym:s:lastTrafficSource", date1="7daysAgo")

Документация: https://yandex.ru/dev/metrika/ru/  (management — настройки, stat — отчёты, logs — сырые данные).
Из командной строки:  python реклама/metrika_api.py /management/v1/counter/114192297
"""
import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from direct_api import token  # noqa: E402

BASE = "https://api-metrika.yandex.net"
COUNTER = 114192297


def _req(method, path, body=None, params=None, _retry=True):
    url = BASE + path + ("?" + urllib.parse.urlencode(params) if params else "")
    data = json.dumps(body, ensure_ascii=False).encode("utf-8") if body is not None else None
    h = {"Authorization": "OAuth " + token()}
    if data is not None:
        h["Content-Type"] = "application/json; charset=utf-8"
    req = urllib.request.Request(url, data=data, headers=h, method=method)
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            txt = r.read().decode("utf-8")
            return json.loads(txt) if txt.strip() else {}
    except urllib.error.HTTPError as e:
        txt = e.read().decode("utf-8", "replace")
        if e.code == 403 and _retry and "token" in txt.lower():
            import direct_auth
            if direct_auth.refresh(quiet=True):
                return _req(method, path, body, params, _retry=False)
        raise RuntimeError(f"Метрика {method} {path}: HTTP {e.code}: {txt[:400]}")


def mget(path, **params):
    return _req("GET", path, params=params or None)


def mpost(path, body, **params):
    return _req("POST", path, body, params or None)


def mput(path, body, **params):
    return _req("PUT", path, body, params or None)


def mdelete(path):
    return _req("DELETE", path)


def stat(metrics, dimensions=None, date1="7daysAgo", date2="today", **extra):
    p = {"ids": COUNTER, "metrics": metrics, "date1": date1, "date2": date2, "accuracy": "full", "limit": 1000}
    if dimensions:
        p["dimensions"] = dimensions
    p.update(extra)
    return mget("/stat/v1/data", **p)


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    if len(sys.argv) < 2:
        print(__doc__)
    else:
        print(json.dumps(mget(sys.argv[1]), ensure_ascii=False, indent=1))
