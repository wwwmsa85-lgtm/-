# -*- coding: utf-8 -*-
"""Полная проверка подключения к Яндекс Директу (и Метрике/Аудиториям) через API.

Запуск:  python реклама/test_connection.py          — только чтение (ничего не меняет)
         python реклама/test_connection.py --write  — плюс проверка записи: создаёт черновик
                                                      кампании без объявлений и сразу удаляет его
Токен не печатается. Итог — таблица «проверка / результат».
"""
import datetime
import json
import os
import sys
import urllib.error
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import direct_api  # noqa: E402
from direct_api import v5, v4, report, load_env, token  # noqa: E402

COUNTER = 114192297  # счётчик Метрики сайта
RESULTS = []


def run(name, fn):
    try:
        info = fn()
        RESULTS.append(("OK", name, info or ""))
    except Exception as e:  # noqa: BLE001
        RESULTS.append(("ОШИБКА", name, str(e)[:300]))


def yget(url):
    req = urllib.request.Request(url, headers={"Authorization": "OAuth " + token()})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return json.loads(r.read().decode())
    except urllib.error.HTTPError as e:
        raise RuntimeError(f"HTTP {e.code}: {e.read().decode('utf-8', 'replace')[:200]}")


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    write = "--write" in sys.argv

    # --- Директ v5: чтение ---
    run("Clients.get (аккаунт)", lambda: (lambda c: f"логин {c['Login']}, валюта {c.get('Currency')}, "
                                           f"общий счёт: {c.get('Settings') and [s['Value'] for s in c['Settings'] if s['Option']=='SHARED_ACCOUNT_ENABLED']}")(
        v5("clients", "get", {"FieldNames": ["Login", "Currency", "Settings", "Restrictions"]})["Clients"][0]))
    run("Campaigns.get", lambda: f"кампаний: {len(v5('campaigns', 'get', {'SelectionCriteria': {}, 'FieldNames': ['Id', 'Name']}).get('Campaigns', []))}")
    run("AdGroups/Ads/Keywords (доступ к сервисам)", lambda: "сервисы отвечают" if all(
        isinstance(v5(s, "get", {"SelectionCriteria": {"CampaignIds": [1]}, "FieldNames": ["Id"]}), dict)
        for s in ("adgroups", "ads", "keywords")) else "")
    run("Sitelinks.get", lambda: f"наборов: {len(v5('sitelinks', 'get', {'FieldNames': ['Id']}).get('SitelinksSets', []))}")
    run("AdExtensions.get (уточнения)", lambda: f"уточнений: {len(v5('adextensions', 'get', {'SelectionCriteria': {}, 'FieldNames': ['Id']}).get('AdExtensions', []))}")
    run("AdImages.get (картинки)", lambda: f"картинок: {len(v5('adimages', 'get', {'SelectionCriteria': {}, 'FieldNames': ['AdImageHash']}).get('AdImages', []))}")
    run("NegativeKeywordSharedSets.get", lambda: f"наборов минус-фраз: {len(v5('negativekeywordsharedsets', 'get', {'SelectionCriteria': {'Ids': [1]}, 'FieldNames': ['Id']}).get('NegativeKeywordSharedSets', []))}")
    run("RetargetingLists.get", lambda: f"условий: {len(v5('retargetinglists', 'get', {'SelectionCriteria': {}, 'FieldNames': ['Id']}).get('RetargetingLists', []))}")
    run("Dictionaries.get (регионы)", lambda: f"регионов в справочнике: {len(v5('dictionaries', 'get', {'DictionaryNames': ['GeoRegions']})['GeoRegions'])}")
    run("Changes.checkDictionaries", lambda: "ok" if v5("changes", "checkDictionaries", {}) else "")
    run("KeywordsResearch.hasSearchVolume", lambda: (lambda r: f"«сказки на ночь»: {r}")(
        v5("keywordsresearch", "hasSearchVolume", {"SelectionCriteria": {"Keywords": ["сказки на ночь"], "RegionIds": [225]},
                                                    "FieldNames": ["Keyword", "AllDevices"]}).get("HasSearchVolumeResults")))

    # --- Отчёты ---
    def rep():
        today = datetime.date.today()
        body = {"params": {"SelectionCriteria": {"DateFrom": (today - datetime.timedelta(days=7)).isoformat(),
                                                 "DateTo": today.isoformat()},
                           "FieldNames": ["Date", "Impressions", "Clicks", "Cost"],
                           "ReportName": f"test-{today.isoformat()}-{datetime.datetime.now():%H%M%S}",
                           "ReportType": "ACCOUNT_PERFORMANCE_REPORT", "DateRangeType": "CUSTOM_DATE",
                           "Format": "TSV", "IncludeVAT": "YES"}}
        t = report(body)
        return f"отчёт получен, строк данных: {max(0, len(t.strip().splitlines()) - 1)}"
    run("Reports (статистика)", rep)

    # --- Live 4 ---
    run("v4 AccountManagement (общий счёт/баланс)", lambda: (lambda d: (
        f"счетов: {len(d.get('Accounts', []))}" + (f", баланс {d['Accounts'][0].get('Amount')} {d['Accounts'][0].get('Currency')}"
                                                    if d.get('Accounts') else " — общий счёт ещё не создан (нужен первый платёж/кампания)")))(
        v4("AccountManagement", {"Action": "Get"})))
    # Wordstat-методы Live 4 (CreateNewWordstatReport, GetKeywordsSuggestion) Яндекс отключил (ошибка 509).
    # Частоты — отдельный Wordstat API (api.wordstat.yandex.net), доступ по заявке в поддержку Директа.

    # --- Метрика и Аудитории (тот же токен) ---
    run("Метрика: счётчик сайта", lambda: (lambda c: f"{c['counter']['name']} ({c['counter']['site']}), статус {c['counter'].get('code_status')}")(
        yget(f"https://api-metrika.yandex.net/management/v1/counter/{COUNTER}")))
    run("Метрика: цели", lambda: (lambda g: f"целей: {len(g)}" + (": " + "; ".join(x['name'] for x in g[:8]) if g else " — целей нет, нужно создать"))(
        yget(f"https://api-metrika.yandex.net/management/v1/counter/{COUNTER}/goals")["goals"]))
    run("Метрика: визиты за 7 дней", lambda: (lambda d: f"визитов {int(d['totals'][0])}, посетителей {int(d['totals'][1])}")(
        yget(f"https://api-metrika.yandex.net/stat/v1/data?ids={COUNTER}&metrics=ym:s:visits,ym:s:users&date1=7daysAgo&date2=today")))
    run("Яндекс Аудитории: сегменты", lambda: f"сегментов: {len(yget('https://api-audience.yandex.ru/v1/management/segments').get('segments', []))}")

    # --- Запись: черновик кампании, затем удаление ---
    if write:
        def wtest():
            start = (datetime.date.today() + datetime.timedelta(days=30)).isoformat()
            res = v5("campaigns", "add", {"Campaigns": [{
                "Name": "ТЕСТ API — удалить", "StartDate": start,
                "UnifiedCampaign": {"BiddingStrategy": {
                    "Search": {"BiddingStrategyType": "SERVING_OFF"},
                    "Network": {"BiddingStrategyType": "WB_MAXIMUM_CLICKS",
                                "WbMaximumClicks": {"WeeklySpendLimit": 300_000_000}}}}}]})
            r = res["AddResults"][0]
            if "Id" not in r:
                raise RuntimeError(json.dumps(r, ensure_ascii=False)[:300])
            cid = r["Id"]
            d = v5("campaigns", "delete", {"SelectionCriteria": {"Ids": [cid]}})["DeleteResults"][0]
            if d.get("Errors"):
                raise RuntimeError(f"создана {cid}, но не удалилась: {d['Errors']}")
            return f"черновик ЕПК {cid} создан и удалён"
        run("Запись: Campaigns.add + delete (ЕПК, черновик)", wtest)

    # --- Итог ---
    w = max(len(n) for _, n, _ in RESULTS)
    for st, n, info in RESULTS:
        print(f"{'✅' if st == 'OK' else '❌'} {n.ljust(w)}  {info}")
    print(f"\nБаллы API Директа (потрачено/осталось/лимит): {direct_api.LAST_UNITS}")
    print(f"Токен действует до: {load_env().get('YANDEX_TOKEN_EXPIRES')}")
    sys.exit(0 if all(s == "OK" for s, _, _ in RESULTS) else 1)


if __name__ == "__main__":
    main()
