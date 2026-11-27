"""Рисует 20 простых раскрасок (контуры) для «Сказочного домика».
Для каждой: coloring/<id>.svg (исходник), coloring/<id>.pdf (лист А4 для печати), coloring/<id>.png (картинка для сайта).
PDF и PNG делает Microsoft Edge в фоновом режиме. Пишет api/_inc/seed-coloring.json.
Запуск из папки site:  python tools/make-coloring.py
"""
import json
import math
import os
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "coloring")
EDGE = next((p for p in [r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
                         r"C:\Program Files\Microsoft\Edge\Application\msedge.exe"] if os.path.exists(p)), None)

S = 'fill="#fff" stroke="#111" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"'
L = 'fill="none" stroke="#111" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"'
D = 'fill="#111"'


def c(x, y, r, st=S): return f'<circle cx="{x}" cy="{y}" r="{r}" {st}/>'
def e(x, y, rx, ry, st=S, rot=0): return f'<ellipse cx="{x}" cy="{y}" rx="{rx}" ry="{ry}" {st} transform="rotate({rot} {x} {y})"/>'
def r(x, y, w, h, rr=0, st=S): return f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{rr}" {st}/>'
def p(d, st=S): return f'<path d="{d}" {st}/>'
def poly(pts, st=S): return f'<polygon points="{" ".join(f"{x},{y}" for x, y in pts)}" {st}/>'
def eyes(x1, x2, y, rr=2.6): return c(x1, y, rr, D) + c(x2, y, rr, D)
def smile(x, y, w, h=None): return p(f"M{x - w} {y} Q{x} {y + (h or w * .8)} {x + w} {y}", L)
def grass(y=250): return p("M20 %d " % y + " ".join(f"Q{25 + i * 10} {y - 12} {30 + i * 10} {y}" for i in range(17)), L)


def sun():
    rays = "".join(p(f"M{105 + 52 * math.cos(a)} {140 + 52 * math.sin(a)} L{105 + 78 * math.cos(a)} {140 + 78 * math.sin(a)}", L)
                   for a in [i * math.pi / 6 for i in range(12)])
    return rays + c(105, 140, 44) + eyes(90, 120, 130, 3.4) + smile(105, 152, 18) + c(80, 150, 6) + c(130, 150, 6)


def house():
    return (r(55, 130, 100, 100) + poly([(40, 132), (105, 70), (170, 132)]) + r(130, 80, 16, 32) + r(90, 170, 30, 60, 3)
            + c(114, 200, 2.4, D) + r(65, 145, 22, 22) + p("M76 145 V167 M65 156 H87", L) + r(123, 145, 22, 22) + p("M134 145 V167 M123 156 H145", L)
            + c(105, 105, 9) + grass(232) + c(175, 40, 14) + p("M20 60 Q35 48 50 60 Q65 48 80 60", L))


def fish():
    return (e(98, 150, 55, 34) + poly([(150, 150), (185, 120), (185, 180)]) + p("M85 118 Q100 95 120 120", S)
            + p("M85 182 Q100 200 115 180", S) + c(70, 142, 6) + c(70, 142, 2.5, D) + smile(62, 160, 7, 4)
            + "".join(p(f"M{x} 128 Q{x + 8} 150 {x} 172", L) for x in (95, 112, 128))
            + c(45, 105, 6) + c(35, 85, 4) + c(48, 68, 5) + p("M20 230 Q50 215 80 230 T140 230 T200 230", L))


def kolobok():
    return (p("M10 220 Q60 200 105 215 T200 210", L) + c(105, 165, 42) + eyes(92, 118, 156, 3.4) + smile(105, 176, 14)
            + c(84, 172, 5) + c(126, 172, 5) + poly([(30, 210), (45, 150), (60, 210)]) + r(42, 210, 6, 14)
            + poly([(150, 205), (168, 140), (186, 205)]) + r(165, 205, 6, 14) + c(170, 45, 13) + p("M30 50 Q45 38 60 50 Q75 38 90 50", L))


def mushroom():
    spots = "".join(c(x, y, rr) for x, y, rr in [(80, 120, 8), (110, 105, 9), (140, 122, 7), (100, 135, 5)])
    return (p("M70 160 Q70 230 85 235 L125 235 Q140 230 140 160 Z") + p("M40 160 Q105 50 170 160 Z") + spots
            + eyes(95, 115, 190) + smile(105, 205, 8) + grass(240) + c(45, 210, 7) + c(170, 215, 6))


