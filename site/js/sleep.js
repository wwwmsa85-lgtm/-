/* ===== «Сказочный домик» — звуки для сна =====
   Все звуки создаются прямо в браузере (Web Audio), без записей: не нужно ничего скачивать,
   звук бесконечный и не повторяется. Таймер выключает звук плавно. */
(function () {
  let ctx = null, master = null, current = null, timerId = null, fadeId = null, endAt = 0;

  function ac() {
    if (!ctx) {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      master = ctx.createGain(); master.gain.value = 0.7; master.connect(ctx.destination);
    }
    if (ctx.state === "suspended") ctx.resume();
    return ctx;
  }

  /* ---------- шумы ---------- */
  const bufs = {};
  function noise(type) {
    if (bufs[type]) return bufs[type];
    const len = ctx.sampleRate * 8, b = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = b.getChannelData(ch);
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, last = 0;
      for (let i = 0; i < len; i++) {
        const w = Math.random() * 2 - 1;
        if (type === "white") d[i] = w * 0.5;
        else if (type === "pink") {
          b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852;
          b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
          d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11; b6 = w * 0.115926;
        } else { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; }   // brown
      }
      // плавная склейка конца с началом
      const f = 2000;
      for (let i = 0; i < f; i++) { const k = i / f; d[i] = d[i] * k + d[len - f + i] * (1 - k); }
    }
    return (bufs[type] = b);
  }
  function src(type, out, gain = 1) {
    const s = ctx.createBufferSource(); s.buffer = noise(type); s.loop = true;
    s.loopStart = 2000 / ctx.sampleRate;
    const g = ctx.createGain(); g.gain.value = gain;
    s.connect(g); g.connect(out); s.start();
    return { s, g };
  }
  function filt(type, freq, q = 0.7) { const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q; return f; }
  function lfo(param, rate, depth, base) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.value = rate; g.gain.value = depth; o.connect(g); g.connect(param);
    if (base !== undefined) param.value = base;
    o.start(); return o;
  }
  // короткий щелчок/капля: отфильтрованный шум с затуханием
  function blip(out, t, { freq = 2000, q = 4, dur = 0.05, vol = 0.3, type = "white" } = {}) {
    const s = ctx.createBufferSource(); s.buffer = noise(type);
    const f = filt("bandpass", freq, q), g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(out);
    s.start(t, Math.random() * 6); s.stop(t + dur + 0.05);
  }
  function tone(out, t, freq, dur, vol, wave = "sine") {
    const o = ctx.createOscillator(), g = ctx.createGain(); o.type = wave; o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(out); o.start(t); o.stop(t + dur + 0.05);
  }
  // планировщик случайных/ритмичных событий
  function every(fn, ms = 100) { let next = ctx.currentTime; const id = setInterval(() => { while (next < ctx.currentTime + 0.4) next = fn(next) ?? next + 1; }, ms); return id; }

  /* ---------- 16 звуков ---------- */
  const SOUNDS = [
    { id: "rain", emoji: "🌧", title: "Дождь", sub: "тихий летний дождик", make(out, k) {
      const a = src("pink", out, 0.9); const hp = filt("highpass", 500), lp = filt("lowpass", 7000);
      a.g.disconnect(); a.g.connect(hp); hp.connect(lp); lp.connect(out);
      k.t.push(every(t => { blip(out, t, { freq: 2500 + Math.random() * 3000, dur: 0.03, vol: 0.05 + Math.random() * 0.08 }); return t + Math.random() * 0.12; }));
    } },
    { id: "storm", emoji: "⛈", title: "Гроза", sub: "сильный дождь и далёкий гром", make(out, k) {
      const a = src("pink", out, 1.1); const lp = filt("lowpass", 5000); a.g.disconnect(); a.g.connect(lp); lp.connect(out);
      src("brown", out, 0.5);
      k.t.push(every(t => {
        const s = ctx.createBufferSource(); s.buffer = noise("brown"); const f = filt("lowpass", 180), g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(1.6, t + 0.6); g.gain.exponentialRampToValueAtTime(0.0001, t + 5);
        s.connect(f); f.connect(g); g.connect(out); s.start(t, Math.random() * 3); s.stop(t + 5.2);
        return t + 12 + Math.random() * 18;
      }, 500));
    } },
    { id: "roof", emoji: "🏠", title: "Дождь по крыше", sub: "капли стучат по окну", make(out, k) {
      src("brown", out, 0.35);
      k.t.push(every(t => { blip(out, t, { freq: 900 + Math.random() * 1500, q: 8, dur: 0.08, vol: 0.12 + Math.random() * 0.2 }); return t + 0.03 + Math.random() * 0.15; }));
    } },
    { id: "sea", emoji: "🌊", title: "Море", sub: "волны набегают на берег", make(out, k) {
      const a = src("pink", out, 0); const lp = filt("lowpass", 900); a.g.disconnect(); a.g.connect(lp); lp.connect(out);
      k.o.push(lfo(a.g.gain, 1 / 9, 0.55, 0.65), lfo(lp.frequency, 1 / 9, 500, 1100));
    } },
    { id: "wind", emoji: "🍃", title: "Ветер", sub: "ветер шумит в листве", make(out, k) {
      const a = src("white", out, 0.6); const bp = filt("bandpass", 500, 1.2); a.g.disconnect(); a.g.connect(bp); bp.connect(out);
      k.o.push(lfo(bp.frequency, 1 / 13, 300, 600), lfo(a.g.gain, 1 / 7, 0.3, 0.6));
    } },
    { id: "stream", emoji: "🏞", title: "Ручеёк", sub: "журчит лесной ручей", make(out, k) {
      for (const [f, r] of [[1500, 0.7], [2400, 1.1], [3300, 0.5]]) {
        const a = src("white", out, 0.35); const bp = filt("bandpass", f, 3); a.g.disconnect(); a.g.connect(bp); bp.connect(out);
        k.o.push(lfo(bp.frequency, r, 500, f), lfo(a.g.gain, r * 1.7, 0.2, 0.35));
      }
    } },
    { id: "fire", emoji: "🔥", title: "Костёр", sub: "потрескивают дрова", make(out, k) {
      const a = src("brown", out, 0.6); const lp = filt("lowpass", 600); a.g.disconnect(); a.g.connect(lp); lp.connect(out);
      k.t.push(every(t => { blip(out, t, { freq: 1500 + Math.random() * 4000, q: 2, dur: 0.02 + Math.random() * 0.04, vol: 0.2 + Math.random() * 0.4 }); return t + (Math.random() < 0.2 ? 0.03 : 0.1 + Math.random() * 0.6); }));
    } },
    { id: "night", emoji: "🦗", title: "Ночной луг", sub: "стрекочут сверчки", make(out, k) {
      src("brown", out, 0.25);
      k.t.push(every(t => {
        const f = 4200 + Math.random() * 600, n = 3 + Math.floor(Math.random() * 3), vol = 0.015 + Math.random() * 0.03;
        for (let i = 0; i < n; i++) tone(out, t + i * 0.06, f, 0.04, vol);
        return t + 0.4 + Math.random() * 0.9;
      }));
    } },
    { id: "heart", emoji: "💗", title: "Сердечко мамы", sub: "спокойное биение сердца", make(out, k) {
      src("brown", out, 0.12);
      k.t.push(every(t => { tone(out, t, 55, 0.18, 0.9); tone(out, t + 0.28, 48, 0.2, 0.6); return t + 1.0; }));
    } },
    { id: "womb", emoji: "🤱", title: "Как у мамы в животике", sub: "глухой шум и сердце — для малышей", make(out, k) {
      const a = src("brown", out, 1.2); const lp = filt("lowpass", 350); a.g.disconnect(); a.g.connect(lp); lp.connect(out);
      k.t.push(every(t => { tone(out, t, 50, 0.2, 0.7); tone(out, t + 0.3, 44, 0.2, 0.45); return t + 0.95; }));
    } },
    { id: "fan", emoji: "🌀", title: "Вентилятор", sub: "ровный мягкий гул", make(out, k) {
      const a = src("brown", out, 0.9); const lp = filt("lowpass", 1200); a.g.disconnect(); a.g.connect(lp); lp.connect(out);
      const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.value = 98; g.gain.value = 0.025; o.connect(g); g.connect(out); o.start(); k.o.push(o);
    } },
    { id: "train", emoji: "🚂", title: "Поезд", sub: "колёса стучат: тук-тук, тук-тук", make(out, k) {
      const a = src("brown", out, 0.7); const lp = filt("lowpass", 400); a.g.disconnect(); a.g.connect(lp); lp.connect(out);
      k.t.push(every(t => {
        for (const d of [0, 0.18, 0.9, 1.08]) blip(out, t + d, { freq: 300, q: 1.5, dur: 0.12, vol: 0.5, type: "brown" });
        return t + 1.8;
      }));
    } },
    { id: "white", emoji: "⚪", title: "Белый шум", sub: "ровный шум, глушит посторонние звуки", make(out) {
      const a = src("white", out, 0.35); const lp = filt("lowpass", 9000); a.g.disconnect(); a.g.connect(lp); lp.connect(out);
    } },
    { id: "pink", emoji: "🌸", title: "Розовый шум", sub: "мягче белого, как далёкий водопад", make(out) { src("pink", out, 0.9); } },
    { id: "brown", emoji: "🟤", title: "Коричневый шум", sub: "самый глубокий и тёплый", make(out) { src("brown", out, 1.0); } },
    { id: "box", emoji: "🎵", title: "Музыкальная шкатулка", sub: "колыбельная Брамса", make(out, k) {
      // И. Брамс, «Колыбельная» (1868) — мелодия общественного достояния
      const N = { C4: 261.6, D4: 293.7, E4: 329.6, F4: 349.2, G4: 392, A4: 440, Bb4: 466.2, C5: 523.3, D5: 587.3, E5: 659.3, F5: 698.5 };
      const M = [["E4", 1], ["E4", 1], ["G4", 3], ["E4", 1], ["E4", 1], ["G4", 3], ["E4", 1], ["G4", 1], ["C5", 2], ["Bb4", 2], ["A4", 2], ["A4", 2], ["G4", 2],
        ["D4", 1], ["E4", 1], ["F4", 2], ["D4", 2], ["D4", 1], ["E4", 1], ["F4", 3], ["D4", 1], ["F4", 1], ["Bb4", 1], ["A4", 1], ["G4", 2], ["Bb4", 2], ["C5", 4],
        ["C4", 1], ["C4", 1], ["C5", 3], ["A4", 1], ["F4", 1], ["G4", 3], ["E4", 1], ["C4", 1], ["F4", 2], ["G4", 2], ["A4", 2], ["G4", 4],
        ["C4", 1], ["C4", 1], ["C5", 3], ["A4", 1], ["F4", 1], ["G4", 3], ["E4", 1], ["C4", 1], ["F4", 2], ["E4", 2], ["D4", 2], ["C4", 6]];
      const beat = 0.42; let i = 0;
      const rev = filt("lowpass", 3500); rev.connect(out);
      k.t.push(every(t => {
        const [n, d] = M[i % M.length]; i++;
        tone(rev, t, N[n] * 2, 1.6, 0.12, "triangle"); tone(rev, t, N[n] * 4, 0.6, 0.03);
        return t + d * beat + (i % M.length === 0 ? 2 : 0);
      }));
    } },
  ];

  /* ---------- управление ---------- */
  function stop(fade = 0.4) {
    if (!current) return;
    const c = current; current = null;
    clearInterval(timerId); clearInterval(fadeId); timerId = fadeId = null;
    c.k.t.forEach(clearInterval);
    const t = ctx.currentTime;
    c.out.gain.cancelScheduledValues(t); c.out.gain.setValueAtTime(c.out.gain.value, t); c.out.gain.linearRampToValueAtTime(0.0001, t + fade);
    setTimeout(() => { try { c.out.disconnect(); c.k.o.forEach(o => o.stop()); } catch {} }, fade * 1000 + 100);
    paint();
  }
  function play(id) {
    ac(); stop(0.5);
    const snd = SOUNDS.find(s => s.id === id);
    const out = ctx.createGain(); out.gain.value = 0.0001; out.connect(master);
    const k = { t: [], o: [] };
    snd.make(out, k);
    out.gain.linearRampToValueAtTime(1, ctx.currentTime + 2);   // плавно нарастает
    current = { id, out, k };
    try { if (typeof ym === "function") ym(114192297, "reachGoal", "sleep_sound", { sound: id }); } catch (e) {}   // цель Метрики
    setTimer(selTimer);
    paint();
  }
  let selTimer = 30;
  function setTimer(min) {
    selTimer = min; clearInterval(timerId); timerId = null; endAt = 0;
    if (current && min) {
      endAt = Date.now() + min * 60000;
      timerId = setInterval(() => {
        const left = endAt - Date.now();
        if (left <= 60000 && !fadeId && current) {   // последнюю минуту — затихаем
          const t = ctx.currentTime; current.out.gain.setValueAtTime(current.out.gain.value, t);
          current.out.gain.linearRampToValueAtTime(0.0001, t + Math.max(1, left / 1000));
          fadeId = 1;
        }
        if (left <= 0) stop(0.2);
        paintTimer();
      }, 1000);
    }
    paint();
  }

  let root = null, onStart = null;
  function paintTimer() {
    const el = root && root.querySelector("#sleepLeft"); if (!el) return;
    if (!current) { el.textContent = ""; return; }
    if (!endAt) { el.textContent = "играет без остановки"; return; }
    const s = Math.max(0, Math.round((endAt - Date.now()) / 1000));
    el.textContent = `выключится через ${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  }
  function paint() {
    if (!root || !root.isConnected) return;
    root.querySelectorAll(".snd").forEach(b => b.classList.toggle("is-on", current && b.dataset.id === current.id));
    root.querySelectorAll("[data-tm]").forEach(b => b.classList.toggle("is-active", Number(b.dataset.tm) === selTimer));
    root.querySelector("#sleepStop").hidden = !current;
    paintTimer();
  }
  function render(el, beforePlay) {
    root = el; onStart = beforePlay;
    el.innerHTML = `
      <div class="sleep-bar">
        <span class="muted">Таймер:</span>
        ${[[15, "15 мин"], [30, "30 мин"], [60, "1 час"], [0, "без остановки"]].map(([m, t]) => `<button class="chip" data-tm="${m}">${t}</button>`).join("")}
        <label class="sleep-vol">🔈<input type="range" id="sleepVol" min="0" max="1" step="0.05" value="${master ? master.gain.value : 0.7}" aria-label="Громкость"></label>
        <button class="btn btn--ghost btn--sm" id="sleepStop" hidden>⏹ Выключить</button>
        <span class="muted" id="sleepLeft"></span>
      </div>
      <div class="snd-grid">${SOUNDS.map(s => `<button class="snd" data-id="${s.id}" type="button">
        <span class="snd__ico">${s.emoji}</span><span class="snd__title">${s.title}</span><span class="snd__sub">${s.sub}</span>
        <span class="snd__eq"><i></i><i></i><i></i></span></button>`).join("")}</div>
      <p class="muted sleep-note">Звуки создаются прямо в браузере и не расходуют интернет. Держите страницу открытой: на некоторых телефонах звук останавливается, если выключить экран или свернуть браузер.</p>`;
    el.onclick = e => {
      const b = e.target.closest(".snd");
      if (b) { if (current && current.id === b.dataset.id) stop(); else { onStart && onStart(); play(b.dataset.id); } return; }
      const tm = e.target.closest("[data-tm]"); if (tm) setTimer(Number(tm.dataset.tm));
      if (e.target.id === "sleepStop") stop();
    };
    el.querySelector("#sleepVol").oninput = e => { ac(); master.gain.value = Number(e.target.value); };
    paint();
  }
  window.SleepSounds = { render, stop, count: SOUNDS.length, stopIfLeaving() {} };
})();
