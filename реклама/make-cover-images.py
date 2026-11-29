# -*- coding: utf-8 -*-
"""Готовит обложки сказок с сайта для объявлений Директа.

Вход:  реклама/картинки/обложки-сайта/<slug>-<дата>.jpg|png  (скачаны с хостинга: public_html/covers/)
Выход: реклама/картинки/сказки/<slug>-1x1.jpg   — квадрат 1080×1080 (обрезка по центру)
       реклама/картинки/сказки/<slug>-16x9.jpg  — 1280×720: картинка целиком по центру на размытом фоне
Требования Директа: стороны 450–5000 px, 1:1…4:3 (обычные), 16:9 от 1080×607 (широкие), файл ≤10 МБ.
"""
import glob
import os
import re

from PIL import Image, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, "картинки", "обложки-сайта")
DST = os.path.join(HERE, "картинки", "сказки")


def main():
    os.makedirs(DST, exist_ok=True)
    for p in sorted(glob.glob(os.path.join(SRC, "*"))):
        slug = re.sub(r"-\d{14}$", "", os.path.splitext(os.path.basename(p))[0])
        im = Image.open(p).convert("RGB")
        w, h = im.size
        s = min(w, h)
        sq = im.crop(((w - s) // 2, (h - s) // 2, (w - s) // 2 + s, (h - s) // 2 + s)).resize((1080, 1080), Image.LANCZOS)
        sq.save(os.path.join(DST, f"{slug}-1x1.jpg"), quality=90)
        W, H = 1280, 720
        bg = im.resize((W, int(h * W / w)) if w / h < W / H else (int(w * H / h), H), Image.LANCZOS)
        bg = bg.crop(((bg.width - W) // 2, (bg.height - H) // 2, (bg.width - W) // 2 + W, (bg.height - H) // 2 + H))
        bg = bg.filter(ImageFilter.GaussianBlur(28))
        k = min(W / w, H / h)
        fg = im.resize((int(w * k), int(h * k)), Image.LANCZOS)
        bg.paste(fg, ((W - fg.width) // 2, (H - fg.height) // 2))
        bg.save(os.path.join(DST, f"{slug}-16x9.jpg"), quality=90)
        print(slug, im.size, "→ 1080×1080, 1280×720")


if __name__ == "__main__":
    main()
