# -*- coding: utf-8 -*-
"""Прогноз кликов и стоимости в неделю по каждой фразе кампании РСЯ-1 + соответствие тематике сайта.

Запуск:  python реклама/forecast_rsya1.py     → реклама/РСЯ-1-прогноз.xlsx (+ кэш частот forecast-cache.json)

Данные: частота фразы — прогноз бюджета Директа (API Live 4, CreateNewForecast, Россия, показы в месяц
на поиске). Для РСЯ Директ прогноз не даёт, поэтому показы/клики в сетях — расчёт по коэффициентам ниже
(типичные значения для РСЯ; после недели работы заменить на фактические из статистики).
"""
import json
import os
import sys
import time

from openpyxl import Workbook
from openpyxl.formatting.rule import ColorScaleRule
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from direct_api import v4, v5  # noqa: E402

CACHE = os.path.join(HERE, "forecast-cache.json")
OUT = os.path.join(HERE, "РСЯ-1-прогноз.xlsx")

# --- Коэффициенты модели (оценки для детского контента в РСЯ) ---
WEEKS = 4.33          # недель в месяце
REACH = 0.6           # доля интересующихся, которых РСЯ догоняет на площадках за неделю
FREQ = 3.0            # показов на человека в неделю
CTR = 0.005           # кликабельность объявления в РСЯ (0,5%)
CR = 0.30             # доля кликнувших, кто слушает сказку 40+ секунд (наша платная цель)
CPA = 20              # ₽ за одного слушателя (стратегия: оплата за конверсии)
WEEKLY_BUDGET = 2000  # ₽ в неделю


def frequencies(phrases):
    cache = json.load(open(CACHE, encoding="utf-8")) if os.path.exists(CACHE) else {}
    todo = [p for p in phrases if p not in cache]
    for i in range(0, len(todo), 100):
        chunk = todo[i:i + 100]
        fid = v4("CreateNewForecast", {"Phrases": chunk, "GeoID": [225], "Currency": "RUB"})
        for _ in range(60):
            st = [x for x in v4("GetForecastList") if x["ForecastID"] == fid][0]["StatusForecast"]
            if st == "Done":
                break
            time.sleep(3)
        for r in v4("GetForecast", fid)["Phrases"]:
            cache[r["Phrase"]] = int(r.get("Shows") or 0)
        v4("DeleteForecastReport", fid)
        for p in chunk:                       # фразы, которые Директ вернул в изменённом виде
            cache.setdefault(p, cache.get(p, 0))
        json.dump(cache, open(CACHE, "w", encoding="utf-8"), ensure_ascii=False)
        print(f"  частоты: {min(i + 100, len(todo))}/{len(todo)}")
    return cache


