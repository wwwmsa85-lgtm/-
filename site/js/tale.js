/* ===== Плеер на странице сказки (skazka/<id>.html) =====
   Один тап по «Слушать» — сказка сразу играет здесь же, без перехода и перезагрузки.
   Запоминает место (как «Мои сказки» на главной), считает включения и цели Метрики. */
(function () {
  const $ = id => document.getElementById(id);
  const box = $("tp"); if (!box) return;
  const audio = $("tpAudio"), btn = $("tpPlay"), seek = $("tpSeek");
  const id = box.dataset.id, title = box.dataset.title;
  const store = {
    get: (k, d) => { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch { return d; } },
    set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
  };
  const goal = (name, params) => { try { if (typeof ym === "function") ym(114192297, "reachGoal", name, params); } catch {} };
  const fmt = s => { s = Math.max(0, Math.floor(s || 0)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
  const dur = () => (isFinite(audio.duration) && audio.duration) || Number(box.dataset.sec) || 0;
  let started = false, goalListen = false, lastSave = 0, dragging = false;

  // продолжить с места, где остановились (если не у самого конца)
  const saved = (store.get("progress", {}) || {})[id] || 0;
  if (saved > 5 && saved < dur() - 10) {
    $("tpLabel").textContent = `Продолжить с ${fmt(saved)}`;
    audio.addEventListener("loadedmetadata", () => { if (!started) audio.currentTime = saved; }, { once: true });
  }

  function paint() {
    const playing = !audio.paused;
    box.classList.toggle("is-playing", playing);
    btn.setAttribute("aria-label", playing ? "Пауза" : "Слушать");
    if (started) $("tpLabel").textContent = playing ? "Пауза" : "Продолжить";
  }
  function toggle() {
    if (audio.paused) {
      if (!started && saved > 5 && audio.currentTime < 1 && saved < dur() - 10) audio.currentTime = saved;
      const p = audio.play();   // запуск прямо в обработчике нажатия — браузеры разрешают сразу
      if (p && p.catch) p.catch(() => { $("tpLabel").textContent = "Нажмите ещё раз"; });
      if (!started) {
        started = true;
        goal("tale_play", { tale: id, from: "tale_page" });
        try {
          fetch("../api/index.php?a=play", { method: "POST", keepalive: true, credentials: "same-origin",
            headers: { "Content-Type": "application/json", "X-Skazki": "1" }, body: JSON.stringify({ id }) }).catch(() => {});
        } catch {}
        const h = store.get("history", []) || [];
        store.set("history", [id, ...h.filter(x => x !== id)].slice(0, 20));
      }
    } else audio.pause();
  }
  btn.addEventListener("click", toggle);
  $("tpBack").addEventListener("click", () => { audio.currentTime = Math.max(0, audio.currentTime - 15); });
  $("tpFwd").addEventListener("click", () => { audio.currentTime = Math.min(dur(), audio.currentTime + 15); });
  audio.addEventListener("play", paint);
  audio.addEventListener("pause", paint);
  audio.addEventListener("loadedmetadata", () => { $("tpDur").textContent = fmt(dur()); });
  audio.addEventListener("timeupdate", () => {
    const d = dur();
    if (!dragging) seek.value = d ? Math.round(audio.currentTime / d * 1000) : 0;
    $("tpCur").textContent = fmt(audio.currentTime);
    if (!goalListen && audio.currentTime >= 40) { goalListen = true; goal("tale_listen", { tale: id }); }
    if (Date.now() - lastSave > 5000) {
      lastSave = Date.now();
      const pr = store.get("progress", {}) || {}; pr[id] = Math.floor(audio.currentTime); store.set("progress", pr);
      store.set("last", { id, time: audio.currentTime, queue: [id] });
    }
  });
  audio.addEventListener("ended", () => {
    goal("tale_complete", { tale: id });
    const pr = store.get("progress", {}) || {}; delete pr[id]; store.set("progress", pr);
    started = false; $("tpLabel").textContent = "Послушать ещё раз"; paint();
  });
  seek.addEventListener("input", () => { dragging = true; $("tpCur").textContent = fmt(seek.value / 1000 * dur()); });
  seek.addEventListener("change", () => { audio.currentTime = seek.value / 1000 * dur(); dragging = false; });

  // экран блокировки и наушники
  if ("mediaSession" in navigator) {
    try {
      navigator.mediaSession.metadata = new MediaMetadata({ title, artist: "Сказочный домик",
        artwork: [{ src: box.dataset.art, sizes: "512x512", type: "image/png" }] });
      navigator.mediaSession.setActionHandler("play", () => audio.play());
      navigator.mediaSession.setActionHandler("pause", () => audio.pause());
      navigator.mediaSession.setActionHandler("seekbackward", () => { audio.currentTime -= 15; });
      navigator.mediaSession.setActionHandler("seekforward", () => { audio.currentTime += 15; });
    } catch {}
  }
})();
