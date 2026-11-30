/* ===== Реклама РСЯ (Рекламная сеть Яндекса) =====
   Как включить: зарегистрироваться на partner.yandex.ru, создать RTB-блоки и вписать их номера ниже
   (вида "R-A-1234567-1"), затем ENABLED: true, python tools/bump-version.py и выложить сайт.
   Пока ENABLED: false или номер блока пуст — места под рекламу не видны и код Яндекса не загружается.

   Правила «Сказочного домика»:
   - реклама только в каталоге, разделах и на страницах сказок; никогда — в плеере, тёмном экране и «Звуках для сна»;
   - вошедшим в кабинет и подписчикам реклама не показывается (флаг ставит js/app.js);
   - код Яндекса грузится, только когда место под рекламу появляется на экране (сайт не тормозит);
   - на компьютере при проверке (localhost) реклама не грузится — видна пунктирная заглушка. */
(function () {
  const ADS = {
    ENABLED: false,
    BLOCKS: {
      home: "",   // главная: под списком сказок
      cat: "",  // разделы: басни, колыбельные, загадки, алфавит и т. д.
      tale: "",   // страница сказки: под текстом, перед «Послушайте ещё»
    },
    NO_ADS_SECTIONS: ["sleep"],   // разделы без рекламы
  };

  const local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
  const noAdsUser = () => { try { return localStorage.getItem("skazki_noads") === "1"; } catch { return false; } };
  let loader = null, n = 0;

  function loadYandex() {
    if (!loader) loader = new Promise(resolve => {
      window.yaContextCb = window.yaContextCb || [];
      const s = document.createElement("script");
      s.src = "https://yandex.ru/ads/system/context.js"; s.async = true;
      s.onload = resolve; s.onerror = resolve;
      document.head.appendChild(s);
    });
    return loader;
  }

  function render(slot) {
    const blockId = ADS.BLOCKS[slot.dataset.ad];
    const box = document.createElement("div");
    box.id = `yandex_rtb_${blockId}_${++n}`;
    slot.querySelector(".ad-slot__box").replaceChildren(box);
    if (local) { box.className = "ad-slot__stub"; box.textContent = `Здесь будет реклама (блок «${slot.dataset.ad}»)`; return; }
    loadYandex().then(() => window.yaContextCb.push(() => {
      Ya.Context.AdvManager.render({ blockId, renderTo: box.id, pageNumber: n });
    }));
  }

  const io = "IntersectionObserver" in window ? new IntersectionObserver(entries => {
    for (const e of entries) if (e.isIntersecting) { io.unobserve(e.target); render(e.target); }
  }, { rootMargin: "200px" }) : null;

  // Показать / обновить места под рекламу. section — текущий раздел (чтобы не ставить рекламу в «Звуки для сна»),
  // empty = true — в разделе пока нечего показывать (заглушка «Скоро здесь») — тогда и рекламы нет.
  function refresh(section, empty) {
    const on = ADS.ENABLED && !empty && !noAdsUser() && !ADS.NO_ADS_SECTIONS.includes(section);
    document.querySelectorAll(".ad-slot[data-ad]").forEach(slot => {
      const show = on && !!ADS.BLOCKS[slot.dataset.ad] && !slot.parentElement.closest("[hidden]");
      if (!show) { slot.hidden = true; slot.querySelector(".ad-slot__box").replaceChildren(); if (io) io.unobserve(slot); return; }
      if (!slot.hidden && slot.dataset.section === String(section)) return;   // уже показана для этого раздела
      slot.hidden = false; slot.dataset.section = String(section);
      slot.querySelector(".ad-slot__box").replaceChildren();
      io ? io.observe(slot) : render(slot);
    });
  }

  window.SkazkiAds = { refresh };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => refresh(""));
  else refresh("");
})();
