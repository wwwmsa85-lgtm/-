/* ===== Сказочный дом — логика страницы и плеера ===== */
(function () {
  const $ = id => document.getElementById(id);
  const audio = $("audio");
  const AUDIO_DATA = typeof AUDIO !== "undefined" ? AUDIO : {};
  const store = {
    get: (k, d) => { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch { return d; } },
    set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
  };

  // Только сказки, у которых есть аудиофайл
  const stories = STORIES.filter(s => AUDIO_DATA[s.id]);
  const byId = Object.fromEntries(stories.map(s => [s.id, s]));

  const state = {
    tag: "all",
    queue: [],        // id сказок в порядке воспроизведения
    index: -1,
    timer: null,      // { mode: "minutes"|"end", until: ms }
    fading: false,
  };

  /* ---------- утилиты ---------- */
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmt = sec => { sec = Math.max(0, Math.floor(sec || 0)); return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`; };
  const minutesWord = m => { const n = m % 100, d = m % 10; return (n > 10 && n < 20) ? "минут" : d === 1 ? "минута" : (d >= 2 && d <= 4) ? "минуты" : "минут"; };
  const durLabel = s => { const sec = AUDIO_DATA[s.id].seconds; return sec ? `${Math.max(1, Math.round(sec / 60))} мин` : ""; };
  const current = () => byId[state.queue[state.index]];

  /* ---------- каталог ---------- */
  function filtered() {
    return stories.filter(s => state.tag === "all" || s.tags.includes(state.tag));
  }

  function renderChips() {
    $("chips").innerHTML = COLLECTIONS
      .filter(c => c.id === "all" || stories.some(s => s.tags.includes(c.id)))
      .map(c => `<button class="chip ${c.id === state.tag ? "is-active" : ""}" data-tag="${c.id}">${c.emoji} ${esc(c.title)}</button>`)
      .join("");
  }

  function renderStories() {
    const list = filtered();
    const col = COLLECTIONS.find(c => c.id === state.tag);
    $("listTitle").textContent = col ? col.title : "Все сказки";
    const total = list.reduce((a, s) => a + (AUDIO_DATA[s.id].seconds || 0), 0);
    const mins = Math.round(total / 60);
    $("listInfo").textContent = `${list.length} ${list.length === 1 ? "сказка" : list.length < 5 ? "сказки" : "сказок"} · ${mins} ${minutesWord(mins)}`;

    const cur = current();
    $("stories").innerHTML = list.map(s => `
      <button class="story ${cur && cur.id === s.id ? "is-current" : ""} ${cur && cur.id === s.id && !audio.paused ? "is-playing" : ""}" data-id="${s.id}">
        <div class="story__img ${s.bg}">${s.emoji}
          <span class="story__play">
            <svg class="ico-play" width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M7 4.5v15l13-7.5z"/></svg>
            <span class="eq"><i></i><i></i><i></i></span>
          </span>
        </div>
        <div class="story__body">
          <div class="story__title">${esc(s.title)}</div>
          <div class="story__meta">${durLabel(s)}</div>
        </div>
      </button>`).join("");
  }

  $("chips").addEventListener("click", e => {
    const b = e.target.closest(".chip"); if (!b) return;
    state.tag = b.dataset.tag;
    renderChips(); renderStories();
  });

  $("stories").addEventListener("click", e => {
    const card = e.target.closest(".story"); if (!card) return;
    const cur = current();
    if (cur && cur.id === card.dataset.id) { audio.paused ? audio.play() : audio.pause(); return; }
    const ids = filtered().map(s => s.id);
    startQueue(ids, ids.indexOf(card.dataset.id));
  });

  $("playAll").addEventListener("click", () => {
    startQueue(filtered().map(s => s.id), 0);
    openNow();
  });

  /* ---------- воспроизведение ---------- */
  function startQueue(ids, index, time = 0, autoplay = true) {
    state.queue = ids;
    load(index, time, autoplay);
  }

  function load(index, time = 0, autoplay = true) {
    if (index < 0 || index >= state.queue.length) return;
    state.index = index;
    const s = current();
    audio.src = AUDIO_DATA[s.id].file;
    if (!state.fading) audio.volume = 1;
    if (time) audio.addEventListener("loadedmetadata", () => { audio.currentTime = time; }, { once: true });
    if (autoplay) audio.play().catch(() => {});
    renderNow(); renderStories(); updateMediaSession();
    $("player").classList.add("is-visible");
    $("resume").hidden = true;
    store.set("last", { id: s.id, time, queue: state.queue });
  }

  const next = () => { if (state.index < state.queue.length - 1) load(state.index + 1); };
  const prev = () => { if (audio.currentTime > 5 || state.index === 0) audio.currentTime = 0; else load(state.index - 1); };

  audio.addEventListener("ended", () => {
    if (state.timer && state.timer.mode === "end") { setTimer(null); return; }
    if ($("autoNext").checked && state.index < state.queue.length - 1) {
      setTimeout(next, 2000); // короткая пауза между сказками
    } else {
      store.set("last", null); updateResume();
    }
  });

  ["play", "pause"].forEach(ev => audio.addEventListener(ev, () => {
    document.querySelectorAll(".i-play").forEach(i => i.style.display = audio.paused ? "" : "none");
    document.querySelectorAll(".i-pause").forEach(i => i.style.display = audio.paused ? "none" : "");
    document.querySelectorAll(".story.is-current").forEach(c => c.classList.toggle("is-playing", !audio.paused));
    if ("mediaSession" in navigator) navigator.mediaSession.playbackState = audio.paused ? "paused" : "playing";
  }));

  let lastSave = 0;
  audio.addEventListener("timeupdate", () => {
    const d = audio.duration || AUDIO_DATA[current()?.id]?.seconds || 0;
    const p = d ? audio.currentTime / d : 0;
    $("miniProgress").style.width = (p * 100) + "%";
    if (!seeking) $("seek").value = Math.round(p * 1000);
    $("tCur").textContent = fmt(audio.currentTime);
    $("tDur").textContent = fmt(d);
    if (Date.now() - lastSave > 5000 && current()) {
      lastSave = Date.now();
      store.set("last", { id: current().id, time: audio.currentTime, queue: state.queue });
    }
  });

  let seeking = false;
  $("seek").addEventListener("input", () => { seeking = true; });
  $("seek").addEventListener("change", () => {
    if (audio.duration) audio.currentTime = $("seek").value / 1000 * audio.duration;
    seeking = false;
  });

  document.addEventListener("click", e => {
    const b = e.target.closest("[data-act]"); if (!b) return;
    const act = b.dataset.act;
    if (act === "toggle") audio.paused ? audio.play() : audio.pause();
    if (act === "next") next();
    if (act === "prev") prev();
    if (act === "back") audio.currentTime = Math.max(0, audio.currentTime - 15);
    if (act === "fwd") audio.currentTime = Math.min(audio.duration || 0, audio.currentTime + 15);
  });

  /* ---------- экран «Сейчас играет» ---------- */
  function renderNow() {
    const s = current(); if (!s) return;
    for (const id of ["miniCover", "nowCover"]) { $(id).className = id === "miniCover" ? `player__cover ${s.bg}` : `now__cover ${s.bg}`; $(id).textContent = s.emoji; }
    $("miniTitle").textContent = s.title;
    $("nowTitle").textContent = s.title;
    $("nowSub").textContent = s.author;
    const left = state.queue.length - state.index - 1;
    $("miniSub").textContent = left > 0 && $("autoNext").checked ? `дальше: ${byId[state.queue[state.index + 1]].title}` : s.author;
    $("nowText").innerHTML = s.text.map(p => `<p>${esc(p)}</p>`).join("");
    $("ttsNote").hidden = AUDIO_DATA[s.id].narrator !== "tts";
    document.title = `${s.title} — Сказочный дом`;
  }

  function openNow() { $("now").classList.add("is-open"); document.body.style.overflow = "hidden"; }
  function closeNow() { $("now").classList.remove("is-open"); document.body.style.overflow = ""; }
  $("openNow").addEventListener("click", openNow);
  $("closeNow").addEventListener("click", closeNow);
  document.addEventListener("keydown", e => {
    if (e.key === "Escape") { if ($("blackout").classList.contains("is-on")) blackout(false); else closeNow(); }
    if (e.code === "Space" && current() && !/INPUT|BUTTON/.test(e.target.tagName)) { e.preventDefault(); audio.paused ? audio.play() : audio.pause(); }
  });

  $("showText").addEventListener("change", () => { $("nowText").hidden = !$("showText").checked; store.set("showText", $("showText").checked); });
  $("showText").checked = store.get("showText", false);
  $("nowText").hidden = !$("showText").checked;

  $("autoNext").checked = store.get("autoNext", true);
  $("autoNext").addEventListener("change", () => { store.set("autoNext", $("autoNext").checked); renderNow(); });

  /* ---------- таймер сна ---------- */
  const TIMER_OPTS = [
    { id: "off", label: "Выкл" },
    { id: "end", label: "После этой сказки" },
    { id: 15, label: "15 мин" },
    { id: 30, label: "30 мин" },
    { id: 45, label: "45 мин" },
    { id: 60, label: "1 час" },
  ];
  const FADE_SEC = 30;

  function timerId() { return !state.timer ? "off" : state.timer.mode === "end" ? "end" : state.timer.minutes; }

  function renderTimerOpts() {
    $("timerOpts").innerHTML = TIMER_OPTS.map(o =>
      `<button class="chip ${timerId() === o.id ? "is-active" : ""}" data-timer="${o.id}">${o.label}</button>`).join("");
  }
  $("timerOpts").addEventListener("click", e => {
    const b = e.target.closest("[data-timer]"); if (!b) return;
    const v = b.dataset.timer;
    setTimer(v === "off" ? null : v === "end" ? { mode: "end" } : { mode: "minutes", minutes: +v, until: Date.now() + v * 60000 });
  });

  function setTimer(t) {
    state.timer = t;
    if (!t) { audio.volume = 1; state.fading = false; }
    if (t && t.mode === "end" && audio.paused && current()) audio.play().catch(() => {});
    renderTimerOpts(); tickTimer();
  }

  function stopBySleep() {
    audio.pause();
    audio.volume = 1;
    state.fading = false;
    state.timer = null;
    renderTimerOpts(); tickTimer();
    blackout(false);
  }

  function tickTimer() {
    let label = "";
    const t = state.timer;
    if (t && t.mode === "minutes") {
      const left = Math.max(0, (t.until - Date.now()) / 1000);
      label = fmt(left);
      if (!audio.paused && left <= FADE_SEC) { state.fading = true; audio.volume = Math.max(0, left / FADE_SEC); }
      if (left <= 0) { stopBySleep(); return; }
    } else if (t && t.mode === "end") {
      label = "после сказки";
      const left = (audio.duration || 0) - audio.currentTime;
      if (!audio.paused && audio.duration && left <= FADE_SEC) audio.volume = Math.max(0.05, left / FADE_SEC);
    }
    $("timerLeft").textContent = label;
    $("miniTimer").textContent = t && t.mode === "minutes" ? "🌙 " + label : t ? "🌙" : "";
    $("headerTimerLabel").textContent = t ? "🌙 " + label : "Таймер сна";
    $("headerTimer").classList.toggle("is-on", !!t);
  }
  setInterval(tickTimer, 1000);

  $("headerTimer").addEventListener("click", () => {
    if (!current()) startQueue(filtered().map(s => s.id), 0, 0, false);
    openNow();
    $("timerOpts").scrollIntoView({ behavior: "smooth", block: "center" });
  });

  /* ---------- тёмный экран ---------- */
  function blackout(on) { $("blackout").classList.toggle("is-on", on); }
  $("blackoutBtn").addEventListener("click", () => blackout(true));
  $("blackout").addEventListener("click", () => blackout(false));

  /* ---------- управление с экрана блокировки / наушников ---------- */
  function updateMediaSession() {
    if (!("mediaSession" in navigator) || !current()) return;
    const s = current();
    navigator.mediaSession.metadata = new MediaMetadata({ title: s.title, artist: "Сказочный дом", album: s.author });
  }
  if ("mediaSession" in navigator) {
    const ms = navigator.mediaSession;
    ms.setActionHandler("play", () => audio.play());
    ms.setActionHandler("pause", () => audio.pause());
    ms.setActionHandler("previoustrack", prev);
    ms.setActionHandler("nexttrack", next);
    try { ms.setActionHandler("seekbackward", () => { audio.currentTime -= 15; }); ms.setActionHandler("seekforward", () => { audio.currentTime += 15; }); } catch {}
  }

  /* ---------- «Продолжить» ---------- */
  function updateResume() {
    const last = store.get("last", null);
    const btn = $("resume");
    if (last && byId[last.id] && !current()) {
      btn.hidden = false;
      btn.innerHTML = `<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M7 4.5v15l13-7.5z"/></svg> Продолжить <small>«${esc(byId[last.id].title)}»</small>`;
    } else btn.hidden = true;
  }
  $("resume").addEventListener("click", () => {
    const last = store.get("last", null); if (!last) return;
    const q = (last.queue || []).filter(id => byId[id]);
    const ids = q.length ? q : stories.map(s => s.id);
    startQueue(ids, Math.max(0, ids.indexOf(last.id)), last.time || 0);
    $("resume").hidden = true;
  });

  /* ---------- старт ---------- */
  $("year").textContent = new Date().getFullYear();
  renderChips(); renderStories(); renderTimerOpts(); updateResume();
})();
