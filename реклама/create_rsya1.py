# -*- coding: utf-8 -*-
"""Создание первой кампании «Сказочного домика» в РСЯ через API Директа (ЕПК, только сети).

Запуск:  python реклама/create_rsya1.py            — создать всё недостающее (повторный запуск безопасен)
         python реклама/create_rsya1.py --moderate — отправить объявления на модерацию

Источник данных: make-semantics.py (группы, фразы, минус-слова, ссылки с UTM) и make-ads.py (тексты,
быстрые ссылки, уточнения). Картинки: реклама/картинки/. Номера созданного — реклама/rsya1-ids.json.
"""
import base64
import datetime
import importlib.util
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from direct_api import v5  # noqa: E402

PUNY = "https://xn----7sbnkhdegqgke4a2gxc.xn--p1ai"
IDS_FILE = os.path.join(HERE, "rsya1-ids.json")
CAMPAIGN_NAME = "РСЯ-1 Сказочный домик — родители (сети)"
COUNTER = 114192297
GOAL_LISTEN = 709427236        # «Сказка: слушает 40+ секунд»
CPA_RUB = 20                   # было до 29.11.2026; сейчас стратегия — средняя цена клика 1 ₽ без бюджета (см. РЕГЛАМЕНТ)
WEEKLY_RUB = 2000              # недельный бюджет, ₽ (лимит регламента — 3000 на все кампании)
REGIONS = [225]                # Россия
M = 1_000_000                  # деньги в API — в миллионных долях


def load(name):
    spec = importlib.util.spec_from_file_location(name.replace("-", "_"), os.path.join(HERE, name + ".py"))
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


sem = load("make-semantics")
ads = load("make-ads")


def puny(u):
    return u.replace(sem.SITE, PUNY)


def ids():
    return json.load(open(IDS_FILE, encoding="utf-8")) if os.path.exists(IDS_FILE) else {}


def save(d):
    json.dump(d, open(IDS_FILE, "w", encoding="utf-8"), ensure_ascii=False, indent=1)


def check(results, what):
    out = []
    for r in results:
        if r.get("Errors"):
            raise RuntimeError(f"{what}: {json.dumps(r['Errors'], ensure_ascii=False)[:600]}")
        if r.get("Warnings"):
            print(f"  предупреждение ({what}):", json.dumps(r["Warnings"], ensure_ascii=False)[:300])
        out.append(r)
    return out


# Картинки по темам групп
IMG_THEME = {
    "mama": ["1-mama-malysh-1x1.png", "1-mama-malysh-16x9.png"],
    "domik": ["2-domik-1x1.png", "2-domik-16x9.png"],
    "skazki": ["3-skazki-1x1.png", "3-skazki-16x9.png"],
    "son": ["4-son-1x1.png", "4-son-16x9.png"],
    "azbuka": ["5-azbuka-1x1.png", "5-azbuka-16x9.png"],
    "raskraski": ["6-raskraski-1x1.png", "6-raskraski-16x9.png"],
}


def themes_for(group):
    g = group.split(" ч.")[0]
    if g in ("Сказки на ночь", "Укладывание спать", "Аудиосказки слушать", "Развитие и досуг малыша"):
        return ["mama", "domik"]
    if g in ("Колыбельные", "Звуки для сна малыша"):
        return ["son", "mama"]
    if g in ("Азбука для малышей", "Цифры и счет", "Голоса животных", "Загадки для детей", "Потешки"):
        return ["azbuka", "domik"]
    if g == "Раскраски":
        return ["raskraski", "azbuka"]
    return ["skazki", "domik"]   # сказки, народные, по возрасту, басни


