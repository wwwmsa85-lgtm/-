# -*- coding: utf-8 -*-
"""РСЯ-1: оставить только самые эффективные фразы (по отказам и целям), остальные остановить.

Правило (решение владельца 30.11.2026): работает фраза, если по ней есть достижение любой цели
ИЛИ у неё не меньше 3 кликов и отказов не больше 40%. Все остальные включённые фразы — SUSPEND.
Автотаргетинг (---autotargeting) остаётся остановленным. Ставки и площадки не трогаем.

Данные — реклама/анализ/фразы.tsv (свежий запуск analyze_rsya1.py).
Запуск:  python реклама/rebuild_by_bounce.py           — только показать, что будет
         python реклама/rebuild_by_bounce.py --apply   — применить через API
"""
import csv
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from direct_api import v5  # noqa: E402

MIN_CLICKS = 3
MAX_BOUNCE = 40.0
CID = json.load(open(os.path.join(HERE, "rsya1-ids.json"), encoding="utf-8"))["campaign"]


def f(x):
    return 0.0 if x in ("--", "") else float(x)


def norm(s):
    return " ".join(w for w in s.lower().replace("ё", "е").split() if not w.startswith("-")).strip('"')


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    rows = list(csv.reader(open(os.path.join(HERE, "анализ", "фразы.tsv"), encoding="utf-8"), delimiter="\t"))
    h, R = rows[0], rows[1:]
    i = h.index
    gcols = [c for c in h if c.startswith("Conversions_")]
    keep, why = set(), {}
    for r in R:
        clicks, bounce = int(r[i("Clicks")]), f(r[i("BounceRate")])
        conv = sum(f(r[i(c)]) for c in gcols)
        if conv > 0 or (clicks >= MIN_CLICKS and bounce <= MAX_BOUNCE):
            key = (r[i("AdGroupName")], norm(r[i("Criterion")]))
            keep.add(key)
            why[key] = f"кликов {clicks}, отказы {bounce:.0f}%, целей {conv:.0f}, {r[i('Cost')]} ₽"

    groups = {g["Id"]: g["Name"] for g in v5("adgroups", "get", {
        "SelectionCriteria": {"CampaignIds": [CID]}, "FieldNames": ["Id", "Name"]})["AdGroups"]}
    kws = v5("keywords", "get", {"SelectionCriteria": {"CampaignIds": [CID]},
                                 "FieldNames": ["Id", "AdGroupId", "Keyword", "State"],
                                 "Page": {"Limit": 10000}})["Keywords"]
    stay, stop, found = [], [], set()
    for k in kws:
        key = (groups[k["AdGroupId"]], norm(k["Keyword"]))
        if k["Keyword"] == "---autotargeting":
            if k["State"] == "ON":
                stop.append(k)
            continue
        if key in keep:
            found.add(key)
            stay.append(k)
        elif k["State"] == "ON":
            stop.append(k)
    resume = [k for k in stay if k["State"] != "ON"]
    print(f"Оставляем {len(stay)} фраз (из них включить заново: {len(resume)}), останавливаем {len(stop)}.")
    for k in stay:
        key = (groups[k["AdGroupId"]], norm(k["Keyword"]))
        print(f"  + {key[0]} | {k['Keyword']} — {why[key]}")
    lost = keep - found
    if lost:
        print("Не нашёл в кампании:", lost)
    if "--apply" not in sys.argv:
        print("Проверка без изменений. Применить: --apply")
        return
    for action, items in (("suspend", stop), ("resume", resume)):
        for n in range(0, len(items), 1000):
            ids = [k["Id"] for k in items[n:n + 1000]]
            res = v5("keywords", action, {"SelectionCriteria": {"Ids": ids}})
            bad = [x for x in res[action.capitalize() + "Results"] if x.get("Errors")]
            print(f"{action}: {len(ids)} отправлено, ошибок {len(bad)}", bad[:3] if bad else "")
    json.dump({"kept": [k["Id"] for k in stay], "suspended": [k["Id"] for k in stop]},
              open(os.path.join(HERE, "анализ", "rebuild-by-bounce.json"), "w", encoding="utf-8"),
              ensure_ascii=False, indent=1)


if __name__ == "__main__":
    main()