# --- Соответствие тематике сайта (0–100%) ---
NOT_ON_SITE = ["гримм", "зарубежн", "перро"]   # перро — только «Красная шапочка»
def relevance(group, p):
    g = group
    s = p
    note = ""
    if any(w in s for w in ("гримм", "зарубежн")):
        return 20, "на сайте таких сказок нет — убрать"
    if g.startswith("Сказка: "):
        if len(s.split()) <= 3 and not any(w in s for w in ("сказк", "слушать", "аудио", "читать", "текст", "басн")):
            return 60, "голое название: ищут и мультфильм, и игрушки, и поделки"
        if any(w in s for w in ("читать", "текст")):
            return 80, "ищут текст — на странице сказки он есть, но главное у нас аудио"
        return 95, ""
    if g == "Сказки на ночь":
        return (85, "") if any(w in s for w in ("длинные", "час", "30 минут", "мальчик", "девоч")) else (98, "")
    if g == "Аудиосказки слушать":
        if any(w in s for w in ("аудиокниг",)):
            return 70, "аудиокниги шире, чем сказки"
        if any(w in s for w in ("mp3", "скачать")):
            return 80, "скачать можно, но ищут файлы"
        if "с картинками" in s:
            return 50, "ищут видео/картинки — у нас аудио"
        return 95, ""
    if g == "Сказки по возрасту":
        if any(w in s for w in ("школьник", "1 класса", "7 лет", "6 лет")):
            return 70, "сайт больше для малышей"
        if "какие сказки читать" in s:
            return 75, "информационный запрос"
        return 92, ""
    if g == "Русские народные сказки":
        if "пушкина" in s:
            return 65, "у Пушкина на сайте одна сказка"
        if "перро" in s:
            return 40, "у Перро на сайте одна сказка"
        if any(w in s for w in ("волшебные", "бытовые", "кумулятив", "повторами")):
            return 60, "жанровый, часто учебный запрос"
        if any(w in s for w in ("про кота", "про медведя", "про волка", "про журавля", "про зайч", "про зайца")):
            return 75, ""
        return 90, ""
    if g == "Басни Крылова":
        if "стрекоза" in s:
            return 92, "единственная басня с озвучкой"
        if any(w in s for w in ("класса", "заучивания", "мораль")):
            return 55, "школьный запрос"
        return 65, "басня на сайте только текстом"
    if g == "Колыбельные":
        if any(w in s for w in ("песни", "песенк", "под которые засыпают", "новорожд", "грудничк", "до года")):
            return 55, "ищут аудио — у нас пока только тексты"
        return 75, "колыбельные на сайте только текстом"
    if g == "Потешки":
        if any(w in s for w in ("пальчиков", "фольклор", "жанр", "группы")):
            return 55, "методический/учебный запрос"
        return 75, "потешки на сайте только текстом"
    if g == "Загадки для детей":
        if any(w in s for w in ("1 класса", "логику", "подвохом", "смекалку", "зиму", "овощи", "фрукты", "птиц")):
            return 55, "тем таких загадок на сайте мало или нет"
        return 80, ""
    if g == "Азбука для малышей":
        return (70, "") if any(w in s for w in ("говорящ", "озвучен", "звук")) else (55, "у нас простая азбука, ищут и прописи, и игры")
    if g == "Цифры и счет":
        return (70, "") if any(w in s for w in ("говорящ", "звук", "стих")) else (50, "у нас 10 цифр со стишками")
    if g == "Голоса животных":
        return (55, "ищут и видео") if any(w in s for w in ("птиц",)) else (80, "")
    if g == "Раскраски":
        if any(w in s for w in ("девочек", "мальчиков", "а4", "легкие", "онлайн")):
            return 45, "огромный общий рынок раскрасок, у нас 20 простых"
        if s.startswith("раскраска ") or " раскраска" in s:
            return 65, ""
        return 55, "у нас 20 простых раскрасок"
    if g == "Звуки для сна малыша":
        if s in ("белый шум", "шум дождя", "шум ветра", "звук костра", "звук ручья", "розовый шум",
                 "коричневый шум", "белый шум слушать"):
            return 40, "голый запрос — ищут взрослые, учёные, музыканты"
        return 80, ""
    if g == "Укладывание спать":
        if any(w in s for w in ("сказк", "почитать")):
            return 75, ""
        return 50, "косвенный интерес родителей: решают проблему сна, не ищут сказки"
    if g == "Развитие и досуг малыша":
        if any(w in s for w in ("мультик", "сказк", "чтение", "читать", "слушать", "сайт", "контент")):
            return 65, ""
        return 40, "косвенный интерес: развитие, игры, гаджеты"
    return 60, note


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    ids = json.load(open(os.path.join(HERE, "rsya1-ids.json"), encoding="utf-8"))
    gname = {g["id"]: n for n, g in ids["groups"].items()}
    kws = v5("keywords", "get", {"SelectionCriteria": {"CampaignIds": [ids["campaign"]]},
                                  "FieldNames": ["AdGroupId", "Keyword", "State"]})["Keywords"]
    rows = [(gname[k["AdGroupId"]], k["Keyword"]) for k in kws if not k["Keyword"].startswith("---")]
    print("фраз в кампании:", len(rows))
    freq = frequencies(sorted({p for _, p in rows}))

    data = []
    for g, p in rows:
        shows_m = freq.get(p, 0)
        imp_w = shows_m / WEEKS * REACH * FREQ
        clicks_w = imp_w * CTR
        conv_w = clicks_w * CR
        rel, note = relevance(g, p)
        data.append([g, p, shows_m, round(imp_w), round(clicks_w, 1), round(conv_w, 1), round(conv_w * CPA), rel, note])

    pot_cost = sum(r[6] for r in data)
    k = min(1.0, WEEKLY_BUDGET / pot_cost) if pot_cost else 1.0
    for r in data:
        r += [round(r[4] * k, 1), round(r[6] * k)]
        r.append("убрать" if r[7] <= 40 else ("проверить" if r[7] < 60 else "оставить"))
    data.sort(key=lambda r: (-r[2]))

    wb = Workbook()
    ws = wb.active
    ws.title = "Прогноз по фразам"
    head = ["Группа", "Ключевая фраза", "Частота/мес (поиск, Директ)", "Показы РСЯ/нед (оценка)",
            "Клики/нед — потенциал", "Слушатели 40с+/нед", "Стоимость/нед — потенциал, ₽",
            "Соответствие тематике, %", "Почему", "Клики/нед — при бюджете 2000 ₽", "Стоимость/нед — при бюджете, ₽",
            "Рекомендация"]
    ws.append(head)
    for r in data:
        ws.append(r)
    n = len(data) + 1
    ws.append([])
    ws.append(["ИТОГО", f"{len(data)} фраз", f"=SUM(C2:C{n})", f"=SUM(D2:D{n})", f"=SUM(E2:E{n})", f"=SUM(F2:F{n})",
               f"=SUM(G2:G{n})", f"=ROUND(AVERAGE(H2:H{n}),0)", "", f"=SUM(J2:J{n})", f"=SUM(K2:K{n})"])

    g = wb.create_sheet("По группам")
    g.append(["Группа", "Фраз", "Частота/мес", "Клики/нед — потенциал", "Стоимость/нед — потенциал, ₽",
              "Клики/нед — при бюджете", "Стоимость/нед — при бюджете, ₽", "Среднее соответствие, %"])
    agg = {}
    for r in data:
        a = agg.setdefault(r[0], [0, 0, 0, 0, 0, 0, []])
        a[0] += 1; a[1] += r[2]; a[2] += r[4]; a[3] += r[6]; a[4] += r[9]; a[5] += r[10]; a[6].append(r[7])
    for name, a in sorted(agg.items(), key=lambda x: -x[1][1]):
        g.append([name, a[0], a[1], round(a[2]), a[3], round(a[4]), a[5], round(sum(a[6]) / len(a[6]))])

    m = wb.create_sheet("Как считал")
    for line in [
        "Частота — сколько раз фразу ищут в Яндексе за месяц по России (прогноз бюджета Директа, API, на "
        f"{time.strftime('%d.%m.%Y')}). Частоты вложенных фраз пересекаются: «сказки на ночь» включает «сказки на ночь слушать».",
        "Для РСЯ Директ прогноз не даёт. Показы/клики в сетях — оценка:",
        f"  показы/нед = частота/мес ÷ {WEEKS} × охват {int(REACH*100)}% × {FREQ:g} показа на человека",
        f"  клики/нед = показы × CTR {CTR*100:g}%;  слушатели = клики × {int(CR*100)}% (дослушали 40+ секунд)",
        f"  стоимость = слушатели × {CPA} ₽ (стратегия «оплата за конверсии»: клики бесплатны, платим только за слушателей).",
        f"Потенциал всех фраз: {pot_cost} ₽/нед. Недельный бюджет {WEEKLY_BUDGET} ₽ — Директ распределит его сам, "
        f"колонки «при бюджете» = потенциал × {k:.3f}.",
        "Соответствие тематике — экспертная оценка: насколько человек с этим запросом хочет именно то, что есть на сайте "
        "(аудиосказки, тексты колыбельных и потешек, загадки, азбука, раскраски, звуки для сна).",
        "Рекомендация: ≤40% — убрать, 41–59% — проверить по статистике через неделю, ≥60% — оставить.",
        "После 7–14 дней работы заменить оценки на факт: Мастер отчётов → группировка по условиям показа.",
    ]:
        m.append([line])

    hdr, fill = Font(bold=True, color="FFFFFF"), PatternFill("solid", fgColor="5B3FA0")
    for sh, widths in ((ws, [28, 44, 14, 13, 12, 12, 14, 13, 46, 14, 14, 12]), (g, [32, 8, 14, 14, 16, 14, 16, 14]), (m, [140])):
        for c in sh[1]:
            c.font, c.fill = hdr, fill
            c.alignment = Alignment(wrap_text=True, vertical="center")
        for i, w in enumerate(widths, 1):
            sh.column_dimensions[get_column_letter(i)].width = w
        sh.freeze_panes = "A2"
    ws.auto_filter.ref = f"A1:L{n}"
    ws.conditional_formatting.add(f"H2:H{n}", ColorScaleRule(start_type="num", start_value=20, start_color="F8696B",
                                                              mid_type="num", mid_value=60, mid_color="FFEB84",
                                                              end_type="num", end_value=100, end_color="63BE7B"))
    wb.save(OUT)

    tot = lambda i: sum(r[i] for r in data)  # noqa: E731
    print(f"частота/мес {tot(2)}, клики/нед потенциал {tot(4):.0f}, слушатели {tot(5):.0f}, стоимость {pot_cost} ₽")
    print(f"при бюджете: клики {tot(9):.0f}, стоимость {tot(10)} ₽; коэффициент {k:.3f}")
    print("рекомендации:", {x: sum(1 for r in data if r[11] == x) for x in ("оставить", "проверить", "убрать")})
    print("с нулевой частотой:", sum(1 for r in data if r[2] == 0))
    json.dump(data, open(os.path.join(HERE, "forecast-rows.json"), "w", encoding="utf-8"), ensure_ascii=False)
    print(OUT)


if __name__ == "__main__":
    main()