def tree():
    return (poly([(105, 45), (150, 110), (60, 110)]) + poly([(105, 80), (165, 160), (45, 160)]) + poly([(105, 120), (180, 215), (30, 215)])
            + r(95, 215, 20, 22) + poly([(105, 25), (111, 40), (126, 40), (114, 49), (119, 64), (105, 55), (91, 64), (96, 49), (84, 40), (99, 40)])
            + "".join(c(x, y, 6) for x, y in [(90, 100), (125, 140), (80, 150), (120, 195), (70, 200), (150, 200)]))


def car():
    return (p("M30 175 L40 140 L75 135 L95 105 L145 105 L165 135 L185 145 L185 175 Z") + p("M82 135 L100 113 L120 113 L120 135 Z")
            + p("M128 113 L142 113 L157 135 L128 135 Z") + c(65, 178, 18) + c(65, 178, 7) + c(150, 178, 18) + c(150, 178, 7)
            + r(176, 150, 10, 8, 2) + p("M15 200 H195", L) + c(40, 60, 14))


def boat():
    return (p("M40 165 L170 165 L150 195 L60 195 Z") + p("M105 60 L105 165", L) + poly([(108, 65), (108, 155), (165, 155)])
            + poly([(102, 80), (102, 155), (55, 155)]) + poly([(105, 60), (125, 66), (105, 72)]) + c(80, 180, 5) + c(105, 180, 5) + c(130, 180, 5)
            + p("M10 205 Q30 195 50 205 T90 205 T130 205 T170 205 T210 205", L) + p("M10 225 Q30 215 50 225 T90 225 T130 225 T170 225 T210 225", L)
            + c(175, 50, 14))


def butterfly():
    return (e(75, 115, 38, 30, S, -20) + e(135, 115, 38, 30, S, 20) + e(80, 165, 26, 22, S, 20) + e(130, 165, 26, 22, S, -20)
            + c(70, 112, 10) + c(140, 112, 10) + c(82, 166, 7) + c(128, 166, 7) + e(105, 140, 7, 42) + c(105, 95, 10)
            + p("M100 87 Q92 65 82 60", L) + p("M110 87 Q118 65 128 60", L) + c(82, 60, 3, D) + c(128, 60, 3, D) + eyes(101, 109, 94, 1.6))


def flower():
    pet = "".join(e(105 + 30 * math.cos(a), 105 + 30 * math.sin(a), 20, 13, S, math.degrees(a)) for a in [i * math.pi / 4 for i in range(8)])
    return (p("M105 140 Q100 190 105 240", L) + p("M104 190 Q70 170 62 190 Q80 205 104 195", S) + p("M106 210 Q140 190 148 208 Q130 222 106 215", S)
            + pet + c(105, 105, 20) + eyes(98, 112, 101, 2) + smile(105, 110, 6, 4) + grass(242))


def apple():
    return (p("M105 90 Q60 60 45 120 Q40 190 90 215 Q105 222 120 215 Q170 190 165 120 Q150 60 105 90 Z") + p("M105 90 Q108 70 115 55", L)
            + p("M112 70 Q140 50 155 70 Q135 85 112 70 Z") + eyes(90, 120, 140, 3) + smile(105, 160, 12) + p("M60 120 Q62 105 72 98", L))


def cat():
    return (e(105, 185, 45, 42) + c(105, 115, 36) + poly([(76, 95), (78, 62), (98, 82)]) + poly([(134, 95), (132, 62), (112, 82)])
            + eyes(92, 118, 110, 3.4) + poly([(101, 122), (109, 122), (105, 127)], D) + p("M105 127 Q98 135 92 131 M105 127 Q112 135 118 131", L)
            + p("M70 120 L88 124 M70 130 L88 128 M140 120 L122 124 M140 130 L122 128", L) + p("M148 200 Q185 190 175 150", L)
            + e(85, 222, 14, 8) + e(125, 222, 14, 8))


def bunny():
    return (e(85, 60, 11, 34, S, -8) + e(125, 60, 11, 34, S, 8) + e(85, 62, 5, 22, L, -8) + e(125, 62, 5, 22, L, 8)
            + c(105, 120, 32) + e(105, 190, 38, 42) + e(105, 195, 20, 24) + eyes(94, 116, 115, 3.2) + c(105, 128, 3.5, D)
            + p("M105 131 Q99 138 94 135 M105 131 Q111 138 116 135", L) + e(85, 230, 14, 8) + e(125, 230, 14, 8) + p("M150 236 Q158 205 168 236 Z") + p("M159 207 Q154 196 150 192 M159 207 Q166 196 170 193", L))


