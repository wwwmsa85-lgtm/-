# -*- coding: utf-8 -*-
"""Готовит CSV для дашборда «Разбор РСЯ-1» из анализ/data.json (Директ) и Метрики."""
import csv, json, os, re, sys
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
from metrika_api import stat  # noqa: E402
OUT = os.path.join(HERE, "csv"); os.makedirs(OUT, exist_ok=True)
d = json.load(open(os.path.join(HERE, "data.json"), encoding="utf-8"))
G = d["goals"]; inv = {str(v): k for k, v in G.items()}
f = lambda v: float(v) if v not in ("--", "") else 0.0
AGE = {"AGE_0_17": "до 18", "AGE_18_24": "18–24", "AGE_25_34": "25–34", "AGE_35_44": "35–44", "AGE_45_54": "45–54", "AGE_55": "55+", "UNKNOWN": "не определён"}
SEX = {"GENDER_FEMALE": "женщины", "GENDER_MALE": "мужчины", "UNKNOWN": "не определён"}
DEV = {"MOBILE": "телефон", "TABLET": "планшет", "DESKTOP": "компьютер", "SMART_TV": "Smart TV"}
TLD = {"ru", "com", "net", "org", "su", "info", "me", "io", "tv", "kz", "by", "ua", "online", "site", "club", "pro", "xn--p1ai", "рф", "uz"}

def ptype(p):
    if "dsp" in p: return "Внешние рекламные биржи"
    parts = p.lower().split(".")
    if len(parts) >= 3 and parts[0] in {"com", "ru", "ai", "io", "net", "org", "me", "co", "app", "air"}: return "Мобильные приложения"
    if parts[-1] not in TLD: return "Мобильные приложения"
    return "Сайты"

def rows(name):
    s = d["slices"][name]; return [dict(zip(s["head"], r)) for r in s["rows"]]

def metrics(r):
    goals = {inv[k.split("_")[1]]: f(v) for k, v in r.items() if k.startswith("Conversions_")}
    clicks, cost = f(r["Clicks"]), f(r["Cost"])
    return {"impressions": int(f(r["Impressions"])), "clicks": int(clicks), "cost": round(cost, 2),
            "cpc": round(cost / clicks, 2) if clicks else "", "ctr": round(100 * clicks / f(r["Impressions"]), 2) if f(r["Impressions"]) else "",
            "goals": int(sum(goals.values())), "tale_play": int(goals["tale_play"]), "tale_listen": int(goals["tale_listen"]),
            "sleep_sound": int(goals["sleep_sound"]), "bounce": r["BounceRate"] if r["BounceRate"] != "--" else ""}

def write(name, data):
    with open(os.path.join(OUT, name + ".csv"), "w", encoding="utf-8", newline="") as fh:
        w = csv.DictWriter(fh, fieldnames=list(data[0].keys())); w.writeheader(); w.writerows(data)
    print(name, len(data))

kw = [{"group": r["AdGroupName"].replace("Сказка: ", ""), "keyword": r["Criterion"], **metrics(r)} for r in rows("фразы") if f(r["Impressions"])]
write("keywords", sorted(kw, key=lambda x: -x["cost"]))
pl = [{"placement": r["Placement"], "type": ptype(r["Placement"]), **metrics(r)} for r in rows("площадки")]
write("placements", sorted(pl, key=lambda x: -x["cost"]))
write("groups", sorted([{"group": r["AdGroupName"], **metrics(r)} for r in rows("группы")], key=lambda x: -x["cost"]))
write("days", [{"date": r["Date"], **metrics(r)} for r in rows("дни")])
write("demography", [{"age": AGE.get(r["Age"], r["Age"]), "gender": SEX.get(r["Gender"], r["Gender"]), **metrics(r)} for r in rows("возраст_пол")])
write("devices", sorted([{"device": DEV.get(r["Device"], r["Device"]), "os": {"ANDROID": "Android", "IOS": "iOS"}.get(r["MobilePlatform"], "другая"), **metrics(r)} for r in rows("устройства")], key=lambda x: -x["cost"]))
write("regions", sorted([{"region": r["LocationOfPresenceName"], **metrics(r)} for r in rows("регионы") if f(r["Impressions"])], key=lambda x: -x["cost"]))
write("ads", sorted([{"group": r["AdGroupName"], "ad_id": r["AdId"], **metrics(r)} for r in rows("объявления")], key=lambda x: -x["cost"]))

D = dict(date1=d["period"][0], date2=d["period"][1], filters="ym:s:lastsignTrafficSource=='ad'")
order = ["0 seconds (bounce)", "1 – 9 seconds", "10 – 29 seconds", "30 – 59 seconds", "1 minute", "2 minutes", "3 minutes", "4 minutes", "5 – 9 minutes", "10 – 19 minutes", "20 – 29 minutes", "30 – 59 minutes"]
ru = ["0 с (отказ)", "1–9 с", "10–29 с", "30–59 с", "1 мин", "2 мин", "3 мин", "4 мин", "5–9 мин", "10–19 мин", "20–29 мин", "30–59 мин"]
got = {r["dimensions"][0]["name"]: r["metrics"][0] for r in stat("ym:s:visits", "ym:s:visitDurationInterval", **D)["data"]}
write("visit_duration", [{"step": i + 1, "duration": ru[i], "visits": int(got.get(o, 0))} for i, o in enumerate(order)])
lp = stat("ym:s:visits,ym:s:avgVisitDurationSeconds,ym:s:bounceRate,ym:s:pageDepth", "ym:s:startURLPath", sort="-ym:s:visits", limit=25, **D)["data"]
write("landing", [{"page": r["dimensions"][0]["name"], "visits": int(r["metrics"][0]), "avg_seconds": round(r["metrics"][1]), "bounce": round(r["metrics"][2], 1), "depth": round(r["metrics"][3], 2)} for r in lp])
gl = json.load(open(os.path.join(os.path.dirname(HERE), "metrika-goals.json"), encoding="utf-8"))
ev = [g for g in gl if g.get("event")]
m = stat(",".join(f"ym:s:goal{g['id']}reaches" for g in ev[:20]), **D)["data"]
tot = m[0]["metrics"] if m else [0] * len(ev)
write("metrika_goals", [{"goal": g["event"], "name": g["name"], "reaches": int(v)} for g, v in zip(ev, tot)])
s = stat("ym:s:visits,ym:s:bounceRate,ym:s:avgVisitDurationSeconds,ym:s:pageDepth", **D)["totals"]
write("metrika_total", [{"visits": int(s[0]), "bounce": round(s[1], 1), "avg_seconds": round(s[2]), "depth": round(s[3], 2)}])
