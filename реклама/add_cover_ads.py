# -*- coding: utf-8 -*-
"""Объявления с обложками сказок с сайта: какую картинку увидел — на страницу той же сказки и попал.

Запуск:  python реклама/add_cover_ads.py   (повторный запуск безопасен; номера — в rsya1-ids.json)

1. Загружает обложки (реклама/картинки/сказки/<slug>-1x1.jpg и -16x9.jpg) в Директ.
2. Группы отдельных сказок: старое объявление получает 5-ю картинку — обложку этой сказки
   (оно и так ведёт на страницу сказки) + новое объявление только с обложкой.
3. Общие группы (сказки на ночь, аудиосказки, народные, по возрасту): по объявлению на каждую сказку
   с её обложкой и ссылкой на её страницу. Директ сам показывает чаще те, что лучше приводят слушателей
   (стратегия «Максимум конверсий» оптимизирует показы объявлений внутри группы).
4. Отправляет новые объявления на модерацию.
"""
import base64
import importlib.util
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from direct_api import v5  # noqa: E402

spec = importlib.util.spec_from_file_location("c", os.path.join(HERE, "create_rsya1.py"))
c = importlib.util.module_from_spec(spec)
spec.loader.exec_module(c)
sem, ads = c.sem, c.ads

GENERAL = ["Сказки на ночь", "Аудиосказки слушать", "Русские народные сказки", "Сказки по возрасту"]
IMG_DIR = os.path.join(HERE, "картинки", "сказки")


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    d = c.ids()
    tales = [(t, slug) for t, slug, _ in sem.TALES if os.path.exists(os.path.join(IMG_DIR, f"{slug}-1x1.jpg"))]
    print("сказок с обложками:", len(tales))

    # 1. Загрузка обложек
    d.setdefault("cover_images", {})
    files = [f"{slug}-{v}.jpg" for _, slug in tales for v in ("1x1", "16x9") if f"{slug}-{v}.jpg" not in d["cover_images"]]
    for i in range(0, len(files), 3):
        chunk = files[i:i + 3]
        items = [{"ImageData": base64.b64encode(open(os.path.join(IMG_DIR, f), "rb").read()).decode(), "Name": f}
                 for f in chunk]
        res = v5("adimages", "add", {"AdImages": items})["AddResults"]
        for f, r in zip(chunk, res):
            if r.get("AdImageHash"):
                d["cover_images"][f] = r["AdImageHash"]
            else:
                print("  картинка не загружена:", f, r.get("Errors"))
        c.save(d)
    print("обложек в Директе:", len(d["cover_images"]))
    cov = lambda slug: [d["cover_images"][f"{slug}-1x1.jpg"], d["cover_images"][f"{slug}-16x9.jpg"]]  # noqa: E731
    landing = {n: l for n, l, _ in sem.GROUPS}
    d.setdefault("cover_ads", {})

    # 2a. Старые объявления групп сказок: + обложка
    if not d.get("cover_added_to_old"):
        upd = []
        for t, slug in tales:
            g = f"Сказка: {t}"
            for aid in d["groups"][g]["ads"][:1]:
                hashes = [d["images"][f] for th in c.themes_for(g) for f in c.IMG_THEME[th]][:4]
                upd.append({"Id": aid, "ResponsiveAd": {"AdImageHashes": {"Items": (hashes + [cov(slug)[0]])[:5]}}})
        res = v5("ads", "update", {"Ads": upd})["UpdateResults"]
        print("старым объявлениям сказок добавлена обложка:", sum(1 for r in res if not r.get("Errors")),
              [r["Errors"] for r in res if r.get("Errors")][:1])
        d["cover_added_to_old"] = True
        c.save(d)

    # 2b + 3. Новые объявления
    items, keys = [], []
    # В группе не больше 10 комбинаторных объявлений: 1 старое + 9 сказок. Сказки раскладываются по
    # общим группам со сдвигом, чтобы каждая попала хотя бы в одну группу (самые известные — в две).
    # Лимит Директа — 3 комбинаторных объявления в группе ЕПК: 1 общее + 2 со сказками.
    # 8 самых популярных сказок (частота из forecast_rsya1.py), по 2 разных в каждую общую группу.
    top = ["kolobok", "teremok", "krasnaya-shapochka", "skazka-o-rybake-i-rybke",
           "gusi-lebedi", "repka", "volk-i-semero-kozlyat", "tri-porosenka"]
    per_group = {g: set(top[gi * 2:gi * 2 + 2]) for gi, g in enumerate(GENERAL)}
    for t, slug in tales:
        heads, texts = ads.tale_ad(t)
        name = ads.TALE_INFO[t][0]
        key = f"Сказка: {t}|{slug}"
        if key not in d["cover_ads"]:
            items.append({"AdGroupId": d["groups"][f"Сказка: {t}"]["id"], "ResponsiveAd": {
                "Titles": heads[:7], "Texts": texts[:3], "Href": c.puny(landing[f"Сказка: {t}"]),
                "AdImageHashes": cov(slug), "SitelinkSetId": d["sitelinks"], "AdExtensionIds": d["callouts"]}})
            keys.append(key)
        for g in GENERAL:
            key = f"{g}|{slug}"
            if key in d["cover_ads"] or slug not in per_group[g]:
                continue
            gh, gt = c.ad_texts(g)
            word = "Басня" if ads.TALE_INFO[t][1].startswith("Басня") else "Сказка"
            titles = [h for h in [f"{word} «{name}» — слушать онлайн", f"«{name}» — добрая сказка на ночь"] + gh
                      if len(h) <= 56][:7]
            tx = [texts[0]] + gt[:2]
            items.append({"AdGroupId": d["groups"][g]["id"], "ResponsiveAd": {
                "Titles": titles, "Texts": tx, "Href": c.puny(landing[f"Сказка: {t}"]),
                "AdImageHashes": cov(slug), "SitelinkSetId": d["sitelinks"], "AdExtensionIds": d["callouts"]}})
            keys.append(key)
    new_ids = []
    for i in range(0, len(items), 100):
        res = v5("ads", "add", {"Ads": items[i:i + 100]})["AddResults"]
        for k, r in zip(keys[i:i + 100], res):
            if r.get("Id"):
                d["cover_ads"][k] = r["Id"]
                new_ids.append(r["Id"])
            else:
                print("  объявление не создано:", k, json.dumps(r.get("Errors"), ensure_ascii=False)[:250])
        c.save(d)
    print("новых объявлений:", len(new_ids), "| всего с обложками:", len(d["cover_ads"]))

    # 4. Модерация
    if new_ids:
        res = v5("ads", "moderate", {"SelectionCriteria": {"Ids": new_ids}})["ModerateResults"]
        print("на модерацию:", sum(1 for r in res if not r.get("Errors")),
              [r["Errors"] for r in res if r.get("Errors")][:1])


if __name__ == "__main__":
    main()
