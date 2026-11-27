# -*- coding: utf-8 -*-
"""Клиент API Яндекс Директа (v5 JSON и v4 Live) для «Сказочного домика».

Пример:
    from direct_api import v5, v4, report
    v5("campaigns", "get", {"SelectionCriteria": {}, "FieldNames": ["Id", "Name", "State"]})
    v4("GetClientInfo")                       # методы Live 4 (финансы, Вордстат и т. п.)
    report({...})                             # сервис Reports, возвращает TSV-текст

Из командной строки:
    python реклама/direct_api.py campaigns get '{"SelectionCriteria":{},"FieldNames":["Id","Name"]}'

Токен берётся из реклама/.env и сам обновляется через refresh_token. Токен никогда не печатается.
"""
import json
import os
import sys
import time
import urllib.error
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
ENV = os.path.join(HERE, ".env")
V5 = "https://api.direct.yandex.com/json/v501/"
V4 = "https://api.direct.yandex.ru/live/v4/json/"
LAST_UNITS = None


def load_env():
    d = {}
    if os.path.exists(ENV):
        for line in open(ENV, encoding="utf-8"):
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                k, v = line.split("=", 1)
                d[k.strip()] = v.strip()
    return d


def save_env(updates):
    d = load_env()
    d.update({k: str(v) for k, v in updates.items()})
    with open(ENV, "w", encoding="utf-8") as f:
        f.write("# Секреты Яндекс Директа. Не в git, не в чат.\n")
        for k, v in d.items():
            f.write(f"{k}={v}\n")


def token():
    env = load_env()
    t = env.get("YANDEX_DIRECT_TOKEN")
    if not t:
        sys.exit("Нет токена в реклама/.env — запустите: python реклама/direct_auth.py")
    return t


def _post(url, body, headers):
    req = urllib.request.Request(url, data=json.dumps(body, ensure_ascii=False).encode("utf-8"),
                                 headers=headers, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=120) as r:
            return r.status, dict(r.headers), r.read().decode("utf-8")
    except urllib.error.HTTPError as e:
        return e.code, dict(e.headers), e.read().decode("utf-8", "replace")


def _refresh_and_retry():
    import direct_auth  # noqa
    return direct_auth.refresh(quiet=True)


def v5(service, method, params=None, _retry=True):
    """Вызов API v5. Возвращает result или бросает RuntimeError с текстом ошибки Директа."""
    global LAST_UNITS
    h = {"Authorization": "Bearer " + token(), "Accept-Language": "ru",
         "Content-Type": "application/json; charset=utf-8"}
    login = load_env().get("YANDEX_DIRECT_CLIENT_LOGIN")  # только для агентского режима
    if login:
        h["Client-Login"] = login
    code, hdr, text = _post(V5 + service.lower(), {"method": method, "params": params or {}}, h)
    LAST_UNITS = hdr.get("Units") or hdr.get("units")
    data = json.loads(text) if text.strip().startswith("{") else {"raw": text}
    if "error" in data:
        err = data["error"]
        if _retry and str(err.get("error_code")) in ("53", "513") and _refresh_and_retry():
            return v5(service, method, params, _retry=False)
        raise RuntimeError(f"Директ v5 {service}.{method}: {err.get('error_code')} "
                           f"{err.get('error_string')} — {err.get('error_detail')}")
    return data.get("result", data)


def v4(method, param=None, _retry=True):
    """Вызов API v4 Live (финансы, общий счёт, прогноз, Вордстат)."""
    body = {"method": method, "token": token(), "locale": "ru"}
    if param is not None:
        body["param"] = param
    code, hdr, text = _post(V4, body, {"Content-Type": "application/json; charset=utf-8"})
    data = json.loads(text)
    if "error_code" in data:
        if _retry and str(data["error_code"]) == "53" and _refresh_and_retry():
            return v4(method, param, _retry=False)
        raise RuntimeError(f"Директ v4 {method}: {data['error_code']} {data.get('error_str')} — "
                           f"{data.get('error_detail')}")
    return data.get("data", data)


def report(body, max_wait=300):
    """Сервис Reports: body = {"params": {...}}. Ждёт готовности, возвращает TSV-текст."""
    h = {"Authorization": "Bearer " + token(), "Accept-Language": "ru",
         "Content-Type": "application/json; charset=utf-8",
         "processingMode": "auto", "returnMoneyInMicros": "false",
         "skipReportHeader": "true", "skipReportSummary": "true"}
    start = time.time()
    while True:
        code, hdr, text = _post(V5 + "reports", body, h)
        if code == 200:
            return text
        if code in (201, 202):
            if time.time() - start > max_wait:
                raise RuntimeError("Отчёт не успел сформироваться — повторите позже с тем же ReportName")
            time.sleep(int(hdr.get("retryIn", hdr.get("RetryIn", 5)) or 5))
            continue
        raise RuntimeError(f"Reports: HTTP {code}: {text[:500]}")


if __name__ == "__main__":
    if len(sys.argv) < 3:
        print(__doc__)
        sys.exit(0)
    sys.stdout.reconfigure(encoding="utf-8")
    params = json.loads(sys.argv[3]) if len(sys.argv) > 3 else {}
    res = v5(sys.argv[1], sys.argv[2], params)
    print(json.dumps(res, ensure_ascii=False, indent=1))
    print("Баллы (потрачено/осталось/лимит):", LAST_UNITS, file=sys.stderr)
