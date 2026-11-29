# -*- coding: utf-8 -*-
"""Цели Яндекс Метрики для «Сказочного домика»: создаёт недостающие, показывает итог.

Запуск:  python реклама/metrika_goals.py          — создать недостающие цели и показать список
         python реклама/metrika_goals.py --stat   — сколько раз достигнута каждая цель за 7 дней

Идентификаторы целей (JavaScript-события) отправляет код сайта: site/js/app.js (функция goal)
и site/js/sleep.js. Если меняете список здесь — поменяйте и код сайта.
Повторный запуск безопасен: существующие цели не дублируются.
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from metrika_api import COUNTER, mget, mpost, stat  # noqa: E402

# (идентификатор события, название цели, для чего)
GOALS = [
    ("tale_play", "Сказка: включил", "главная цель для рекламы — человек начал слушать"),
    ("tale_listen", "Сказка: слушает 40+ секунд", "качественный слушатель, цель для оптимизации Директа"),
    ("tale_complete", "Сказка: дослушал до конца", "глубокое вовлечение"),
    ("sleep_timer", "Таймер сна: включил", "использует фишку сайта"),
    ("sleep_sound", "Звуки для сна: включил", "раздел звуков для сна"),
    ("favorite_add", "Добавил в любимые", "вернётся снова"),
    ("tale_download", "Скачал сказку", "слушает без интернета"),
    ("tale_download_all", "Скачал все сказки", "сильный интерес"),
    ("app_install_click", "Нажал «Установить приложение»", "интерес к приложению"),
    ("app_install", "Установил приложение", "постоянный слушатель"),
    ("register", "Регистрация в кабинете", "будущая подписка"),
    ("login", "Вход в кабинет", "вернувшийся пользователь"),
    ("riddle_answer", "Загадки: открыл отгадку", "раздел загадок"),
    ("card_open", "Азбука/цифры/животные: открыл карточку", "развивающие разделы"),
    ("coloring", "Раскраски: распечатал или скачал", "раздел раскрасок"),
]


def existing():
    return mget(f"/management/v1/counter/{COUNTER}/goals").get("goals", [])


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    goals = existing()
    have = {c.get("url") for g in goals if g.get("type") == "action" for c in g.get("conditions", [])}
    if "--stat" not in sys.argv:
        for ident, name, _ in GOALS:
            if ident in have:
                continue
            r = mpost(f"/management/v1/counter/{COUNTER}/goals",
                      {"goal": {"name": name, "type": "action",
                                "conditions": [{"type": "exact", "url": ident}]}})
            print("создана:", r["goal"]["id"], name)
        goals = existing()

    ids = {}
    for g in goals:
        ident = next((c.get("url") for c in g.get("conditions", []) if g.get("type") == "action"), None)
        ids[g["id"]] = (g["name"], g["type"], ident)

    reached = {}
    if "--stat" in sys.argv and ids:
        metrics = ",".join(f"ym:s:goal{gid}reaches" for gid in list(ids)[:20])
        tot = stat(metrics)["totals"]
        reached = dict(zip(list(ids)[:20], tot))

    print(f"\nЦели счётчика {COUNTER}: {len(ids)}")
    for gid, (name, typ, ident) in ids.items():
        extra = f"  достижений за 7 дней: {int(reached[gid])}" if gid in reached else ""
        print(f"  {gid:>10}  {typ:<7} {ident or '':<18} {name}{extra}")
    with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "metrika-goals.json"), "w", encoding="utf-8") as f:
        json.dump([{"id": k, "name": v[0], "type": v[1], "event": v[2]} for k, v in ids.items()], f,
                  ensure_ascii=False, indent=1)


if __name__ == "__main__":
    main()
