/* ===== Админка «Сказочного домика» ===== */
(function () {
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const BGS = ["bg-1", "bg-2", "bg-3", "bg-4", "bg-5", "bg-6"];
  const EMOJI = ["🟡", "🥕", "🏠", "🐔", "🐻", "🦊", "🐰", "🦢", "🧤", "🐓", "🌾", "🥣", "🐟", "🦉", "🦔", "☁️", "🌙", "⭐", "🐺", "🐭", "🐸", "🌲", "🍯", "👑", "📖"];
  let S = null;          // всё, что пришло с сервера: content, plays, users …
  let ed = null;         // открытая сказка: { story, isNew, dirty }

  /* ---------- связь с сервером ---------- */
  async function call(path, opts = {}) {
    let res, data;
    try {
      res = await fetch(path, { credentials: "same-origin", ...opts, headers: { "X-Skazki": "1", ...(opts.headers || {}) } });
    } catch { throw new Error("Нет связи с сайтом. Проверьте интернет."); }
    try { data = await res.json(); } catch { data = null; }
    if (!res.ok) {
      const e = new Error((data && data.error) || `Ошибка ${res.status}`);
      e.status = res.status; throw e;
    }
    return data;
  }
  const post = (path, body) => call(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body || {}) });
  const admin = (a, body) => post(`../api/admin.php?a=${a}`, body);
  const upload = (a, fields, file) => {
    const fd = new FormData();
    for (const [k, v] of Object.entries(fields)) fd.append(k, v);
    fd.append("file", file);
    return call(`../api/admin.php?a=${a}`, { method: "POST", body: fd });
  };

  /* ---------- мелочи интерфейса ---------- */
  let toastT;
  function toast(msg, err) {
    const t = $("toast"); t.textContent = msg; t.classList.toggle("is-err", !!err); t.classList.add("is-on");
    clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove("is-on"), err ? 6000 : 2600);
  }
  function busy(text) { $("busyText").textContent = text || "Минутку…"; $("busy").hidden = !text; }
  async function run(text, fn) {
    busy(text);
    try { return await fn(); }
    catch (e) { toast(e.message, true); if (e.status === 401) location.reload(); return null; }
    finally { busy(null); }
  }
  function ask(title, text, yes = "Да") {
    return new Promise(resolve => {
      $("cfTitle").textContent = title; $("cfText").textContent = text; $("cfYes").textContent = yes;
      $("confirm").hidden = false;
      const done = v => { $("confirm").hidden = true; $("cfYes").onclick = $("cfNo").onclick = null; resolve(v); };
      $("cfYes").onclick = () => done(true); $("cfNo").onclick = () => done(false);
    });
  }
  const fmtDate = ts => ts ? new Date(ts * 1000).toLocaleDateString("ru-RU", { day: "numeric", month: "short", year: "numeric" }) : "—";
  const mins = sec => sec ? `${Math.max(1, Math.round(sec / 60))} мин` : "";
  function coverStyle(s) {
    return s.cover ? ` has-cover" style="background-image:url('../${esc(s.cover)}')` : "";
  }
  const coverInner = s => s.cover ? "" : esc(s.emoji || "📖");

  // «Колобок и лиса» → kolobok-i-lisa
  function slugify(t) {
    const map = { а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "e", ж: "zh", з: "z", и: "i", й: "y", к: "k", л: "l", м: "m", н: "n", о: "o", п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f", х: "h", ц: "c", ч: "ch", ш: "sh", щ: "sch", ъ: "", ы: "y", ь: "", э: "e", ю: "yu", я: "ya" };
    return t.toLowerCase().split("").map(c => map[c] ?? c).join("").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 70) || "skazka";
  }
  // «лисА» → «лиса́» (ударная гласная большой буквой)
  function toStressed(w) {
    const V = "АЕЁИОУЫЭЮЯ";
    let out = "";
    for (const ch of w.trim()) {
      if (V.includes(ch)) out += ch.toLowerCase() + (ch === "Ё" ? "" : "́");
      else out += ch.toLowerCase();
    }
    return out.replace(/́́/g, "́");
  }

  /* ---------- вход ---------- */
  function show(view) {
    for (const v of ["loginView", "denyView", "setupView"]) $(v).hidden = v !== view;
    const inside = view === "app";
    $("tabs").hidden = $("topRight").hidden = !inside;
    if (!inside) document.querySelectorAll(".tab").forEach(t => t.hidden = true);
  }

  async function start() {
    let me;
    try { me = await call("../api/index.php?a=me"); }
    catch (e) {
      show("setupView");
      $("setupMsg").textContent = "Сервер личного кабинета не отвечает. Админка работает только на хостинге (или локально через PHP). " + e.message;
      return;
    }
    if (!me.user) return show("loginView");
    if (!me.user.admin) { $("denyWho").textContent = me.user.email; return show("denyView"); }
    $("who").textContent = me.user.email;
    show("app");
    await loadState();
    openTab(location.hash.slice(1) || "tales");
  }

  $("loginForm").addEventListener("submit", async e => {
    e.preventDefault();
    const f = e.target;
    $("loginErr").hidden = true;
    try {
      await post("../api/index.php?a=login", { email: f.email.value, password: f.password.value });
      f.password.value = "";
      start();
    } catch (err) { $("loginErr").textContent = err.message; $("loginErr").hidden = false; }
  });
  async function logout() { try { await post("../api/index.php?a=logout"); } catch {} location.reload(); }
  $("logoutBtn").onclick = logout;
  $("denyLogout").onclick = logout;

  async function loadState() {
    S = await run("Загружаю…", () => call("../api/admin.php?a=state"));
    if (S) renderAll();
  }
  function setContent(c) { if (c) { S.content = c; if (c.voice) S.voice = { ...S.voice, ...c.voice }; renderAll(); } }

  /* ---------- вкладки ---------- */
  function openTab(name) {
    if (!$(`tab-${name}`)) name = "tales";
    document.querySelectorAll(".tab").forEach(t => t.hidden = t.id !== `tab-${name}`);
    document.querySelectorAll("#tabs button").forEach(b => b.classList.toggle("is-on", b.dataset.tab === name));
    history.replaceState(null, "", `#${name}`);
    if (name === "users") loadUsers();
  }
  $("tabs").addEventListener("click", e => { const b = e.target.closest("button[data-tab]"); if (b) openTab(b.dataset.tab); });

  function renderAll() { renderKinds(); renderTales(); renderSections(); renderCols(); renderVoices(); renderStress(); renderStats(); renderSite(); }

  /* ---------- виды записей (фильтр на вкладке «Сказки и аудио») ---------- */
  let kindFilter = "all";
  function renderKinds() {
    const kinds = { all: "Все", ...(S.kinds || {}) };
    const n = k => k === "all" ? S.content.stories.length : S.content.stories.filter(s => (s.kind || "tale") === k).length;
    $("kindPick").innerHTML = Object.entries(kinds).map(([k, v]) =>
      `<button type="button" class="chip-btn ${kindFilter === k ? "is-on" : ""}" data-k="${k}">${esc(v)} <small>${n(k)}</small></button>`).join("");
  }
  $("kindPick").addEventListener("click", e => {
    const b = e.target.closest("[data-k]"); if (!b) return;
    kindFilter = b.dataset.k; renderKinds(); renderTales();
  });

  /* ---------- разделы-карточки: загадки, алфавит, цифры, животные, раскраски ---------- */
  const SEC = {
    riddles: { title: "Загадки", hint: "Загадка и отгадка. На сайте отгадка открывается по кнопке. Озвучивается только сама загадка.",
      fields: [["q", "Загадка", "area"], ["a", "Отгадка"], ["emoji", "Значок", "emoji"],
        ["theme", "Тема", "select", { animals: "Животные", nature: "Природа", garden: "Огород и лес", home: "Дом и вещи", other: "Разное" }]],
      files: ["audio"], blank: { theme: "other", emoji: "❓" } },
    alphabet: { title: "Алфавит", hint: "Буква, слова на эту букву и короткий стишок. На сайте ребёнок нажимает на букву — она показывается крупно и озвучивается.",
      fields: [["label", "Буква", "short"], ["title", "Слова"], ["text", "Стишок", "area"], ["emoji", "Значок", "emoji"]], files: ["audio", "image"], blank: { emoji: "🔤" } },
    numbers: { title: "Цифры", hint: "Цифра, как она называется и короткая фраза или стишок. Нажали на цифру — она показывается крупно и озвучивается.",
      fields: [["label", "Цифра", "short"], ["title", "Слово"], ["text", "Фраза или стишок", "area"], ["emoji", "Значок", "emoji"]], files: ["audio", "image"], blank: { emoji: "🔢" } },
    animals: { title: "Голоса животных", hint: "Животное, как оно говорит, и короткий рассказ. Лучше всего — загрузить настоящий звук животного (MP3/WAV) или озвучить рассказ.",
      fields: [["label", "Животное"], ["title", "Как говорит"], ["text", "Рассказ", "area"], ["emoji", "Значок", "emoji"]], files: ["audio", "image"], blank: { emoji: "🐾" } },
    coloring: { title: "Раскраски", hint: "Название, картинка для показа на сайте и файл для печати на листе А4 (PDF или картинка). Если файла для печати нет — печатается сама картинка.",
      fields: [["title", "Название"], ["emoji", "Значок", "emoji"]], files: ["image", "file"], blank: { emoji: "🎨" } },
  };
  const FILE_LABEL = { audio: "Озвучка", image: "Картинка", file: "Файл для печати" };
  let sec = "riddles", secItems = [], secDirty = false;
  function renderSections() {
    $("secPick").innerHTML = Object.entries(SEC).map(([k, v]) =>
      `<button type="button" class="chip-btn ${sec === k ? "is-on" : ""}" data-s="${k}">${esc(v.title)} <small>${(S.content.extras?.[k] || []).length}</small></button>`).join("");
    if (!secDirty) secItems = JSON.parse(JSON.stringify(S.content.extras?.[sec] || []));
    paintSection();
  }
  function paintSection() {
    const d = SEC[sec];
    $("secTitle").textContent = d.title;
    $("secHint").textContent = d.hint + " После правок нажмите «Сохранить раздел». Файлы и озвучку можно добавлять к уже сохранённым карточкам.";
    const saved = id => (S.content.extras?.[sec] || []).find(x => x.id === id);
    $("secList").innerHTML = secItems.map((it, i) => {
      const sv = it.id && saved(it.id);
      const inputs = d.fields.map(([f, label, type, opts]) => {
        const v = esc(it[f] || "");
        if (type === "area") return `<label class="fld sec-f sec-f--wide"><span>${label}</span><textarea data-f="${f}" rows="2">${v}</textarea></label>`;
        if (type === "select") return `<label class="fld sec-f"><span>${label}</span><select data-f="${f}">${Object.entries(opts).map(([k, t]) => `<option value="${k}" ${it[f] === k ? "selected" : ""}>${t}</option>`).join("")}</select></label>`;
        return `<label class="fld sec-f ${type === "emoji" || type === "short" ? "sec-f--tiny" : ""}"><span>${label}</span><input data-f="${f}" value="${v}" ${type === "emoji" ? 'class="emoji-in"' : ""}></label>`;
      }).join("");
      const files = d.files.map(ff => {
        if (!sv) return "";
        const has = sv[ff];
        const media = ff === "audio" ? (has ? `<audio controls preload="none" src="../${esc(has)}"></audio>` : "")
          : (has ? (/\.pdf$/.test(has) ? `<a href="../${esc(has)}" target="_blank" rel="noopener">📄 открыть PDF</a>` : `<img src="../${esc(has)}" alt="" class="sec-img">`) : "");
        return `<div class="sec-file"><b>${FILE_LABEL[ff]}:</b> ${has ? "" : '<span class="muted">нет</span>'} ${media}
          <label class="btn btn--ghost btn--sm">⬆ Загрузить<input type="file" hidden data-up="${ff}" accept="${ff === "audio" ? "audio/*,.wav,.mp3" : ff === "file" ? "application/pdf,image/*" : "image/*"}" ${ff === "audio" ? "multiple" : ""}></label>
          ${ff === "audio" ? `<button class="btn btn--ghost btn--sm" type="button" data-voice ${voiceReady() ? "" : "disabled"}>🎙 Озвучить: ${esc(voiceName(S.voice))}</button>` : ""}
          ${has ? `<button class="btn btn--ghost btn--sm btn--danger" type="button" data-rm="${ff}">Убрать</button>` : ""}</div>`;
      }).join("");
      return `<div class="item sec-item" data-i="${i}">
        <div class="sec-emoji">${esc(it.emoji || "•")}</div>
        <div class="sec-body"><div class="sec-fields">${inputs}</div>
          ${sv ? files : '<p class="hint" style="margin:0">Сохраните раздел — потом можно будет добавить озвучку и картинки.</p>'}</div>
        <div class="item__acts sec-acts">
          <button class="icon-btn" data-mv="-1" ${i === 0 ? "disabled" : ""} aria-label="Выше">↑</button>
          <button class="icon-btn" data-mv="1" ${i === secItems.length - 1 ? "disabled" : ""} aria-label="Ниже">↓</button>
          <button class="icon-btn" data-del aria-label="Удалить">🗑</button>
        </div></div>`;
    }).join("") || '<div class="empty">Пока пусто — нажмите «＋ Добавить»</div>';
  }
  $("secPick").addEventListener("click", async e => {
    const b = e.target.closest("[data-s]"); if (!b || b.dataset.s === sec) return;
    if (secDirty && !(await ask("Перейти без сохранения?", "Изменения в этом разделе пропадут.", "Перейти"))) return;
    sec = b.dataset.s; secDirty = false; renderSections();
  });
  $("secList").addEventListener("input", e => {
    const row = e.target.closest("[data-i]"); const f = e.target.dataset.f; if (!row || !f) return;
    secItems[row.dataset.i][f] = e.target.value; secDirty = true;
    if (f === "emoji") row.querySelector(".sec-emoji").textContent = e.target.value || "•";
  });
  $("secList").addEventListener("change", async e => {
    const row = e.target.closest("[data-i]");
    if (e.target.dataset.f && e.target.tagName === "SELECT") { secItems[row.dataset.i][e.target.dataset.f] = e.target.value; secDirty = true; }
    const ff = e.target.dataset.up; if (!ff || !e.target.files.length) return;
    if (secDirty) { toast("Сначала сохраните раздел", true); e.target.value = ""; return; }
    const it = secItems[row.dataset.i];
    const files = [...e.target.files].sort((x, y) => x.name.localeCompare(y.name, "ru", { numeric: true }));
    e.target.value = "";
    let file = files[0], fields = { section: sec, id: it.id, field: ff };
    if (ff === "audio") {
      if (files.length === 1 && /\.mp3$/i.test(file.name)) fields.seconds = await durationOf(file);
      else {
        const res = await run("Перевожу запись в MP3…", () => toMp3(files, it.id));
        if (!res) return;
        file = res.file; fields.seconds = res.seconds; fields.narrator = "google";
      }
    }
    const r = await run("Загружаю…", () => upload("upload_extra", fields, file));
    if (r) { setContent(r.content); toast("Загружено"); }
  });
  $("secList").addEventListener("click", async e => {
    const row = e.target.closest("[data-i]"); if (!row) return;
    const i = Number(row.dataset.i), it = secItems[i];
    if (e.target.closest("[data-mv]")) { const j = i + Number(e.target.closest("[data-mv]").dataset.mv); [secItems[i], secItems[j]] = [secItems[j], secItems[i]]; secDirty = true; paintSection(); }
    if (e.target.closest("[data-del]")) {
      if (!(await ask("Удалить карточку?", "Карточка и её файлы удалятся после «Сохранить раздел».", "Удалить"))) return;
      secItems.splice(i, 1); secDirty = true; paintSection();
    }
    const rm = e.target.closest("[data-rm]");
    if (rm) {
      if (!(await ask("Убрать файл?", "Файл будет удалён с сайта.", "Убрать"))) return;
      const r = await run("Убираю…", () => admin("remove_extra_file", { section: sec, id: it.id, field: rm.dataset.rm }));
      if (r) setContent(r.content);
    }
    if (e.target.closest("[data-voice]")) {
      if (secDirty) { toast("Сначала сохраните раздел", true); return; }
      if (it.audio && !(await ask("Переозвучить?", "Старая запись будет заменена.", "Озвучить"))) return;
      const r = await run(`Озвучиваю: ${voiceName(S.voice)}…`, () => admin("voice_extra", { section: sec, id: it.id }));
      if (r) { setContent(r.content); toast("Озвучено"); }
    }
  });
  $("secAdd").onclick = () => {
    secItems.push({ id: "", ...SEC[sec].blank }); secDirty = true; paintSection();
    const last = $("secList").lastElementChild; last.scrollIntoView({ block: "center" }); last.querySelector("[data-f]")?.focus();
  };
  $("secSave").onclick = async () => {
    const r = await run("Сохраняю раздел…", () => admin("save_extras", { section: sec, items: secItems }));
    if (r) { secDirty = false; setContent(r.content); toast(`Раздел «${SEC[sec].title}» сохранён`); }
  };
  window.addEventListener("beforeunload", e => { if (secDirty) { e.preventDefault(); e.returnValue = ""; } });

  /* ---------- сказки: список ---------- */
  function audioOf(id) { return S.content.audio[id]; }
  function renderTales() {
    const q = $("talesSearch").value.trim().toLowerCase().replace(/ё/g, "е");
    const all = S.content.stories;
    const list = all.filter(s => (kindFilter === "all" || (s.kind || "tale") === kindFilter) && (!q || s.title.toLowerCase().replace(/ё/g, "е").includes(q)));
    const live = all.filter(s => !s.hidden && audioOf(s.id)).length;
    $("talesCount").textContent = `· ${all.length}, на сайте ${live}`;
    $("talesList").innerHTML = list.map(s => {
      const a = audioOf(s.id), p = S.plays[s.id] || {};
      const i = all.indexOf(s);
      const badges = (s.hidden ? '<span class="badge badge--off">скрыта</span>' : "")
        + (!a ? '<span class="badge badge--warn">нет озвучки</span>' : "");
      const src = a ? (a.narrator === "minimax" ? "голос MiniMax" : a.narrator === "live" ? "своя запись" : "временный голос") : "";
      return `<div class="item ${s.hidden || !a ? "is-hidden" : ""}" data-id="${esc(s.id)}">
        <div class="thumb ${esc(s.bg)}${coverStyle(s)}">${coverInner(s)}</div>
        <div class="item__main">
          <div class="item__title">${esc(s.title)}${(s.kind || "tale") !== "tale" ? ` <span class="badge badge--kind">${esc((S.kinds || {})[s.kind] || s.kind)}</span>` : ""}${badges}</div>
          <div class="item__meta">${esc(s.author)}${a ? ` · ${mins(a.seconds)} · ${src}` : ""} · включали за 30 дней: ${p.d30 || 0}</div>
        </div>
        <div class="item__acts">
          <button class="icon-btn" data-move="-1" title="Выше" aria-label="Выше" ${q || i === 0 ? "disabled" : ""}>↑</button>
          <button class="icon-btn" data-move="1" title="Ниже" aria-label="Ниже" ${q || i === all.length - 1 ? "disabled" : ""}>↓</button>
          <button class="btn btn--ghost btn--sm" data-edit>Изменить</button>
        </div></div>`;
    }).join("") || '<div class="empty">Ничего не нашлось</div>';
  }
  $("talesSearch").addEventListener("input", renderTales);
  $("talesList").addEventListener("click", async e => {
    const row = e.target.closest(".item"); if (!row) return;
    const id = row.dataset.id;
    const mv = e.target.closest("[data-move]");
    if (mv) {
      const ids = S.content.stories.map(s => s.id);
      const i = ids.indexOf(id), j = i + Number(mv.dataset.move);
      if (j < 0 || j >= ids.length) return;
      [ids[i], ids[j]] = [ids[j], ids[i]];
      const r = await run("Сохраняю порядок…", () => admin("reorder", { ids }));
      if (r) setContent(r.content);
      return;
    }
    openEditor(S.content.stories.find(s => s.id === id), false);
  });
  $("newTaleBtn").onclick = () => {
    const kind = kindFilter === "all" ? "tale" : kindFilter;
    const author = { tale: "Русская народная сказка", fable: "Иван Крылов", lullaby: "Народная колыбельная", sleep: "Сказочный домик", rhyme: "Народная потешка" }[kind];
    openEditor({ id: "", title: "", author, emoji: "📖", bg: "bg-5", tags: [], text: [], hidden: true, kind }, true);
  };

  /* ---------- сказки: карточка ---------- */
  const F = () => $("taleForm");
  function openEditor(story, isNew) {
    ed = { story: JSON.parse(JSON.stringify(story)), isNew, dirty: false, autoId: isNew };
    const f = F(), s = ed.story;
    $("edTitle").textContent = isNew ? "Новая сказка" : s.title;
    f.title.value = s.title; f.id.value = s.id; f.author.value = s.author; f.tts_title.value = s.tts_title || "";
    f.emoji.value = s.emoji || "📖"; f.visible.checked = !s.hidden;
    $("kindSel").innerHTML = Object.entries(S.kinds || { tale: "Сказка" }).map(([k, v]) => `<option value="${k}" ${(s.kind || "tale") === k ? "selected" : ""}>${esc(v)}</option>`).join("");
    f.text.value = (s.text || []).join("\n\n");
    f.id.readOnly = !isNew;
    $("idNote").textContent = isNew ? "Подставляется из названия. После сохранения менять нельзя." : "Адрес менять нельзя — на него ведут ссылки и поиск.";
    $("deleteTale").hidden = isNew;
    $("tagPick").innerHTML = S.content.collections.filter(c => c.id !== "all").map(c =>
      `<label><input type="checkbox" value="${esc(c.id)}" ${s.tags.includes(c.id) ? "checked" : ""}> ${esc(c.emoji)} ${esc(c.title)}</label>`).join("")
      || '<span class="muted">Подборок нет — добавьте на вкладке «Подборки».</span>';
    $("emojiPick").innerHTML = EMOJI.map(x => `<button type="button" data-e="${x}">${x}</button>`).join("");
    paintBg(); paintCover(); paintVoice(); countText();
    $("editor").hidden = false;
    document.body.style.overflow = "hidden";
    (isNew ? f.title : f.text).focus({ preventScroll: true });
    $("editor").scrollTop = 0;
  }
  async function closeEditor(force) {
    if (!force && ed && ed.dirty && !(await ask("Закрыть без сохранения?", "Изменения в этой сказке пропадут.", "Закрыть"))) return;
    $("editor").hidden = true; document.body.style.overflow = ""; ed = null;
    $("taleForm").querySelectorAll("audio").forEach(a => a.pause());
  }
  $("editor").addEventListener("click", e => { if (e.target.closest("[data-close]")) closeEditor(); });
  document.addEventListener("keydown", e => { if (e.key === "Escape" && !$("editor").hidden && $("confirm").hidden) closeEditor(); });

  function paintBg() {
    $("bgPick").innerHTML = BGS.map(b => `<button type="button" class="${b} ${ed.story.bg === b ? "is-on" : ""}" data-bg="${b}" aria-label="Цвет ${b.slice(3)}"></button>`).join("");
  }
  function paintCover() {
    const s = ed.story;
    $("edCover").className = `cover ${s.bg}${s.cover ? " has-cover" : ""}`;
    $("edCover").style.backgroundImage = s.cover ? `url('../${s.cover}')` : "";
    $("edCover").textContent = s.cover ? "" : (F().emoji.value || "📖");
    $("coverRemove").hidden = !s.cover;
  }
  function countText() {
    const n = F().text.value.replace(/\s+/g, " ").length;
    $("textCount").textContent = n ? `· ${n.toLocaleString("ru-RU")} знаков` : "";
  }
  function paintVoice() {
    const s = ed.story, a = !ed.isNew && audioOf(s.id);
    const box = $("voiceBox");
    if (ed.isNew) { box.innerHTML = '<p class="muted">Сначала сохраните сказку — потом здесь можно будет озвучить её или загрузить запись.</p>'; return; }
    const chars = F().text.value.length + (F().tts_title.value || F().title.value).length + F().author.value.length;
    const src = a ? narratorName(a.narrator) : "";
    const vOk = voiceReady(), vName = voiceName(S.voice);
    box.innerHTML = (a
      ? `<div><b>${src}</b> · ${mins(a.seconds)}</div><audio controls preload="none" src="../${esc(a.file)}"></audio>`
      : '<p class="badge badge--warn" style="margin:0 0 8px">Озвучки пока нет — на сайте сказка не появится, пока её не озвучить</p>')
      + `<div class="row">
          <button class="btn btn--sm" type="button" id="voiceBtn" ${vOk ? "" : "disabled"}>🎙 ${a ? "Переозвучить" : "Озвучить"}: ${esc(vName)}</button>
          <label class="btn btn--ghost btn--sm">⬆ Загрузить запись (WAV или MP3)<input type="file" id="audioFile" accept="audio/*,.wav,.mp3,.m4a,.ogg" multiple hidden></label>
          ${a ? '<button class="btn btn--ghost btn--sm btn--danger" type="button" id="audioRemove">Удалить озвучку</button>' : ""}
        </div>
        <div class="studio">
          <b>Озвучка в Google AI Studio</b>
          <ol>
            <li><button class="btn btn--ghost btn--sm" type="button" id="copyStyle">📋 Скопировать указание голосу</button> — вставьте в поле «Style instructions».</li>
            <li><button class="btn btn--ghost btn--sm" type="button" id="copyText">📋 Скопировать текст сказки</button> — с названием и ударениями из словаря${longParts() > 1 ? `; сказка длинная — копируйте по частям: ${partButtons()}` : ""}.</li>
            <li>Скачайте готовый файл и нажмите «⬆ Загрузить запись». Можно выбрать сразу несколько частей — они склеятся по порядку имён файлов.</li>
          </ol>
        </div>
        <p class="hint" style="margin-bottom:0">${vOk
          ? `Озвучка платная: ${costText(chars)}. Голос выбирается на вкладке «Голос», ударения — на вкладке «Ударения».`
          : `Кнопка «Озвучить» заработает, когда ключ ${S.voice.provider === "yandex" ? "Яндекс SpeechKit" : "MiniMax"} будет вписан в config.local.php на хостинге.`}</p>`;
  }

  F().addEventListener("input", e => {
    if (e.target.type === "file") return;
    ed.dirty = true;
    const f = F();
    if (e.target === f.title && ed.autoId) f.id.value = slugify(f.title.value);
    if (e.target === f.id) ed.autoId = false;
    if (e.target === f.emoji) paintCover();
    if (e.target === f.text) countText();
  });
  $("emojiPick").addEventListener("click", e => { const b = e.target.closest("[data-e]"); if (!b) return; F().emoji.value = b.dataset.e; ed.dirty = true; paintCover(); });
  $("bgPick").addEventListener("click", e => { const b = e.target.closest("[data-bg]"); if (!b) return; ed.story.bg = b.dataset.bg; ed.dirty = true; paintBg(); paintCover(); });

  function collect() {
    const f = F();
    return {
      id: f.id.value.trim(), title: f.title.value.trim(), author: f.author.value.trim(),
      emoji: f.emoji.value.trim() || "📖", bg: ed.story.bg,
      tags: [...$("tagPick").querySelectorAll("input:checked")].map(i => i.value),
      text: f.text.value.replace(/\r/g, "").split(/\n[ \t]*\n+/).map(p => p.trim()).filter(Boolean),
      tts_title: f.tts_title.value.trim(), hidden: !f.visible.checked, kind: f.kind.value,
    };
  }
  async function saveTale(quiet) {
    const s = collect();
    if (!s.title) { toast("Впишите название", true); F().title.focus(); return false; }
    if (!/^[a-z0-9][a-z0-9-]*$/.test(s.id)) { toast("Адрес: только латинские буквы, цифры и дефис", true); F().id.focus(); return false; }
    if (!s.text.length) { toast("Вставьте текст сказки", true); F().text.focus(); return false; }
    const r = await run("Сохраняю…", () => admin("save_story", { story: s, is_new: ed.isNew }));
    if (!r) return false;
    setContent(r.content);
    const fresh = r.content.stories.find(x => x.id === s.id);
    ed.story = JSON.parse(JSON.stringify(fresh)); ed.dirty = false;
    if (ed.isNew) { ed.isNew = false; F().id.readOnly = true; $("deleteTale").hidden = false; $("idNote").textContent = "Адрес менять нельзя — на него ведут ссылки и поиск."; }
    $("edTitle").textContent = fresh.title;
    paintVoice();
    if (!quiet) toast(audioOf(s.id) || s.hidden ? "Сохранено" : "Сохранено. Чтобы сказка появилась на сайте, озвучьте её.");
    return true;
  }
  $("saveTale").onclick = () => saveTale(false);

  $("deleteTale").onclick = async () => {
    const s = ed.story;
    if (!(await ask(`Удалить «${s.title}»?`, "Сказка, её озвучка и обложка будут удалены с сайта. Вернуть можно только из резервной копии (текст), mp3 пропадёт.", "Удалить"))) return;
    const r = await run("Удаляю…", () => admin("delete_story", { id: s.id }));
    if (r) { setContent(r.content); closeEditor(true); toast("Сказка удалена"); }
  };

  $("taleForm").addEventListener("change", async e => {
    if (e.target.id === "coverFile" && e.target.files[0]) {
      const file = e.target.files[0]; e.target.value = "";
      if (ed.isNew && !(await saveTale(true))) return;
      const r = await run("Загружаю картинку…", () => upload("upload_cover", { id: ed.story.id }, file));
      if (r) { setContent(r.content); ed.story.cover = r.content.stories.find(x => x.id === ed.story.id).cover; paintCover(); toast("Обложка загружена"); }
    }
    if (e.target.id === "audioFile" && e.target.files.length) {
      const files = [...e.target.files].sort((x, y) => x.name.localeCompare(y.name, "ru", { numeric: true }));
      e.target.value = "";
      let file, seconds, narrator = "live";
      const plainMp3 = files.length === 1 && /\.mp3$/i.test(files[0].name);
      if (plainMp3) {
        file = files[0]; seconds = await durationOf(file);
        if (!seconds) { toast("Не удалось прочитать файл.", true); return; }
      } else {
        // WAV из AI Studio (или несколько частей) → один MP3 прямо в браузере
        const res = await run(files.length > 1 ? `Склеиваю ${files.length} части и перевожу в MP3…` : "Перевожу запись в MP3…", () => toMp3(files));
        if (!res) return;
        ({ file, seconds } = res);
        narrator = "google";
      }
      const what = files.length > 1 ? `${files.length} частями (${mins(seconds)})` : `файлом «${files[0].name}» (${mins(seconds)})`;
      if (audioOf(ed.story.id) && !(await ask("Заменить озвучку?", `Текущая запись будет заменена ${what}.`, "Заменить"))) return;
      const r = await run(`Загружаю запись (${(file.size / 1048576).toFixed(1)} МБ)…`, () => upload("upload_audio", { id: ed.story.id, seconds, narrator }, file));
      if (r) { setContent(r.content); paintVoice(); toast("Запись загружена" + (ed.story.hidden ? "" : " — сказка на сайте")); }
    }
  });

  /* ---------- Google AI Studio: текст для озвучки и перевод WAV → MP3 ---------- */
  const STYLE = "Читай по-русски медленно, мягко, тёплым спокойным голосом, как добрая мама читает сказку на ночь маленькому ребёнку. Делай небольшие паузы между абзацами, в конце говори всё тише.";
  const PART = 3500;   // примерный безопасный размер куска для AI Studio
  function stressed(t) {
    const st = S.content.stress || {};
    for (const [k, v] of Object.entries(st)) {
      if (!/[\s-]/.test(k)) continue;
      t = t.replace(new RegExp(k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"), m => m[0] === m[0].toUpperCase() ? v[0].toUpperCase() + v.slice(1) : v);
    }
    return t.replace(/[А-Яа-яЁё]+(?!́)/g, w => {
      const v = st[w.toLowerCase()]; if (!v) return w;
      return w[0] !== w[0].toLowerCase() ? v[0].toUpperCase() + v.slice(1) : v;
    });
  }
  function studioParts() {
    const f = F(), title = (f.tts_title.value || f.title.value).trim();
    const paras = f.text.value.replace(/\r/g, "").split(/\n[ \t]*\n+/).map(p => p.trim()).filter(Boolean);
    const parts = []; let cur = `${title}.\n\n${f.author.value.trim()}.\n\n`;
    for (const p of paras) {
      if (cur.length + p.length > PART && cur.trim()) { parts.push(cur.trim()); cur = ""; }
      cur += p + "\n\n";
    }
    if (cur.trim()) parts.push(cur.trim());
    return parts.map(stressed);
  }
  const longParts = () => studioParts().length;
  const partButtons = () => studioParts().map((_, i) => `<button class="btn btn--ghost btn--sm" type="button" data-part="${i}">часть ${i + 1}</button>`).join(" ");
  async function copy(text, msg) {
    try { await navigator.clipboard.writeText(text); toast(msg); }
    catch { prompt("Скопируйте текст (Ctrl+C):", text); }
  }

  let lameLoaded = null;
  function loadLame() {
    if (window.lamejs) return Promise.resolve();
    return lameLoaded ||= new Promise((ok, bad) => {
      const s = document.createElement("script");
      s.src = "https://cdnjs.cloudflare.com/ajax/libs/lamejs/1.2.1/lame.min.js";
      s.integrity = "sha384-xuasJXVcyv3hZq0eYpelEkBC8l4yufatZXDsKuyCU2rqfhDCb+ftuE/mSfZAteiK";
      s.crossOrigin = "anonymous";
      s.onload = ok; s.onerror = () => { lameLoaded = null; bad(new Error("Не загрузился переводчик в MP3 — проверьте интернет")); };
      document.head.appendChild(s);
    });
  }
  // Файлы (WAV/MP3/…) → один моно MP3 64 кбит/с; между частями 0,8 с тишины
  async function toMp3(files, name) {
    await loadLame();
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const bufs = [];
    try {
      for (const f of files) {
        try { bufs.push(await ctx.decodeAudioData(await f.arrayBuffer())); }
        catch { throw new Error(`Не удалось прочитать «${f.name}». Нужен WAV или MP3.`); }
      }
    } finally { ctx.close(); }
    const rate = [48000, 44100, 32000, 24000, 22050, 16000].includes(bufs[0].sampleRate) ? bufs[0].sampleRate : 44100;
    const gap = Math.round(rate * 0.8);
    const total = bufs.reduce((n, b) => n + Math.round(b.duration * rate), 0) + gap * (bufs.length - 1);
    const pcm = new Int16Array(total);
    let pos = 0;
    for (const [i, b] of bufs.entries()) {
      if (i) pos += gap;
      const n = Math.round(b.duration * rate), ch = b.numberOfChannels;
      const data = [...Array(ch)].map((_, c) => b.getChannelData(c));
      for (let j = 0; j < n; j++) {
        const src = Math.min(b.length - 1, Math.floor(j * b.sampleRate / rate));
        let v = 0; for (let c = 0; c < ch; c++) v += data[c][src];
        v = Math.max(-1, Math.min(1, v / ch));
        pcm[pos + j] = v < 0 ? v * 0x8000 : v * 0x7fff;
      }
      pos += n;
    }
    const enc = new lamejs.Mp3Encoder(1, rate, 64), out = [];
    for (let i = 0; i < pcm.length; i += 1152) {
      const m = enc.encodeBuffer(pcm.subarray(i, i + 1152)); if (m.length) out.push(new Uint8Array(m));
      if (i % (1152 * 400) === 0) await new Promise(r => setTimeout(r));   // не замораживать страницу
    }
    const end = enc.flush(); if (end.length) out.push(new Uint8Array(end));
    return { file: new File(out, `${name || ed.story.id}.mp3`, { type: "audio/mpeg" }), seconds: pcm.length / rate };
  }
  function durationOf(file) {
    return new Promise(resolve => {
      const a = new Audio(), url = URL.createObjectURL(file);
      a.preload = "metadata";
      a.onloadedmetadata = () => { URL.revokeObjectURL(url); resolve(isFinite(a.duration) ? a.duration : 0); };
      a.onerror = () => { URL.revokeObjectURL(url); resolve(0); };
      a.src = url;
    });
  }
  $("coverRemove").onclick = async () => {
    const r = await run("Убираю картинку…", () => admin("remove_cover", { id: ed.story.id }));
    if (r) { setContent(r.content); delete ed.story.cover; paintCover(); }
  };
  $("voiceBox").addEventListener("click", async e => {
    if (e.target.id === "copyStyle") return copy(STYLE, "Указание скопировано — вставьте в «Style instructions»");
    if (e.target.id === "copyText") { const p = studioParts(); return copy(p.join("\n\n"), p.length > 1 ? "Скопирован весь текст. Если AI Studio не примет — копируйте по частям" : "Текст скопирован — вставьте в AI Studio"); }
    if (e.target.dataset.part) return copy(studioParts()[e.target.dataset.part], `Часть ${Number(e.target.dataset.part) + 1} скопирована`);
    if (e.target.id === "audioRemove") {
      if (!(await ask("Удалить озвучку?", "Без озвучки сказка пропадёт с сайта (текст останется в админке).", "Удалить"))) return;
      const r = await run("Удаляю запись…", () => admin("remove_audio", { id: ed.story.id }));
      if (r) { setContent(r.content); paintVoice(); }
    }
    if (e.target.id === "voiceBtn") {
      const had = audioOf(ed.story.id);
      const chars = F().text.value.length + F().title.value.length;
      if (!(await ask(had ? "Переозвучить сказку?" : "Озвучить сказку?",
        `Голос: ${voiceName(S.voice)}. Стоимость: ${costText(chars)}.${had ? " Старая запись будет заменена." : ""}${ed.dirty ? " Сначала сохраню ваши изменения." : ""}`, "Озвучить"))) return;
      if (ed.dirty && !(await saveTale(true))) return;
      const r = await run("Озвучиваю… Длинная сказка — до пары минут. Не закрывайте страницу.", () => admin("voice", { id: ed.story.id }));
      if (r) { setContent(r.content); paintVoice(); toast(`Готово: ${mins(r.seconds)}, потрачено ${r.chars.toLocaleString("ru-RU")} символов`); }
    }
  });

  /* ---------- подборки ---------- */
  let cols = [];
  function renderCols() {
    cols = S.content.collections.filter(c => c.id !== "all").map(c => ({ ...c, _old: true }));
    paintCols();
  }
  function paintCols() {
    const used = id => S.content.stories.filter(s => s.tags.includes(id)).length;
    $("colsList").innerHTML = cols.map((c, i) => `<div class="item col-row" data-i="${i}">
        <input class="emoji-in" data-f="emoji" value="${esc(c.emoji)}" maxlength="8" aria-label="Значок">
        <input data-f="title" value="${esc(c.title)}" maxlength="60" placeholder="Название подборки" aria-label="Название">
        <input data-f="id" value="${esc(c.id)}" ${c._old ? "readonly" : ""} placeholder="адрес-латиницей" aria-label="Адрес">
        <span class="muted">сказок: ${c._old ? used(c.id) : 0}</span>
        <div class="item__acts">
          <button class="icon-btn" data-mv="-1" ${i === 0 ? "disabled" : ""} aria-label="Выше">↑</button>
          <button class="icon-btn" data-mv="1" ${i === cols.length - 1 ? "disabled" : ""} aria-label="Ниже">↓</button>
          <button class="icon-btn" data-del aria-label="Удалить">🗑</button>
        </div></div>`).join("") || '<div class="empty">Подборок нет</div>';
  }
  $("colsList").addEventListener("input", e => {
    const row = e.target.closest("[data-i]"); if (!row) return;
    const c = cols[row.dataset.i], f = e.target.dataset.f;
    c[f] = e.target.value;
    if (f === "title" && !c._old && !c._manualId) { c.id = slugify(c.title); row.querySelector('[data-f="id"]').value = c.id; }
    if (f === "id") c._manualId = true;
  });
  $("colsList").addEventListener("click", async e => {
    const row = e.target.closest("[data-i]"); if (!row) return;
    const i = Number(row.dataset.i);
    if (e.target.closest("[data-mv]")) { const j = i + Number(e.target.closest("[data-mv]").dataset.mv); [cols[i], cols[j]] = [cols[j], cols[i]]; paintCols(); }
    if (e.target.closest("[data-del]")) {
      if (cols[i]._old && !(await ask(`Удалить подборку «${cols[i].title}»?`, "Сказки останутся, просто без этой подборки. Нажмите потом «Сохранить подборки».", "Удалить"))) return;
      cols.splice(i, 1); paintCols();
    }
  });
  $("addColBtn").onclick = () => { cols.push({ id: "", title: "", emoji: "⭐", bg: "bg-5" }); paintCols(); $("colsList").lastElementChild.querySelector('[data-f="title"]').focus(); };
  $("saveColsBtn").onclick = async () => {
    const list = cols.map(({ id, title, emoji, bg }) => ({ id, title, emoji, bg }));
    if (list.some(c => !c.title.trim() || !/^[a-z0-9][a-z0-9-]*$/.test(c.id))) { toast("У каждой подборки нужны название и адрес латиницей", true); return; }
    const r = await run("Сохраняю подборки…", () => admin("save_collections", { collections: list }));
    if (r) { setContent(r.content); toast("Подборки сохранены"); }
  };

  /* ---------- голос ---------- */
  const ROLE = { "": "обычный", good: "добрый", friendly: "дружелюбный", whisper: "шёпотом", strict: "строгий" };
  function voiceName(v) {
    const k = (S.voices || []).find(x => x.provider === v.provider && x.voice === v.voice);
    return (k ? k.name : v.voice) + (v.role ? `, ${ROLE[v.role] || v.role}` : "");
  }
  function narratorName(n) {
    return { minimax: "Голос MiniMax", yandex: "Голос Яндекса", google: "Голос Google AI Studio", live: "Своя запись" }[n] || "Временный голос";
  }
  const voiceReady = () => S.voice.provider === "yandex" ? S.yandex : S.minimax;
  // Яндекс: 0,16 ₽ за запрос до 250 символов (текст режется на куски ~200), MiniMax — кредиты
  function costText(chars) {
    if (S.voice.provider === "yandex") return `примерно ${Math.max(1, Math.ceil(Math.ceil(chars / 180) * 0.16))} ₽ (Яндекс, ${chars.toLocaleString("ru-RU")} символов)`;
    return `примерно ${chars.toLocaleString("ru-RU")} символов из кредитов MiniMax`;
  }
  function renderVoices() {
    const v = S.voice;
    $("voiceNow").innerHTML = `<h2>Сейчас выбран</h2><p style="margin:0"><b>${esc(voiceName(v))}</b> · скорость ${v.speed}
      ${voiceReady() ? '<span class="badge badge--ok">подключён</span>' : `<span class="badge badge--warn">нет ключа ${v.provider === "yandex" ? "Яндекса" : "MiniMax"}</span>`}</p>
      <p class="hint" style="margin-bottom:0">Этим голосом озвучиваются новые сказки. Уже озвученные остаются прежними, пока их не переозвучить.</p>`;
    if (!$("sampleText").value) {
      const k = S.content.stories.find(s => s.id === "kolobok") || S.content.stories[0];
      $("sampleText").value = k ? k.text[0].slice(0, 260) : "Жили-были старик со старухой.";
    }
    if (!$("speedIn").dataset.touched) { $("speedIn").value = v.speed; $("speedVal").textContent = v.speed; }
    $("voicesList").innerHTML = (S.voices || []).map((x, i) => {
      const cur = x.provider === v.provider && x.voice === v.voice;
      const ready = x.provider === "yandex" ? S.yandex : S.minimax;
      const role = cur ? v.role : x.roles[0];
      return `<div class="item" data-i="${i}">
        <div class="item__main"><div class="item__title">${esc(x.name)}${cur ? ' <span class="badge badge--ok">выбран</span>' : ""}</div>
          <div class="item__meta">${x.provider === "yandex" ? "Яндекс SpeechKit" : "MiniMax"}${ready ? "" : " · ключ не вписан"}</div></div>
        <div class="item__acts">
          ${x.roles.length > 1 ? `<select data-role aria-label="Манера чтения">${x.roles.map(r => `<option value="${r}" ${r === role ? "selected" : ""}>${ROLE[r] || r}</option>`).join("")}</select>` : ""}
          <button class="btn btn--ghost btn--sm" data-try ${ready ? "" : "disabled"}>▶ Проба</button>
          <button class="btn btn--sm" data-pick ${ready ? "" : "disabled"}>Выбрать</button>
        </div></div>`;
    }).join("");
    const tales = S.content.stories.filter(s => !s.hidden);
    const chars = tales.reduce((n, s) => n + s.text.join("").length + s.title.length + s.author.length, 0);
    $("redoInfo").textContent = `Сказок (кроме скрытых): ${tales.length}. Голос: ${voiceName(v)}. Стоимость: ${costText(chars)}. Займёт несколько минут — не закрывайте страницу.`;
    $("redoAll").disabled = !voiceReady();
  }
  function rowVoice(row) {
    const x = S.voices[row.dataset.i];
    const sel = row.querySelector("[data-role]");
    return { provider: x.provider, voice: x.voice, role: sel ? sel.value : x.roles[0], speed: Number($("speedIn").value) };
  }
  $("speedIn").addEventListener("input", e => { e.target.dataset.touched = "1"; $("speedVal").textContent = e.target.value; });
  let sampleAudio = null;
  $("voicesList").addEventListener("click", async e => {
    const row = e.target.closest("[data-i]"); if (!row) return;
    const voice = rowVoice(row);
    if (e.target.closest("[data-try]")) {
      if (sampleAudio) sampleAudio.pause();
      const r = await run(`Готовлю пробу: ${voiceName(voice)}…`, () => admin("voice_sample", { voice, text: $("sampleText").value }));
      if (r) { sampleAudio = new Audio(`data:audio/mpeg;base64,${r.audio}`); sampleAudio.play().catch(() => toast("Нажмите «Проба» ещё раз, чтобы прослушать", true)); }
    }
    if (e.target.closest("[data-pick]")) {
      const r = await run("Сохраняю голос…", () => admin("save_voice", { voice }));
      if (r) { delete $("speedIn").dataset.touched; setContent(r.content); toast(`Выбран голос: ${voiceName(S.voice)}`); }
    }
  });
  $("redoAll").onclick = async () => {
    const tales = S.content.stories.filter(s => !s.hidden);
    const chars = tales.reduce((n, s) => n + s.text.join("").length + s.title.length + s.author.length, 0);
    if (!(await ask("Переозвучить все сказки?", `${tales.length} сказок будут переозвучены голосом «${voiceName(S.voice)}», старые записи заменятся. Стоимость: ${costText(chars)}.`, "Переозвучить"))) return;
    let ok = 0;
    for (const [i, s] of tales.entries()) {
      $("redoProgress").textContent = `Озвучиваю ${i + 1} из ${tales.length}: «${s.title}»…`;
      const r = await run(`Озвучиваю ${i + 1} из ${tales.length}: «${s.title}»…`, () => admin("voice", { id: s.id }));
      if (!r) { $("redoProgress").textContent = `Остановлено на «${s.title}». Готово ${ok} из ${tales.length}.`; return; }
      S.content = r.content; ok++;
    }
    renderAll();
    $("redoProgress").textContent = `Готово: переозвучено ${ok} сказок.`;
    toast("Все сказки переозвучены");
  };

  /* ---------- ударения ---------- */
  function talesWith(word) {
    const re = new RegExp(`(^|[^а-яё])${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![а-яё])`, "i");
    return S.content.stories.filter(s => re.test([s.title, ...s.text].join(" "))).map(s => s.title);
  }
  function renderStress() {
    const st = S.content.stress || {};
    const keys = Object.keys(st).sort((a, b) => a.localeCompare(b, "ru"));
    $("stressList").innerHTML = keys.map(k => {
      const t = talesWith(k);
      return `<div class="item" data-k="${esc(k)}">
        <div class="item__main"><div class="stress-word">${esc(k)} → ${esc(st[k])}</div>
          <div class="item__meta">${t.length ? "встречается: " + esc(t.join(", ")) : "в сказках пока не встречается"}</div></div>
        <div class="item__acts"><button class="icon-btn" data-del aria-label="Удалить">🗑</button></div></div>`;
    }).join("") || '<div class="empty">Словарь пуст</div>';
  }
  async function saveStress(st, msg) {
    const r = await run("Сохраняю словарь…", () => admin("save_stress", { stress: st }));
    if (r) { setContent(r.content); toast(msg); }
  }
  $("stressForm").addEventListener("submit", e => {
    e.preventDefault();
    const f = e.target, word = f.word.value.trim().toLowerCase(), raw = f.stressed.value.trim();
    if (!/[АЕЁИОУЫЭЮЯ]|́/.test(raw)) { toast("Напишите ударную гласную БОЛЬШОЙ буквой, например «лисА»", true); return; }
    const stressed = /́/.test(raw) ? raw.toLowerCase() : toStressed(raw);
    if (stressed.replace(/́/g, "") !== word) { toast("Слово с ударением должно совпадать со словом из текста", true); return; }
    const t = talesWith(word);
    saveStress({ ...S.content.stress, [word]: stressed }, t.length ? `Добавлено. Переозвучьте: ${t.join(", ")}` : "Добавлено");
    f.reset();
  });
  $("stressList").addEventListener("click", e => {
    const row = e.target.closest("[data-k]"); if (!row || !e.target.closest("[data-del]")) return;
    const st = { ...S.content.stress }; delete st[row.dataset.k];
    saveStress(st, "Удалено из словаря");
  });

  /* ---------- пользователи ---------- */
  async function loadUsers() {
    const r = await run("Загружаю пользователей…", () => call("../api/admin.php?a=users"));
    if (!r) return;
    $("usersCount").textContent = `· ${r.users.length}`;
    $("usersList").innerHTML = r.users.length ? `<div class="card" style="overflow-x:auto"><table class="t"><thead><tr>
        <th>Почта</th><th>Регистрация</th><th>Последняя синхронизация</th><th class="n">Любимых</th><th class="n">Слушал</th><th>Подписка</th><th></th></tr></thead><tbody>
      ${r.users.map(u => `<tr data-id="${u.id}"><td>${esc(u.email)}${u.admin ? ' <span class="badge badge--ok">админ</span>' : ""}</td>
        <td>${fmtDate(u.created_at)}</td><td>${fmtDate(u.seen)}</td><td class="n">${u.favs}</td><td class="n">${u.history}</td>
        <td>${u.sub_until && u.sub_until > Date.now() / 1000 ? "до " + fmtDate(u.sub_until) : "—"}</td>
        <td>${u.admin ? "" : `<button class="btn btn--ghost btn--sm btn--danger" data-del data-email="${esc(u.email)}">Удалить</button>`}</td></tr>`).join("")}
      </tbody></table></div>` : '<div class="empty">Пока никто не зарегистрировался</div>';
  }
  $("usersList").addEventListener("click", async e => {
    const b = e.target.closest("[data-del]"); if (!b) return;
    if (!(await ask(`Удалить аккаунт ${b.dataset.email}?`, "Аккаунт и его «Мои сказки» будут удалены без возможности вернуть.", "Удалить"))) return;
    const r = await run("Удаляю…", () => admin("delete_user", { id: Number(b.closest("tr").dataset.id) }));
    if (r) { toast("Аккаунт удалён"); loadUsers(); }
  });

  /* ---------- статистика ---------- */
  function renderStats() {
    const p = S.plays, days = S.plays_by_day;
    const sum = k => Object.values(p).reduce((a, x) => a + (x[k] || 0), 0);
    const live = S.content.stories.filter(s => !s.hidden && audioOf(s.id)).length;
    $("kpis").innerHTML = [
      [sum("d7"), "включений за 7 дней"], [sum("d30"), "включений за 30 дней"],
      [live, "сказок на сайте"], [S.users.total, `пользователей (+${S.users.week} за неделю)`],
    ].map(([n, l]) => `<div class="kpi"><b>${n.toLocaleString("ru-RU")}</b><span>${l}</span></div>`).join("");
    const max = Math.max(1, ...days);
    $("chart").innerHTML = days.map((n, i) => {
      const d = new Date(Date.now() - (29 - i) * 86400000).toLocaleDateString("ru-RU", { day: "numeric", month: "short" });
      return `<div style="height:${(n / max) * 100}%" data-tip="${d}: ${n}" title="${d}: ${n}"></div>`;
    }).join("");
    const rows = S.content.stories.map(s => ({ s, ...(p[s.id] || {}) })).sort((a, b) => (b.d30 || 0) - (a.d30 || 0) || (b.all || 0) - (a.all || 0));
    $("topList").innerHTML = `<div style="overflow-x:auto"><table class="t"><thead><tr><th>Сказка</th><th class="n">7 дней</th><th class="n">30 дней</th><th class="n">Всего</th></tr></thead><tbody>
      ${rows.map(r => `<tr><td>${esc(r.s.title)}</td><td class="n">${r.d7 || 0}</td><td class="n">${r.d30 || 0}</td><td class="n">${r.all || 0}</td></tr>`).join("")}</tbody></table></div>`;
    $("metrikaLink").href = `https://metrika.yandex.ru/dashboard?id=${S.metrika_id}`;
  }

  /* ---------- сайт ---------- */
  function renderSite() {
    const ok = (b, yes, no) => `<li>${b ? "✅" : "⚠️"} ${b ? yes : no}</li>`;
    const c = S.content;
    $("statusList").innerHTML = ok(S.writable, "Админка может обновлять файлы сайта", "Нет прав на запись в папки js, audio, skazka — обратитесь в поддержку Timeweb")
      + ok(S.minimax, "Озвучка MiniMax подключена", "Ключ MiniMax не вписан: откройте на хостинге api/_inc/config.local.php и впишите ключ в minimax → key")
      + `<li>📦 Загрузка файлов: до ${esc(S.upload_max)} (запрос до ${esc(S.post_max)})</li>`
      + `<li>🕑 Последнее изменение: ${new Date(c.updated_at * 1000).toLocaleString("ru-RU")}</li>`;
  }
  $("rebuildBtn").onclick = async () => {
    const r = await run("Пересобираю страницы…", () => admin("rebuild"));
    if (r) { setContent(r.content); toast("Страницы пересобраны"); }
  };
  $("restoreFile").addEventListener("change", async e => {
    const file = e.target.files[0]; e.target.value = "";
    if (!file) return;
    if (!(await ask("Восстановить из копии?", `Все сказки, подборки и ударения будут заменены содержимым файла «${file.name}». Текущее состояние сохранится в автоматических копиях на хостинге.`, "Восстановить"))) return;
    const r = await run("Восстанавливаю…", () => upload("restore", {}, file));
    if (r) { setContent(r.content); toast("Восстановлено из копии"); }
  });

  window.addEventListener("beforeunload", e => { if (ed && ed.dirty) { e.preventDefault(); e.returnValue = ""; } });
  start();
})();