def snail():
    sp = "M120 165 " + " ".join(f"L{120 + (4 + t * 1.6) * math.cos(t)} {150 + (4 + t * 1.6) * math.sin(t)}" for t in [i * 0.3 for i in range(1, 75)])
    return (p("M30 195 Q30 175 60 175 L175 175 Q190 175 190 195 Z") + c(120, 150, 42) + p(sp, L)
            + p("M60 178 Q50 140 58 125", L) + p("M68 178 Q70 140 80 128", L) + c(58, 125, 4) + c(80, 128, 4) + eyes(48, 64, 185, 2.4) + grass(225))


def bear():
    return (c(70, 80, 16) + c(140, 80, 16) + c(70, 80, 7) + c(140, 80, 7) + c(105, 115, 42) + e(105, 132, 20, 15) + e(105, 124, 8, 5, D)
            + smile(105, 137, 7, 5) + eyes(90, 120, 106, 3.4) + e(105, 200, 48, 40) + e(105, 205, 26, 24) + c(60, 175, 13) + c(150, 175, 13)
            + e(80, 238, 16, 9) + e(130, 238, 16, 9))


def rainbow():
    arcs = "".join(p(f"M{105 - rr} 170 A{rr} {rr} 0 0 1 {105 + rr} 170", L) for rr in (80, 68, 56, 44, 32))
    cloud = lambda x, y: c(x - 14, y, 14) + c(x + 6, y - 8, 18) + c(x + 24, y, 14) + r(x - 28, y, 66, 14, 7)
    return arcs + cloud(42, 168) + cloud(154, 168) + c(170, 50, 12) + p("M20 230 Q60 215 100 230 T190 230", L) + c(40, 60, 4) + c(60, 45, 3)


def balloons():
    b = lambda x, y, rx, ry: e(x, y, rx, ry) + poly([(x - 4, y + ry + 4), (x + 4, y + ry + 4), (x, y + ry - 1)]) + p(f"M{x} {y + ry + 4} Q{x - 10} {y + ry + 40} 105 225", L)
    return b(70, 95, 28, 34) + b(140, 85, 26, 32) + b(105, 130, 25, 30) + p("M60 85 Q62 72 70 67", L) + p("M131 76 Q133 64 140 60", L) + c(105, 228, 4, D)


def rocket():
    return (p("M105 40 Q140 80 135 160 L75 160 Q70 80 105 40 Z") + c(105, 100, 14) + c(105, 100, 8) + poly([(75, 130), (50, 175), (75, 160)])
            + poly([(135, 130), (160, 175), (135, 160)]) + p("M85 160 Q90 195 105 205 Q120 195 125 160 Z") + p("M95 165 Q98 182 105 188 Q112 182 115 165", L)
            + "".join(poly([(x, y - 6), (x + 2, y - 2), (x + 6, y), (x + 2, y + 2), (x, y + 6), (x - 2, y + 2), (x - 6, y), (x - 2, y - 2)]) for x, y in [(35, 60), (175, 45), (170, 120), (40, 130), (160, 210), (50, 220)]))


def ladybug():
    return (p("M30 210 Q60 130 160 110 Q185 160 120 215 Q75 235 30 210 Z") + p("M45 205 Q100 165 155 118", L) + c(105, 165, 36) + p("M105 129 V201", L)
            + c(105, 135, 14) + "".join(c(x, y, 6) for x, y in [(88, 155), (122, 155), (85, 182), (125, 182)])
            + p("M98 124 Q92 108 85 104 M112 124 Q118 108 125 104", L) + c(85, 104, 3, D) + c(125, 104, 3, D) + eyes(100, 110, 134, 1.8))


def owl():
    return (p("M20 215 Q105 200 195 210", L) + e(105, 150, 48, 62) + poly([(65, 100), (62, 70), (85, 92)]) + poly([(145, 100), (148, 70), (125, 92)])
            + c(85, 125, 17) + c(125, 125, 17) + c(85, 125, 6, D) + c(125, 125, 6, D) + poly([(98, 140), (112, 140), (105, 152)])
            + e(105, 180, 26, 28) + p("M92 172 Q98 178 104 172 Q110 178 116 172 M92 186 Q98 192 104 186 Q110 192 116 186", L)
            + p("M60 150 Q50 180 66 200", L) + p("M150 150 Q160 180 144 200", L) + p("M90 210 l-4 8 M100 210 v9 M110 210 l4 8", L) + c(175, 45, 12))


