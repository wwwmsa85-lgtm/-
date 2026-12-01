# -*- coding: utf-8 -*-
"""РСЯ-1: запретить показы в мобильных играх (решение владельца 01.12.2026).

Берёт площадки из реклама/анализ/площадки.tsv (свежий analyze_rsya1.py), отбирает игровые приложения
и добавляет их к запрещённым площадкам кампании (ExcludedSites, лимит Директа 1000).
Сайты, биржи (dsp-*) и неигровые приложения (читалки, мессенджеры, плееры) не трогает.
Запуск: python реклама/ban_games.py [--apply]
"""
import csv
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from direct_api import v5  # noqa: E402

CID = json.load(open(os.path.join(HERE, "rsya1-ids.json"), encoding="utf-8"))["campaign"]
SITE_TLD = {"ru", "com", "net", "org", "рф", "su", "info", "me", "tv", "kz", "by", "ua", "online", "site", "club", "pro"}
REVERSE = {"com", "ru", "io", "net", "org", "air", "me", "app", "de", "jp", "co", "games", "mobi", "fun", "ai", "and",
           "ios", "at", "tv", "game", "puzzle", "cct", "thalassa", "yay", "vh", "video", "pdf", "pedometer",
           "steptracker", "alldocumentreader", "musicplayer", "my"}
# игры, которые владелец разрешил оставить (давали слушателей)
KEEP = {"com.fugo.wow",  # словесная головоломка, 01.12.2026
        "com.fc.goods.sort.matching.puzzle.triplemaster",  # сортировка товаров, 01.12.2026
        "com.sh.fidget.toys.mini.relaxing.antistress.games"}  # антистресс, 01.12.2026
# приложения, которые не игры — не запрещаем
NOT_GAMES = re.compile(
    r"FREEWIFI|speakmaster|^video\.like$|^ru\.ok\.android$|pdf|imoim|changdu|Messenger|^vh\.one$|musicplayer|ficbook|"
    r"searchit|documentreader|communicate|sweetmeet|pedometer|steptracker|ai\.character|hiwaifu|thememanager|dramabuzz|"
    r"globalbrowser|cleanmaster|videoplayer|newleaf|speedupnet|wemesh|unicc|^my\.mail\.ru$|litres|otkritkiok|ereader|"
    r"reader|keyboard|fakecall|prankapp|mokio", re.I)


def is_app(p):
    pl = p.lower()
    if pl.startswith("dsp"):
        return False
    parts = pl.split(".")
    if parts[-1] == "games":  # «water.sort.puzzle.games» — это приложения
        return True
    if parts[-1] in SITE_TLD and parts[0] not in REVERSE and not pl.endswith(".ios"):
        return False
    return True


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    rows = list(csv.reader(open(os.path.join(HERE, "анализ", "площадки.tsv"), encoding="utf-8"), delimiter="\t"))
    h = rows[0]
    games, cost = [], 0.0
    for r in rows[1:]:
        p = r[0]
        if is_app(p) and not NOT_GAMES.search(p) and p.lower() not in KEEP:
            games.append(p)
            cost += float(r[h.index("Cost")])
    cur = v5("campaigns", "get", {"SelectionCriteria": {"Ids": [CID]}, "FieldNames": ["ExcludedSites"]})
    have = ((cur["Campaigns"][0].get("ExcludedSites") or {}).get("Items")) or []
    seen, items = set(), []
    for x in [h_ for h_ in have if h_.lower() not in KEEP] + games:  # Директ сравнивает без учёта регистра
        if x.lower() not in seen:
            seen.add(x.lower())
            items.append(x)
    print(f"Игровых приложений: {len(games)} (на них ушло {cost:.0f} ₽); всего в запрете будет {len(items)}")
    if len(items) > 1000:
        sys.exit("Больше 1000 — лимит Директа, нужно сокращать список")
    if "--apply" not in sys.argv:
        print("Проверка без изменений. Применить: --apply")
        return
    res = v5("campaigns", "update", {"Campaigns": [{"Id": CID, "ExcludedSites": {"Items": items}}]})
    print(res)
    json.dump(games, open(os.path.join(HERE, "анализ", "запрещённые-игры.json"), "w", encoding="utf-8"),
              ensure_ascii=False, indent=0)


if __name__ == "__main__":
    main()