def ad_texts(group):
    base = group.split(" ч.")[0]
    if base.startswith("Сказка: "):
        heads, texts = ads.tale_ad(base[len("Сказка: "):])
    else:
        heads, texts = ads.ADS[base]
    return heads[:7], texts[:3]


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    d = ids()

    if "--moderate" in sys.argv:
        all_ads = [a for g in d.get("groups", {}).values() for a in g.get("ads", [])]
        res = v5("ads", "moderate", {"SelectionCriteria": {"Ids": all_ads}})["ModerateResults"]
        bad = [r for r in res if r.get("Errors")]
        print(f"На модерацию отправлено: {len(res) - len(bad)} из {len(res)}")
        for r in bad[:10]:
            print("  ошибка:", r["Id"], json.dumps(r["Errors"], ensure_ascii=False)[:300])
        return

    # 1. Картинки
    d.setdefault("images", {})
    todo = [f for pair in IMG_THEME.values() for f in pair if f not in d["images"]]
    for i in range(0, len(todo), 3):
        chunk = todo[i:i + 3]
        items = [{"ImageData": base64.b64encode(open(os.path.join(HERE, "картинки", f), "rb").read()).decode(),
                  "Name": f} for f in chunk]
        res = check(v5("adimages", "add", {"AdImages": items})["AddResults"], "картинки")
        for f, r in zip(chunk, res):
            d["images"][f] = r["AdImageHash"]
        save(d)
    print("Картинки:", len(d["images"]))

    # 2. Быстрые ссылки (один набор на все объявления)
    if "sitelinks" not in d:
        sl = [{"Title": t, "Href": puny(sem.url(p)), "Description": desc} for t, p, desc in ads.SITELINKS]
        d["sitelinks"] = check(v5("sitelinks", "add", {"SitelinksSets": [{"Sitelinks": sl}]})["AddResults"],
                               "быстрые ссылки")[0]["Id"]
        save(d)
    print("Набор быстрых ссылок:", d["sitelinks"])

    # 3. Уточнения
    if "callouts" not in d:
        res = check(v5("adextensions", "add", {"AdExtensions": [{"Callout": {"CalloutText": c}} for c in ads.CALLOUTS]})
                    ["AddResults"], "уточнения")
        d["callouts"] = [r["Id"] for r in res]
        save(d)
    print("Уточнения:", len(d["callouts"]))

    # 4. Кампания
    if "campaign" not in d:
        camp = {
            "Name": CAMPAIGN_NAME,
            "StartDate": datetime.date.today().isoformat(),
            "TimeZone": "Europe/Moscow",
            "NegativeKeywords": {"Items": sem.MINUS},
            "UnifiedCampaign": {
                "BiddingStrategy": {
                    "Search": {"BiddingStrategyType": "SERVING_OFF"},
                    "Network": {"BiddingStrategyType": "PAY_FOR_CONVERSION",
                                "PayForConversion": {"Cpa": CPA_RUB * M, "GoalId": GOAL_LISTEN,
                                                     "WeeklySpendLimit": WEEKLY_RUB * M}},
                },
                "CounterIds": {"Items": [COUNTER]},
                "PriorityGoals": {"Items": [{"GoalId": GOAL_LISTEN, "Value": CPA_RUB * M}]},
                "Settings": [{"Option": "ADD_METRICA_TAG", "Value": "YES"},
                             {"Option": "ENABLE_SITE_MONITORING", "Value": "YES"}],
                "AttributionModel": "AUTO",
            },
        }
        d["campaign"] = check(v5("campaigns", "add", {"Campaigns": [camp]})["AddResults"], "кампания")[0]["Id"]
        save(d)
    cid = d["campaign"]
    print("Кампания:", cid)

    # 5. Группы
    d.setdefault("groups", {})
    new = [(n, l, p) for n, l, p in sem.GROUPS if n not in d["groups"]]
    if new:
        items = [{"Name": n[:255], "CampaignId": cid, "RegionIds": REGIONS,
                  "UnifiedAdGroup": {"OfferRetargeting": "NO"}} for n, _, _ in new]
        res = check(v5("adgroups", "add", {"AdGroups": items})["AddResults"], "группы")
        for (n, _, _), r in zip(new, res):
            d["groups"][n] = {"id": r["Id"], "keywords": 0, "ads": []}
        save(d)
    print("Группы:", len(d["groups"]))

    # 6. Фразы (пачками до 1000)
    have = {}
    got = v5("keywords", "get", {"SelectionCriteria": {"CampaignIds": [cid]}, "FieldNames": ["AdGroupId", "Keyword"]})
    for k in got.get("Keywords", []):
        have.setdefault(k["AdGroupId"], set()).add(k["Keyword"].lower())
    for n, g in d["groups"].items():
        g["keywords"] = len(have.get(g["id"], ()))
    kw = []
    for n, _, phrases in sem.GROUPS:
        g = d["groups"][n]
        kw += [(n, {"AdGroupId": g["id"], "Keyword": p}) for p in phrases if p not in have.get(g["id"], set())]
    import time
    for i in range(0, len(kw), 200):
        chunk = kw[i:i + 200]
        for attempt in range(4):
            try:
                res = v5("keywords", "add", {"Keywords": [k for _, k in chunk]})["AddResults"]
                break
            except RuntimeError as e:
                if " 1000 " not in str(e) or attempt == 3:
                    raise
                time.sleep(10 * (attempt + 1))
        errs = [(c[1]["Keyword"], r["Errors"]) for c, r in zip(chunk, res) if r.get("Errors")]
        for kwd, e in errs[:15]:
            print("  фраза не добавлена:", kwd, "—", e[0].get("Details") or e[0].get("Message"))
        for (n, _), r in zip(chunk, res):
            if r.get("Id"):
                d["groups"][n]["keywords"] += 1
        save(d)
    print("Фраз добавлено:", sum(g["keywords"] for g in d["groups"].values()))

    # 7. Объявления (комбинаторные)
    items, owners = [], []
    for n, landing, _ in sem.GROUPS:
        g = d["groups"][n]
        if g["ads"]:
            continue
        heads, texts = ad_texts(n)
        hashes = [d["images"][f] for t in themes_for(n) for f in IMG_THEME[t]]
        items.append({"AdGroupId": g["id"], "ResponsiveAd": {
            "Titles": heads, "Texts": texts, "Href": puny(landing),
            "AdImageHashes": hashes[:5], "SitelinkSetId": d["sitelinks"], "AdExtensionIds": d["callouts"]}})
        owners.append(n)
    if items:
        res = v5("ads", "add", {"Ads": items})["AddResults"]
        for n, r in zip(owners, res):   # сохраняем удачные сразу, чтобы повтор не создал дублей
            if r.get("Id"):
                d["groups"][n]["ads"].append(r["Id"])
            else:
                print("  объявление не создано:", n, json.dumps(r.get("Errors"), ensure_ascii=False)[:300])
        save(d)
    print("Объявлений:", sum(len(g["ads"]) for g in d["groups"].values()))


if __name__ == "__main__":
    main()