PAGES = [("sun", "Солнышко", "☀️", sun), ("house", "Домик", "🏠", house), ("fish", "Рыбка", "🐟", fish), ("kolobok", "Колобок", "🟡", kolobok),
         ("mushroom", "Грибок", "🍄", mushroom), ("tree", "Ёлочка", "🎄", tree), ("car", "Машинка", "🚗", car), ("boat", "Кораблик", "⛵", boat),
         ("butterfly", "Бабочка", "🦋", butterfly), ("flower", "Цветок", "🌼", flower), ("apple", "Яблочко", "🍎", apple), ("cat", "Котик", "🐱", cat),
         ("bunny", "Зайчик", "🐰", bunny), ("snail", "Улитка", "🐌", snail), ("bear", "Мишка", "🐻", bear), ("rainbow", "Радуга", "🌈", rainbow),
         ("balloons", "Воздушные шарики", "🎈", balloons), ("rocket", "Ракета", "🚀", rocket), ("ladybug", "Божья коровка", "🐞", ladybug), ("owl", "Совушка", "🦉", owl)]


def svg(title, body):
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 210 297" width="210mm" height="297mm">
<rect width="210" height="297" fill="#fff"/>
<rect x="8" y="8" width="194" height="281" rx="10" fill="none" stroke="#111" stroke-width="1.2"/>
<text x="105" y="27" text-anchor="middle" font-family="Arial, sans-serif" font-size="11" font-weight="bold">{title}</text>
<g transform="translate(0 18)">{body}</g>
<text x="105" y="282" text-anchor="middle" font-family="Arial, sans-serif" font-size="5" fill="#666">Раскраска «Сказочного домика» · сказочный-домик.рф</text>
</svg>'''


def main():
    os.makedirs(OUT, exist_ok=True)
    seed = []
    for pid, title, emo, fn in PAGES:
        sv = svg(title, fn())
        open(os.path.join(OUT, f"{pid}.svg"), "w", encoding="utf-8").write(sv)
        html = os.path.join(OUT, f"_{pid}.html")
        open(html, "w", encoding="utf-8").write(f'<!doctype html><meta charset="utf-8"><style>@page{{size:A4;margin:0}}html,body{{margin:0}}svg{{display:block;width:210mm;height:297mm}}</style>{sv}')
        if EDGE:
            url = "file:///" + html.replace("\\", "/")
            subprocess.run([EDGE, "--headless", "--disable-gpu", "--no-pdf-header-footer", f"--print-to-pdf={os.path.join(OUT, pid + '.pdf')}", url], capture_output=True, timeout=120)
            png_html = os.path.join(OUT, f"_{pid}_png.html")
            open(png_html, "w", encoding="utf-8").write(f'<!doctype html><meta charset="utf-8"><style>html,body{{margin:0;background:#fff}}svg{{display:block;width:420px;height:594px}}</style>{sv}')
            subprocess.run([EDGE, "--headless", "--disable-gpu", "--hide-scrollbars", "--window-size=420,594",
                            f"--screenshot={os.path.join(OUT, pid + '.png')}", "file:///" + png_html.replace("\\", "/")], capture_output=True, timeout=120)
            os.remove(png_html)
        os.remove(html)
        seed.append({"id": f"c-{pid}", "title": title, "emoji": emo, "image": f"coloring/{pid}.png", "file": f"coloring/{pid}.pdf"})
    with open(os.path.join(ROOT, "api", "_inc", "seed-coloring.json"), "w", encoding="utf-8", newline="\n") as f:
        json.dump(seed, f, ensure_ascii=False, indent=1)
    ok = sum(os.path.exists(os.path.join(OUT, f"{x[0]}.pdf")) and os.path.exists(os.path.join(OUT, f"{x[0]}.png")) for x in PAGES)
    print(f"Раскрасок: {len(PAGES)}, PDF+PNG готово: {ok}" + ("" if EDGE else " (Edge не найден — только SVG)"))


if __name__ == "__main__":
    main()
