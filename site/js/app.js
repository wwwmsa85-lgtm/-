/* ===== Сказочный домик — логика страницы и плеера ===== */
(function () {
  const $ = id => document.getElementById(id);
  const audio = $("audio");
  const AUDIO_DATA = typeof AUDIO !== "undefined" ? AUDIO : {};
  const store = {
    get: (k, d) => { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch { return d; } },
    set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
  };
  const AUDIO_CACHE = "skazki-audio";   // то же имя — в sw.js
  // Цели Яндекс Метрики (счётчик 114192297). Список целей и их создание — реклама/metrika_goals.py
  const goal = (name, params) => { try { if (typeof ym === "function") ym(114192297, "reachGoal", name, params); } catch {} };

  // Только сказки, у которых есть аудиофайл
  const stories = STORIES.filter(s => AUDIO_DATA[s.id]);
  const kindOf = s => s.kind || "tale";
  const tales = stories.filter(s => kindOf(s) === "tale");   // на главной — только сказки
  const EXTRA = typeof EXTRAS !== "undefined" ? EXTRAS : {};
  const byId = Object.fromEntries(stories.map(s => [s.id, s]));

  const state = {
    tag: "all",
    query: "",
    queue: [],        // id сказок в порядке воспроизведения
    index: -1,
    timer: null,      // { mode: "minutes"|"end", until: ms }
    fading: false,
    favs: store.get("favs", []).filter(id => byId[id]),
    offline: new Set(),   // id скачанных сказок
    history: store.get("history", []).filter(id => byId[id]),   // недавно слушали, новые первыми
    progress: store.get("progress", {}),                         // где остановились: id -> секунды
    view: "home",
  };

  /* ---------- утилиты ---------- */
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmt = sec => { sec = Math.max(0, Math.floor(sec || 0)); return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`; };
  const minutesWord = m => { const n = m % 100, d = m % 10; return (n > 10 && n < 20) ? "минут" : d === 1 ? "минута" : (d >= 2 && d <= 4) ? "минуты" : "минут"; };
  const talesWord = n => { const m = n % 100, d = n % 10; return (m > 10 && m < 20) ? "сказок" : d === 1 ? "сказка" : (d >= 2 && d <= 4) ? "сказки" : "сказок"; };
  const durLabel = s => { const sec = AUDIO_DATA[s.id].seconds; return sec ? `${Math.max(1, Math.round(sec / 60))} мин` : ""; };
  const norm = s => String(s).toLowerCase().replace(/ё/g, "е").replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim();
  const current = () => byId[state.queue[state.index]];
  const audioUrl = id => new URL(AUDIO_DATA[id].file, location.href).href;
  const pageUrl = id => new URL(`skazka/${id}.html`, location.href).href;
  const isFav = id => state.favs.includes(id);

  const heartSvg = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M12 21s-7.5-4.6-9.5-9.2C1.1 8.4 3.3 5 6.8 5c2 0 3.4 1.1 4.2 2.4C11.8 6.1 13.2 5 15.2 5c3.5 0 5.7 3.4 4.3 6.8C19.5 16.4 12 21 12 21z"/></svg>';

  /* ---------- каталог ---------- */
  function filtered(ignoreQuery) {
    const q = norm(state.query);
    return tales.filter(s =>
      (state.tag === "all" || (state.tag === "fav" ? isFav(s.id) : s.tags.includes(state.tag))) &&
      (ignoreQuery || !q || norm(s.title + " " + s.author).includes(q))
    );
  }

  function collections() {
    const list = COLLECTIONS.filter(c => c.id === "all" || tales.some(s => s.tags.includes(c.id)));
    if (state.favs.length) list.splice(1, 0, { id: "fav", title: "Любимые", emoji: "❤️" });
    return list;
  }

  function renderChips() {
    if (state.tag === "fav" && !state.favs.length) state.tag = "all";
    $("chips").innerHTML = collections()
      .map(c => `<button class="chip ${c.id === state.tag ? "is-active" : ""}" data-tag="${c.id}">${c.emoji} ${esc(c.title)}${c.id === "fav" ? ` <small>${state.favs.length}</small>` : ""}</button>`)
      .join("");
  }

  // своя картинка-обложка (загружается в админке), иначе значок на цветном фоне
  const coverStyle = s => s.cover ? ` style="background-image:url('${esc(s.cover)}')"` : "";

  function cardHtml(s, extra = "") {
    const cur = current();
    return `
      <div class="story ${cur && cur.id === s.id ? "is-current" : ""} ${cur && cur.id === s.id && !audio.paused ? "is-playing" : ""}"
           data-id="${s.id}" role="button" tabindex="0" aria-label="Слушать: ${esc(s.title)}">
        <div class="story__img ${s.bg}${s.cover ? " has-cover" : ""}"${coverStyle(s)}>${s.cover ? "" : s.emoji}
          <button class="fav ${isFav(s.id) ? "is-on" : ""}" data-fav="${s.id}" aria-label="${isFav(s.id) ? "Убрать из любимых" : "В любимые"}" aria-pressed="${isFav(s.id)}">${heartSvg}</button>
          <span class="story__play">
            <svg class="ico-play" width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M7 4.5v15l13-7.5z"/></svg>
            <span class="eq"><i></i><i></i><i></i></span>
          </span>
        </div>
        <div class="story__body">
          <div class="story__title">${esc(s.title)}</div>
          <div class="story__meta">${durLabel(s)}${extra}${state.offline.has(s.id) ? ' · <span class="offline-mark" title="Скачано — играет без интернета">⬇ скачано</span>' : ""}</div>
        </div>
      </div>`;
  }

  function renderStories() {
    const list = filtered();
    const col = collections().find(c => c.id === state.tag);
    $("listTitle").textContent = state.query ? `Поиск: «${state.query}»` : (col ? col.title : "Все сказки");
    const total = list.reduce((a, s) => a + (AUDIO_DATA[s.id].seconds || 0), 0);
    const mins = Math.round(total / 60);
    $("listInfo").textContent = list.length ? `${list.length} ${talesWord(list.length)} · ${mins} ${minutesWord(mins)}` : "";

    const cur = current();
    $("stories").innerHTML = list.length ? list.map(s => cardHtml(s)).join("")
      : `<div class="empty">${state.query
          ? `Сказки «${esc(state.query)}» пока нет. Попробуйте другое название 🙂`
          : "Здесь пока пусто. Нажмите ♡ на сказке, чтобы добавить её в любимые."}</div>`;
    $("playAll").disabled = !list.length;
    renderMy();
  }

  /* ---------- «Мои сказки» ---------- */
  const GRIDS = {
    favGrid: () => state.favs.map(id => byId[id]).filter(Boolean),
    recentGrid: () => state.history.map(id => byId[id]).filter(Boolean),
    dlGrid: () => stories.filter(s => state.offline.has(s.id)),
  };
  const EMPTY = {
    favGrid: "Нажмите ♡ на любой сказке — она появится здесь.",
    recentGrid: "Здесь появятся сказки, которые вы слушали.",
    dlGrid: "В плеере нажмите «Скачать» — сказка будет играть без интернета и появится здесь.",
  };
  function renderMy() {
    for (const [gid, get] of Object.entries(GRIDS)) {
      const el = $(gid); if (!el) continue;
      const list = get();
      el.innerHTML = list.length
        ? list.map(s => {
            const at = gid === "recentGrid" && state.progress[s.id] > 5 ? ` · остановились на ${fmt(state.progress[s.id])}` : "";
            return cardHtml(s, at);
          }).join("")
        : `<div class="empty">${EMPTY[gid]}</div>`;
      const btn = document.querySelector(`[data-playgrid="${gid}"]`);
      if (btn) btn.hidden = !list.length;
    }
  }

  $("chips").addEventListener("click", e => {
    const b = e.target.closest(".chip"); if (!b) return;
    state.tag = b.dataset.tag;
    renderChips(); renderStories();
  });

  /* ---------- поиск ---------- */
  const $search = $("search");
  $search.addEventListener("input", () => { state.query = $search.value.trim(); renderStories(); });
  $search.addEventListener("keydown", e => { if (e.key === "Escape") { $search.value = ""; state.query = ""; renderStories(); } });

  /* ---------- избранное ---------- */
  function toggleFav(id) {
    if (!isFav(id)) goal("favorite_add", { tale: id });
    state.favs = isFav(id) ? state.favs.filter(x => x !== id) : [...state.favs, id];
    store.set("favs", state.favs);
    scheduleSync();
    renderChips(); renderStories(); renderNow();
  }

  function playCard(card) {
    const cur = current();
    const id = card.dataset.id;
    if (cur && cur.id === id) { audio.paused ? audio.play() : audio.pause(); return; }
    const ids = [...card.parentElement.querySelectorAll(".story")].map(c => c.dataset.id);
    const from = card.parentElement.id === "recentGrid" ? (state.progress[id] || 0) : 0;   // недавние — с места остановки
    startQueue(ids, ids.indexOf(id), from > 5 ? from : 0);
  }

  ["stories", "catStories", ...Object.keys(GRIDS)].forEach(gid => {
    const el = $(gid); if (!el) return;
    el.addEventListener("click", e => {
      const fav = e.target.closest("[data-fav]");
      if (fav) { e.stopPropagation(); toggleFav(fav.dataset.fav); return; }
      const card = e.target.closest(".story"); if (card) playCard(card);
    });
    el.addEventListener("keydown", e => {
      if ((e.key === "Enter" || e.key === " ") && e.target.classList.contains("story")) { e.preventDefault(); playCard(e.target); }
    });
  });
  document.querySelectorAll("[data-playgrid]").forEach(b => b.addEventListener("click", () => {
    const ids = GRIDS[b.dataset.playgrid]().map(s => s.id); if (!ids.length) return;
    startQueue(ids, 0); openNow();
  }));

  $("playAll").addEventListener("click", () => {
    const ids = filtered().map(s => s.id); if (!ids.length) return;
    startQueue(ids, 0);
    openNow();
  });

  /* ---------- воспроизведение ---------- */
  // Статистика для админки: сколько раз включали сказку (без данных о слушателе)
  audio.addEventListener("play", () => {
    const id = state.uncounted; if (!id) return;
    state.uncounted = null;
    goal("tale_play", { tale: id });
    fetch("api/index.php?a=play", { method: "POST", keepalive: true, credentials: "same-origin",
      headers: { "Content-Type": "application/json", "X-Skazki": "1" }, body: JSON.stringify({ id }) }).catch(() => {});
  });

  function startQueue(ids, index, time = 0, autoplay = true) {
    state.queue = ids;
    load(index, time, autoplay);
  }

  function load(index, time = 0, autoplay = true) {
    if (index < 0 || index >= state.queue.length) return;
    state.index = index;
    const s = current();
    audio.src = AUDIO_DATA[s.id].file;
    state.uncounted = s.id;   // посчитаем включение, когда запись действительно заиграет
    state.goalListen = false;
    if (!state.fading) audio.volume = 1;
    if (time) audio.addEventListener("loadedmetadata", () => { audio.currentTime = time; }, { once: true });
    if (autoplay) audio.play().catch(() => {});
    renderNow(); renderStories(); updateMediaSession();
    $("player").classList.add("is-visible");
    $("resume").hidden = true;
    store.set("last", { id: s.id, time, queue: state.queue });
    state.history = [s.id, ...state.history.filter(x => x !== s.id)].slice(0, 20);
    store.set("history", state.history);
    renderMy();
    scheduleSync();
  }

  const next = () => { if (state.index < state.queue.length - 1) load(state.index + 1); };
  const prev = () => { if (audio.currentTime > 5 || state.index === 0) audio.currentTime = 0; else load(state.index - 1); };

  // Цель «слушает сказку»: прослушано 40 секунд (короткие сказки длятся от минуты)
  audio.addEventListener("timeupdate", () => {
    if (!state.goalListen && audio.currentTime >= 40 && current()) { state.goalListen = true; goal("tale_listen", { tale: current().id }); }
  });
  audio.addEventListener("ended", () => {
    if (current()) goal("tale_complete", { tale: current().id });
    if (current()) { delete state.progress[current().id]; store.set("progress", state.progress); renderMy(); }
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
    if (!miniDrag) { $("miniProgress").style.width = (p * 100) + "%"; $("miniSeek").setAttribute("aria-valuenow", Math.round(p * 100)); }
    if (!seeking) $("seek").value = Math.round(p * 1000);
    $("tCur").textContent = fmt(audio.currentTime);
    $("tDur").textContent = fmt(d);
    if (Date.now() - lastSave > 5000 && current()) {
      lastSave = Date.now();
      store.set("last", { id: current().id, time: audio.currentTime, queue: state.queue });
      state.progress[current().id] = Math.floor(audio.currentTime);
      store.set("progress", state.progress);
      scheduleSync(10000);
    }
  });

  let seeking = false;
  // Перемотка тонкой полоской над нижним плеером: нажать или потянуть пальцем/мышкой
  let miniDrag = false;
  const mini = $("miniSeek");
  const dur = () => audio.duration || AUDIO_DATA[current()?.id]?.seconds || 0;
  function miniAt(e) {
    const r = mini.getBoundingClientRect();
    const p = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    $("miniProgress").style.width = (p * 100) + "%";
    $("miniTip").style.left = (p * 100) + "%";
    $("miniTip").textContent = `${fmt(p * dur())} / ${fmt(dur())}`;
    return p;
  }
  mini.addEventListener("pointerdown", e => {
    if (!current() || !dur()) return;
    miniDrag = true; mini.classList.add("is-drag");
    mini.setPointerCapture(e.pointerId);
    miniAt(e); e.preventDefault();
  });
  mini.addEventListener("pointermove", e => { if (miniDrag) miniAt(e); });
  const miniEnd = e => {
    if (!miniDrag) return;
    const p = miniAt(e);
    miniDrag = false; mini.classList.remove("is-drag");
    if (dur()) audio.currentTime = p * dur();
  };
  mini.addEventListener("pointerup", miniEnd);
  mini.addEventListener("pointercancel", () => { miniDrag = false; mini.classList.remove("is-drag"); });
  mini.addEventListener("keydown", e => {
    if (!current()) return;
    if (e.key === "ArrowLeft") { audio.currentTime = Math.max(0, audio.currentTime - 15); e.preventDefault(); e.stopPropagation(); }
    if (e.key === "ArrowRight") { audio.currentTime = Math.min(dur(), audio.currentTime + 15); e.preventDefault(); e.stopPropagation(); }
  });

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
    if (act === "fav" && current()) toggleFav(current().id);
    if (act === "download" && current()) downloadTale(current().id);
    if (act === "share" && current()) shareTale(current());
  });

  /* ---------- экран «Сейчас играет» ---------- */
  function renderNow() {
    const s = current(); if (!s) return;
    for (const id of ["miniCover", "nowCover"]) {
      $(id).className = (id === "miniCover" ? `player__cover ${s.bg}` : `now__cover ${s.bg}`) + (s.cover ? " has-cover" : "");
      $(id).style.backgroundImage = s.cover ? `url('${s.cover}')` : "";
      $(id).textContent = s.cover ? "" : s.emoji;
    }
    $("miniTitle").textContent = s.title;
    $("nowTitle").textContent = s.title;
    $("nowSub").textContent = s.author;
    const left = state.queue.length - state.index - 1;
    $("miniSub").textContent = left > 0 && $("autoNext").checked ? `дальше: ${byId[state.queue[state.index + 1]].title}` : s.author;
    $("nowText").innerHTML = s.text.map(p => `<p>${esc(p)}</p>`).join("");
    $("ttsNote").hidden = AUDIO_DATA[s.id].narrator !== "tts";
    $("favBtn").classList.toggle("is-on", isFav(s.id));
    $("favBtn").setAttribute("aria-pressed", isFav(s.id));
    $("favLabel").textContent = isFav(s.id) ? "В любимых" : "В любимые";
    const off = state.offline.has(s.id);
    $("dlBtn").classList.toggle("is-on", off);
    $("dlLabel").textContent = off ? "Скачано" : "Скачать";
    $("dlBtn").hidden = !("caches" in window);
    $("pageLink").href = `skazka/${s.id}.html`;
    document.title = `${s.title} — Сказочный домик`;
  }

  function openNow() { $("now").classList.add("is-open"); document.body.style.overflow = "hidden"; }
  function closeNow() {
    $("now").classList.remove("is-open"); document.body.style.overflow = "";
    if (byId[decodeURIComponent(location.hash.slice(1))]) history.replaceState(null, "", location.pathname + location.search);
  }
  $("openNow").addEventListener("click", openNow);
  $("closeNow").addEventListener("click", closeNow);
  document.addEventListener("keydown", e => {
    if (e.key === "Escape" && e.target !== $search) { if ($("blackout").classList.contains("is-on")) blackout(false); else closeNow(); }
    if (e.code === "Space" && current() && !/INPUT|BUTTON/.test(e.target.tagName) && !e.target.classList.contains("story")) { e.preventDefault(); audio.paused ? audio.play() : audio.pause(); }
  });

  $("showText").addEventListener("change", () => { $("nowText").hidden = !$("showText").checked; store.set("showText", $("showText").checked); });
  $("showText").checked = store.get("showText", false);
  $("nowText").hidden = !$("showText").checked;

  $("autoNext").checked = store.get("autoNext", true);
  $("autoNext").addEventListener("change", () => { store.set("autoNext", $("autoNext").checked); renderNow(); });

  /* ---------- поделиться ---------- */
  function toast(msg) {
    const t = $("toast"); t.textContent = msg; t.classList.add("is-on");
    clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove("is-on"), 2500);
  }
  async function shareTale(s) {
    const url = pageUrl(s.id);
    try {
      if (navigator.share) { await navigator.share({ title: s.title, text: `Аудиосказка «${s.title}» — Сказочный домик`, url }); return; }
      await navigator.clipboard.writeText(url); toast("Ссылка скопирована");
    } catch (e) { if (e && e.name !== "AbortError") toast(url); }
  }

  /* ---------- без интернета: скачать сказки ---------- */
  async function refreshOffline() {
    if (!("caches" in window)) return;
    try {
      const c = await caches.open(AUDIO_CACHE);
      const keys = (await c.keys()).map(r => r.url.split("?")[0]);
      state.offline = new Set(stories.filter(s => keys.includes(audioUrl(s.id).split("?")[0])).map(s => s.id));
    } catch {}
    renderStories(); renderNow(); renderDownloadAll();
  }
  async function downloadTale(id) {
    if (state.offline.has(id)) { toast("Эта сказка уже скачана — играет без интернета"); return; }
    try {
      $("dlLabel").textContent = "Скачиваю…";
      const c = await caches.open(AUDIO_CACHE);
      await c.add(audioUrl(id));
      await refreshOffline(); toast("Готово! Сказка будет играть без интернета");
      goal("tale_download", { tale: id });
    } catch { $("dlLabel").textContent = "Скачать"; toast("Не получилось скачать. Проверьте интернет"); }
  }
  function renderDownloadAll() {
    const btn = $("dlAll"); if (!btn) return;
    if (!("caches" in window)) { btn.hidden = true; return; }
    const left = stories.filter(s => !state.offline.has(s.id)).length;
    btn.hidden = false;
    btn.disabled = !left;
    btn.textContent = left ? `⬇ Скачать все сказки (${left})` : "✓ Все сказки скачаны";
  }
  $("dlAll") && $("dlAll").addEventListener("click", async () => {
    const btn = $("dlAll"); btn.disabled = true;
    const c = await caches.open(AUDIO_CACHE);
    let done = 0; const list = stories.filter(s => !state.offline.has(s.id));
    for (const s of list) {
      btn.textContent = `Скачиваю… ${done}/${list.length}`;
      try { await c.add(audioUrl(s.id)); } catch {}
      done++;
    }
    await refreshOffline(); toast("Сказки скачаны — можно слушать без интернета");
    goal("tale_download_all", { count: list.length });
  });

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
    if (v !== "off") goal("sleep_timer", { timer: v });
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
    if (!current()) startQueue(filtered(true).map(s => s.id), 0, 0, false);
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
    navigator.mediaSession.metadata = new MediaMetadata({
      title: s.title, artist: "Сказочный домик", album: s.author,
      artwork: [{ src: new URL("icons/icon-512.png", location.href).href, sizes: "512x512", type: "image/png" }],
    });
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

  /* ---------- ссылка на сказку: index.html#id ---------- */
  function openFromHash() {
    const id = decodeURIComponent(location.hash.slice(1));
    if (!byId[id]) return;
    const ids = stories.map(s => s.id);
    if (!current() || current().id !== id) startQueue(ids, ids.indexOf(id), 0, false);
    openNow();
  }
  /* ---------- категории ---------- */
  const CATS = [
    { id: "skazki", emoji: "📚", title: "Сказки", lead: "Аудиосказки на ночь" },
    { id: "lullabies", emoji: "🌙", title: "Колыбельные", lead: "Тихие народные колыбельные, чтобы малыш спокойно уснул.",
      soon: "Готовим «Баю-баюшки-баю», «Котя, котенька, коток» и другие народные колыбельные с нежной озвучкой." },
    { id: "sleep", emoji: "🌧", title: "Звуки для сна", lead: "Дождь, море, костёр и «белый шум» с таймером сна.",
      soon: "Спокойные звуки природы на 30–60 минут: включите — и выключится само, когда ребёнок уснёт." },
    { id: "coloring", emoji: "🎨", title: "Раскраски", lead: "Раскраски для печати на листе А4.",
      soon: "Герои сказок и животные — скачайте, распечатайте и раскрашивайте вместе с ребёнком." },
    { id: "riddles", emoji: "❓", title: "Загадки", lead: "Народные загадки для детей — с ответами.",
      soon: "Загадки про животных, природу и вещи вокруг. Ответ открывается по нажатию, многие можно послушать." },
    { id: "fables", emoji: "🦊", title: "Басни", lead: "Басни Крылова и Эзопа — текст и аудио.",
      soon: "«Стрекоза и Муравей», «Ворона и Лисица» и другие басни с озвучкой и понятной моралью." },
    { id: "alphabet", emoji: "🔤", title: "Алфавит", lead: "Говорящий алфавит: нажмите на букву — и она расскажет о себе.",
      soon: "33 буквы: нажали на «А» — голос скажет «А — арбуз, автобус» и прочитает короткий стишок." },
    { id: "numbers", emoji: "🔢", title: "Цифры", lead: "Учим цифры и счёт: нажмите на цифру — и услышите стишок.",
      soon: "Цифры от 1 до 10: «Три — три котёнка» — с картинкой, озвучкой и весёлым стишком." },
    { id: "animals", emoji: "🐮", title: "Голоса животных", lead: "Кто как говорит? Нажмите на животное — и услышите.",
      soon: "Корова, кошка, петушок, лошадка и другие — с картинкой и рассказом, кто как говорит." },
    { id: "rhymes", emoji: "👐", title: "Потешки и стихи", lead: "«Ладушки», «Сорока-белобока» и стихи для малышей.",
      soon: "Народные потешки для самых маленьких и стихи Пушкина, Плещеева, Тютчева — текст и аудио." },
  ];
  const catById = Object.fromEntries(CATS.map(c => [c.id, c]));
  const CAT_KIND_ = { fables: "fable", lullabies: "lullaby", rhymes: "rhyme" };
  const catFilled = id => id === "skazki" || id === "sleep" || (CAT_KIND_[id] ? STORIES.some(s => s.kind === CAT_KIND_[id]) : (EXTRA[id] || []).length > 0);
  $("catGrid").innerHTML = CATS.map(c => `
    <a class="cat-tile" href="#/${c.id === "skazki" ? "" : "c/" + c.id}">
      <span class="cat-tile__ico" aria-hidden="true">${c.emoji}</span>
      <span class="cat-tile__title">${esc(c.title)}</span>
      <span class="cat-tile__lead">${esc(c.lead)}</span>
      ${catFilled(c.id) ? "" : '<span class="cat-tile__soon">скоро</span>'}
    </a>`).join("");
  /* ---------- наполнение разделов ---------- */
  const CAT_KIND = { fables: "fable", lullabies: "lullaby", rhymes: "rhyme" };
  const fx = new Audio();   // короткие звуки разделов (загадки, буквы) — отдельно от плеера сказок
  function playFx(src) {
    if (!audio.paused) audio.pause();
    fx.src = src; fx.currentTime = 0; fx.play().catch(() => {});
  }
  function say(text) {   // если записи нет — читает встроенный голос браузера
    try {
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text); u.lang = "ru-RU"; u.rate = 0.9;
      speechSynthesis.speak(u);
    } catch {}
  }
  const RTHEME = { all: "Все", animals: "Животные", nature: "Природа", garden: "Огород и лес", home: "Дом и вещи", other: "Разное" };
  let riddleTheme = "all", cardList = [], cardIdx = 0, cardSec = "";
  function renderCatBody(id) {
    const body = $("catBody"), grid = $("catStories"), read = $("catRead");
    body.innerHTML = ""; grid.innerHTML = ""; read.innerHTML = "";
    if (window.SleepSounds) window.SleepSounds.stopIfLeaving?.(id);
    let has = false;
    const kind = CAT_KIND[id];
    if (kind) {
      const all = STORIES.filter(s => kindOf(s) === kind && !s.hidden);
      const withAudio = all.filter(s => AUDIO_DATA[s.id]), textOnly = all.filter(s => !AUDIO_DATA[s.id]);
      if (withAudio.length) {
        body.innerHTML = `<div class="list-head"><h2>Слушать</h2><button class="btn btn--main btn--sm" id="catPlayAll">▶ Слушать подряд</button></div>`;
        grid.innerHTML = withAudio.map(s => cardHtml(s)).join("");
        $("catPlayAll").onclick = () => { startQueue(withAudio.map(s => s.id), 0); openNow(); };
      }
      if (textOnly.length) read.innerHTML = `<div class="list-head"><h2>${withAudio.length ? "Почитать" : "Читаем вместе"}</h2>
        <span class="muted">${withAudio.length ? "скоро с озвучкой" : "озвучка скоро появится"}</span></div>
        <div class="read-grid">${textOnly.map(s => `<details class="read-card"><summary><span class="read-card__ico">${esc(s.emoji || "📖")}</span>${esc(s.title)}</summary>
          <div class="read-card__text">${s.text.map(p => `<p>${esc(p)}</p>`).join("")}<p class="muted">${esc(s.author)}</p></div></details>`).join("")}</div>`;
      has = all.length > 0;
    } else if (id === "sleep" && window.SleepSounds) {
      window.SleepSounds.render(body, () => { if (!audio.paused) audio.pause(); });
      has = true;
    } else if (id === "riddles") {
      const list = EXTRA.riddles || [];
      has = list.length > 0;
      if (has) {
        const themes = ["all", ...Object.keys(RTHEME).filter(t => t !== "all" && list.some(r => (r.theme || "other") === t))];
        const shown = list.filter(r => riddleTheme === "all" || (r.theme || "other") === riddleTheme);
        body.innerHTML = `<div class="chips">${themes.map(t => `<button class="chip ${t === riddleTheme ? "is-active" : ""}" data-rt="${t}">${RTHEME[t]}</button>`).join("")}</div>
          <div class="riddle-grid">${shown.map(r => `<div class="riddle" data-id="${esc(r.id)}">
            <p class="riddle__q">${esc(r.q).replace(/\n/g, "<br>")}</p>
            <div class="riddle__a" hidden><span class="riddle__emoji">${esc(r.emoji || "")}</span>${esc(r.a)}</div>
            <div class="riddle__btns"><button class="btn btn--main btn--sm" data-show>Отгадка</button>
              <button class="btn btn--ghost btn--sm" data-say aria-label="Послушать загадку">🔊</button></div></div>`).join("")}</div>`;
        body.onclick = e => {
          const t = e.target.closest("[data-rt]"); if (t) { riddleTheme = t.dataset.rt; renderCatBody("riddles"); return; }
          const card = e.target.closest(".riddle"); if (!card) return;
          const r = list.find(x => x.id === card.dataset.id);
          if (e.target.closest("[data-show]")) {
            const a = card.querySelector(".riddle__a"); a.hidden = !a.hidden;
            if (!a.hidden) goal("riddle_answer");
            e.target.closest("[data-show]").textContent = a.hidden ? "Отгадка" : "Спрятать";
          }
          if (e.target.closest("[data-say]")) r.audio ? playFx(r.audio) : say(r.q);
        };
      }
    } else if (["alphabet", "numbers", "animals"].includes(id)) {
      const list = EXTRA[id] || [];
      has = list.length > 0;
      if (has) {
        body.innerHTML = `<div class="abc-grid abc-grid--${id}">${list.map((c, i) => `<button class="abc" data-i="${i}" type="button">
          ${c.image ? `<img src="${esc(c.image)}" alt="" class="abc__img">` : `<span class="abc__emoji">${esc(c.emoji || "")}</span>`}
          <span class="abc__label">${esc(c.label)}</span>${id === "animals" ? `<span class="abc__sub">${esc(c.title || "")}</span>` : ""}</button>`).join("")}</div>`;
        body.onclick = e => { const b = e.target.closest(".abc"); if (b) openCard(id, list, Number(b.dataset.i)); };
      }
    } else if (id === "coloring") {
      const list = EXTRA.coloring || [];
      has = list.length > 0;
      if (has) body.innerHTML = `<p class="muted">Нажмите «Распечатать» — откроется лист А4. Или скачайте и распечатайте потом.</p>
        <div class="color-grid">${list.map(c => {
          const file = c.file || c.image;
          return `<div class="color-card">${c.image ? `<img src="${esc(c.image)}" alt="Раскраска: ${esc(c.title)}" loading="lazy">` : `<div class="color-card__ph">${esc(c.emoji || "🎨")}</div>`}
            <div class="color-card__title">${esc(c.title)}</div>
            ${file ? `<div class="color-card__btns"><a class="btn btn--main btn--sm" href="${esc(file)}" target="_blank" rel="noopener">🖨 Распечатать</a>
              <a class="btn btn--ghost btn--sm" href="${esc(file)}" download>⬇ Скачать</a></div>` : ""}</div>`;
        }).join("")}</div>`;
      body.onclick = e => { const a = e.target.closest(".color-card__btns a"); if (a) goal("coloring", { action: a.hasAttribute("download") ? "download" : "print" }); };
    }
    $("catSoonCard").hidden = has;
  }
  function openCard(sec, list, i) {
    cardSec = sec; cardList = list; cardIdx = i; paintCard(true);
    goal("card_open", { section: sec });
    $("cardModal").hidden = false; document.body.style.overflow = "hidden";
  }
  function paintCard(autoplay) {
    const c = cardList[cardIdx];
    $("cmPic").innerHTML = c.image ? `<img src="${esc(c.image)}" alt="">` : esc(c.emoji || "");
    $("cmLabel").textContent = c.label;
    $("cmLabel").className = `card-modal__label card-modal__label--${cardSec}`;
    $("cmTitle").textContent = c.title || "";
    $("cmText").textContent = c.text || "";
    $("cmPrev").disabled = cardIdx === 0; $("cmNext").disabled = cardIdx === cardList.length - 1;
    if (autoplay) playCard_();
  }
  function playCard_() {
    const c = cardList[cardIdx];
    if (c.audio) playFx(c.audio);
    else say(cardSec === "animals" ? (c.text || `${c.label}. ${c.title}`) : [c.label, c.title, c.text].filter(Boolean).join(". "));
  }
  function closeCard() { $("cardModal").hidden = true; document.body.style.overflow = ""; fx.pause(); try { speechSynthesis.cancel(); } catch {} }
  $("cmPlay").onclick = playCard_;
  $("cmPrev").onclick = () => { if (cardIdx > 0) { cardIdx--; paintCard(true); } };
  $("cmNext").onclick = () => { if (cardIdx < cardList.length - 1) { cardIdx++; paintCard(true); } };
  $("cmClose").onclick = closeCard;
  $("cardModal").addEventListener("click", e => { if (e.target.id === "cardModal") closeCard(); });
  document.addEventListener("keydown", e => {
    if ($("cardModal").hidden) return;
    if (e.key === "Escape") closeCard();
    if (e.key === "ArrowRight") $("cmNext").click();
    if (e.key === "ArrowLeft") $("cmPrev").click();
  });

  function showCat(id) {
    const c = catById[id];
    renderCatBody(id);
    $("catTitle").textContent = `${c.emoji} ${c.title}`;
    $("catLead").textContent = c.lead;
    $("catIcon").textContent = c.emoji;
    $("catSoon").textContent = c.soon;
    document.title = `${c.title} — Сказочный домик`;
  }

  /* ---------- разделы: #/ главная, #/my, #/sub, #/login, #/cats, #/c/<категория> ---------- */
  const VIEWS = { "": "home", "#/": "home", "#/my": "my", "#/sub": "sub", "#/login": "login", "#/cats": "cats" };
  function route() {
    const h = location.hash;
    const cm = h.match(/^#\/c\/([a-z-]+)$/);
    if (cm || h in VIEWS || !byId[decodeURIComponent(h.slice(1))]) {
      state.cat = null;
      if (cm && catById[cm[1]] && cm[1] !== "skazki") { state.view = "cat"; state.cat = cm[1]; showCat(cm[1]); }
      else state.view = VIEWS[h] || "home";
      if (state.view === "home") state.cat = "skazki";
      if (state.view !== "cat") document.title = current() ? `${current().title} — Сказочный домик` : "Сказочный домик — аудиосказки для детей на ночь";
      document.querySelectorAll(".view").forEach(v => { v.hidden = v.id !== `view-${state.view}`; });
      document.querySelectorAll(".cat-link").forEach(a => a.classList.toggle("is-active", a.dataset.cat === state.cat));
      document.querySelectorAll(".side-link").forEach(a => a.classList.toggle("is-active",
        a.dataset.view === state.view || (a.dataset.view === "cats" && state.view === "cat")));
      if (state.view === "my") renderMy();
      window.SkazkiAds?.refresh(state.view === "cat" ? state.cat : state.view, state.view === "cat" && !$("catSoonCard").hidden);
      window.scrollTo(0, 0);
    } else {
      openFromHash();
    }
  }
  window.addEventListener("hashchange", route);

  /* ---------- установка на телефон (приложение) ---------- */
  let installEvent = null;
  const standalone = window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  window.addEventListener("beforeinstallprompt", e => { e.preventDefault(); installEvent = e; $("installBtn").hidden = false; });
  window.addEventListener("appinstalled", () => { goal("app_install"); $("installBtn").hidden = true; toast("Готово! «Сказочный домик» на экране телефона"); });
  if (!standalone && isIOS) $("installBtn").hidden = false;   // на iPhone — показываем подсказку
  $("installBtn").addEventListener("click", async () => {
    goal("app_install_click");
    if (installEvent) { installEvent.prompt(); await installEvent.userChoice; installEvent = null; $("installBtn").hidden = true; return; }
    $("iosHint").hidden = false;
  });
  $("iosHintClose").addEventListener("click", () => { $("iosHint").hidden = true; });

  if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost")) {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }


  /* ---------- личный кабинет ---------- */
  const API = "api/index.php?a=";
  const auth = { user: null, available: null };
  async function api(action, data) {
    const opt = data === undefined
      ? { credentials: "same-origin", cache: "no-store" }
      : { method: "POST", credentials: "same-origin", cache: "no-store",
          headers: { "Content-Type": "application/json", "X-Skazki": "1" }, body: JSON.stringify(data) };
    const res = await fetch(API + action, opt);
    let j = null;
    try { j = await res.json(); } catch { /* не JSON — кабинета нет */ }
    if (!j) { const e = new Error("unavailable"); e.unavailable = true; throw e; }
    if (!res.ok) throw new Error(j.error || "Ошибка соединения");
    return j;
  }

  let syncTimer = null;
  function scheduleSync(delay = 1500) {
    if (!auth.user) return;
    clearTimeout(syncTimer);
    syncTimer = setTimeout(pushLibrary, delay);
  }
  async function pushLibrary() {
    if (!auth.user) return;
    try {
      await api("library", { favs: state.favs, history: state.history, progress: state.progress });
      $("syncStatus").textContent = "Мои сказки сохранены в аккаунте ✓";
    } catch { $("syncStatus").textContent = "Не удалось сохранить в аккаунт — попробуем позже."; }
  }
  // объединяем то, что на устройстве, с тем, что в аккаунте
  async function pullAndMerge() {
    const r = await api("library");
    const srv = r.library || { favs: [], history: [], progress: {} };
    const ok = id => byId[id];
    state.favs = [...(srv.favs || []), ...state.favs].filter((id, i, a) => ok(id) && a.indexOf(id) === i);
    state.history = [...state.history, ...(srv.history || [])].filter((id, i, a) => ok(id) && a.indexOf(id) === i).slice(0, 20);
    const pr = { ...(srv.progress || {}) };
    for (const [id, sec] of Object.entries(state.progress)) pr[id] = Math.max(pr[id] || 0, sec);
    state.progress = pr;
    store.set("favs", state.favs); store.set("history", state.history); store.set("progress", state.progress);
    renderChips(); renderStories();
    await pushLibrary();
  }

  function renderAuth() {
    const logged = !!auth.user;
    $("authOffline").hidden = auth.available !== false;
    $("authForms").hidden = auth.available === false || logged;
    $("accountBox").hidden = !logged;
    $("accLabel").textContent = logged ? "Кабинет" : "Войти";
    try { logged ? localStorage.setItem("skazki_noads", "1") : localStorage.removeItem("skazki_noads"); } catch {}   // вошедшим — без рекламы (js/ads.js)
    window.SkazkiAds?.refresh(state.view === "cat" ? state.cat : state.view, state.view === "cat" && !$("catSoonCard").hidden);
    if (logged) {
      $("accEmail").textContent = auth.user.email;
      $("accSub").textContent = auth.user.subscription
        ? `активна до ${new Date(auth.user.sub_until * 1000).toLocaleDateString("ru-RU")}` : "нет";
    }
  }
  function authMsg(id, text, ok) { const el = $(id); el.textContent = text; el.classList.toggle("is-ok", !!ok); }

  document.querySelectorAll("[data-authtab]").forEach(b => b.addEventListener("click", () => {
    document.querySelectorAll("[data-authtab]").forEach(x => x.classList.toggle("is-active", x === b));
    $("loginForm").hidden = b.dataset.authtab !== "login";
    $("regForm").hidden = b.dataset.authtab !== "register";
    authMsg("authMsg", "");
  }));

  async function submitAuth(form, action) {
    const f = new FormData(form);
    const btn = form.querySelector("button[type=submit]");
    const data = { email: f.get("email"), password: f.get("password") };
    if (action === "register") data.consent = f.get("consent") === "on";
    btn.disabled = true; authMsg("authMsg", "Подождите…");
    try {
      const r = await api(action, data);
      auth.user = r.user; form.reset(); authMsg("authMsg", "");
      renderAuth();
      await pullAndMerge();
      toast(action === "register" ? "Готово! Аккаунт создан" : "Вы вошли в кабинет");
      goal(action === "register" ? "register" : "login");
    } catch (e) {
      authMsg("authMsg", e.unavailable ? "Кабинет сейчас недоступен. Попробуйте позже." : e.message);
    } finally { btn.disabled = false; }
  }
  $("loginForm").addEventListener("submit", e => { e.preventDefault(); submitAuth(e.target, "login"); });
  $("regForm").addEventListener("submit", e => { e.preventDefault(); submitAuth(e.target, "register"); });

  $("logoutBtn").addEventListener("click", async () => {
    clearTimeout(syncTimer);
    try { await pushLibrary(); await api("logout", {}); } catch {}
    auth.user = null; renderAuth(); toast("Вы вышли из кабинета");
  });
  $("deleteForm").addEventListener("submit", async e => {
    e.preventDefault();
    const pass = new FormData(e.target).get("password");
    if (!confirm("Удалить аккаунт навсегда? Это нельзя отменить.")) return;
    try {
      await api("delete_account", { password: pass });
      auth.user = null; e.target.reset(); renderAuth(); location.hash = "#/";
      toast("Аккаунт удалён");
    } catch (err) { authMsg("deleteMsg", err.message); }
  });

  async function initAuth() {
    try {
      const r = await api("me");
      auth.available = true; auth.user = r.user;
      renderAuth();
      if (auth.user) await pullAndMerge();
    } catch (e) {
      auth.available = e.unavailable ? false : true;
      renderAuth();
    }
  }

  /* ---------- старт ---------- */
  $("year").textContent = new Date().getFullYear();
  renderChips(); renderStories(); renderTimerOpts(); updateResume(); refreshOffline();
  route();
  initAuth();
})();
