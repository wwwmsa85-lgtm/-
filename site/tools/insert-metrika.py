"""Вставляет (или обновляет) счётчик Яндекс Метрики и уведомление о cookie из tools/metrika.html сразу после <body>
в index.html и politika.html. Страницы сказок получают счётчик через tools/build-pages.py."""
import re
from pathlib import Path

SITE = Path(__file__).resolve().parent.parent
SNIPPET = (SITE / "tools" / "metrika.html").read_text(encoding="utf-8").rstrip("\n")
# Блок = счётчик + уведомление о cookie (до метки «/metrika-cookie»), чтобы повторный запуск не дублировал код
BLOCK = re.compile(r"\n?[ \t]*<!-- Yandex\.Metrika counter.*?<!-- /Yandex\.Metrika counter -->"
                   r"(?:\s*<!-- Уведомление о cookie.*?</script>)?(?:\s*<!-- /metrika-cookie -->)?", re.S)


def apply(text: str) -> str:
    text = BLOCK.sub("", text)
    return re.sub(r"(<body[^>]*>)", lambda m: m.group(1) + "\n" + SNIPPET, text, count=1)


def main():
    for name in ("index.html", "politika.html", "soglasie.html"):
        p = SITE / name
        old = p.read_text(encoding="utf-8")
        new = apply(old)
        if new != old:
            p.write_text(new, encoding="utf-8", newline="\n")
            print("счётчик вставлен:", name)
        else:
            print("без изменений:", name)


if __name__ == "__main__":
    main()
