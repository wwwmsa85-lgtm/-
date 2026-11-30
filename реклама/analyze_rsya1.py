# -*- coding: utf-8 -*-
"""Выгрузка статистики РСЯ-1 во всех разрезах (сервис Reports API Директа).

Запуск:  python реклама/analyze_rsya1.py [дата_с] [дата_по]     (по умолчанию — с запуска кампании по сегодня)
Выход:   реклама/анализ/<разрез>.tsv  и  реклама/анализ/data.json (всё вместе, для визуализации)
"""
import datetime
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from direct_api import report  # noqa: E402

OUT = os.path.join(HERE, "анализ")
CID = json.load(open(os.path.join(HERE, "rsya1-ids.json"), encoding="utf-8"))["campaign"]
GOALS = json.load(open(os.path.join(HERE, "metrika-goals.json"), encoding="utf-8"))
# до 10 целей в отчёте; главная — tale_listen
GOAL_NAMES = ["tale_play", "tale_listen", "tale_complete", "sleep_sound", "sleep_timer",
              "favorite_add", "tale_download", "register", "riddle_answer", "card_open"]
BASE = ["Impressions", "Clicks", "Cost", "Conversions", "BounceRate", "AvgPageviews"]

SLICES = {
    "фразы": ("CRITERIA_PERFORMANCE_REPORT", ["AdGroupName", "Criterion", "CriterionType"]),
    "группы": ("CUSTOM_REPORT", ["AdGroupName"]),
    "объявления": ("AD_PERFORMANCE_REPORT", ["AdGroupName", "AdId", "AdFormat"]),
    "дни": ("CUSTOM_REPORT", ["Date"]),
    "площадки": ("CUSTOM_REPORT", ["Placement"]),
    "возраст_пол": ("CUSTOM_REPORT", ["Age", "Gender"]),
    "устройства": ("CUSTOM_REPORT", ["Device", "MobilePlatform"]),
    "регионы": ("CUSTOM_REPORT", ["LocationOfPresenceName"]),
    "формат": ("CUSTOM_REPORT", ["AdFormat"]),
}


def goal_ids():
    by_event = {g.get("event"): g["id"] for g in GOALS if g.get("event")}
    return [by_event[n] for n in GOAL_NAMES]


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    os.makedirs(OUT, exist_ok=True)
    d_from = sys.argv[1] if len(sys.argv) > 1 else "2026-11-29"
    d_to = sys.argv[2] if len(sys.argv) > 2 else datetime.date.today().isoformat()
    gids = goal_ids()
    data = {"period": [d_from, d_to], "goals": dict(zip(GOAL_NAMES, gids)), "slices": {}}
    stamp = datetime.datetime.now().strftime("%H%M%S")
    for name, (rtype, dims) in SLICES.items():
        body = {"params": {
            "SelectionCriteria": {"DateFrom": d_from, "DateTo": d_to,
                                  "Filter": [{"Field": "CampaignId", "Operator": "EQUALS", "Values": [str(CID)]}]},
            "Goals": [str(g) for g in gids], "AttributionModels": ["AUTO"],
            "FieldNames": dims + BASE, "ReportName": f"rsya1-{name}-{d_from}-{d_to}-{stamp}",
            "ReportType": rtype, "DateRangeType": "CUSTOM_DATE",
            "Format": "TSV", "IncludeVAT": "YES", "IncludeDiscount": "NO"}}
        try:
            tsv = report(body)
        except RuntimeError as e:
            print(name, "— ошибка:", str(e)[:300])
            continue
        open(os.path.join(OUT, f"{name}.tsv"), "w", encoding="utf-8").write(tsv)
        lines = [l.split("\t") for l in tsv.strip().splitlines()]
        head, rows = lines[0], lines[1:]
        data["slices"][name] = {"head": head, "rows": rows}
        print(f"{name}: {len(rows)} строк")
    json.dump(data, open(os.path.join(OUT, "data.json"), "w", encoding="utf-8"), ensure_ascii=False)


if __name__ == "__main__":
    main()
