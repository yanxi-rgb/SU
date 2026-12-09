// 催眠播放器：螺旋＋图（Ken Burns）＋暗示语配音（带回声，和诱导同一种念法，一句接一句）＋双耳低频嗡声＋潜意识闪字。
// 时长一律跟任务计时器走：诱导 → 暗示语轮播 → 结尾，结尾按配音实际长度倒推，最后一个字落在“时间到”。
// 时间按真实钟点算（o.rem() 每步重读），切出去再回来会接到该在的段落；暂停＝任务暂停。

// 催眠引导语：开头、结尾各有三套，每次各抽一套（有配音时只抽整套都配好的）；加深句整池打乱轮流
const VOICE_SETS = [
  { intro: [1, 2, 3, 4, 5, 6, 7, 8, 9], introShort: [1, 3, 5, 8, 9], introMini: [1, 8],
    outro: [16, 17, 18, 19], outroPun: [17, 20, 21], outroMini: [18, 19], outroPunMini: [20, 21] },
  { intro: [22, 23, 24, 25, 26, 27, 28, 29, 30], introShort: [22, 23, 25, 29, 30], introMini: [22, 29],
    outro: [52, 53, 54, 55], outroPun: [53, 60, 61], outroMini: [54, 55], outroPunMini: [60, 61] },
  { intro: [31, 32, 33, 34, 35, 36, 37, 38, 39], introShort: [31, 33, 35, 38, 39], introMini: [31, 38],
    outro: [56, 57, 58, 59], outroPun: [57, 62, 63], outroMini: [58, 59], outroPunMini: [62, 63] }
];
const VOICE_DEEP = [10, 11, 12, 13, 14, 15, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51];
const VOICE_BACK = [10, 5];
const GAP = 0.9;          // 句与句之间（秒）
const DEEP_EVERY = 8;     // 每几句暗示语插一句加深（测试页可用 o.deepEvery 改小）
const FULL_INTRO_MIN = 8; // 任务不到 8 分钟用短诱导
const MINI_MIN = 3;       // 不到 3 分钟：诱导、结尾都只留两句
const LOAD_MAX = 4000;    // 配音最多等这么久，等不到就当没有、照字数估时
const WORDS = ['服从', '乖', '乖女孩', '更深', '空', '听话', 'OBEY', 'GOOD GIRL', 'SINK', 'EMPTY'];
// 节拍段：每句加深之后插一段 120 拍快切，每拍换一张图、闪一个词，配合成的鼓点和铺底，底下叠着念暗示语
const BPM = 120, SPB = 60 / BPM;
const BEAT_SEC = 32;      // 一段多长（秒）
const BEAT_VOL = 0.32;    // 鼓点＋铺底的总音量（配音是 1）
const BEAT_IMGS = 32;     // 一段轮几张（不够 64 拍就循环）
// 视频（图生视频，5 秒，和图同名）：暗示语那张图有视频就放视频；节拍段每 16 拍插 4 拍视频片段（静音）
const VID_PREFER = 0.7;   // 那句有图也有视频时，挑视频的机率
const VID_VOL = 0.35;     // 视频自带的喘息声垫在配音底下
const BEAT_VIDS = 4;      // 一段先载几条视频片段
const VID_EVERY = 16, VID_BEATS = 4;
// 长视频（首尾帧相接的片段）：诱导时连播变身 T1～T9；节拍段抽一个动作 A<k>，进入→循环 N 遍→退出排满一段（静音）
const TRANSFORM = ['T1', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'T8', 'T9'];
const ACT_BEATS = 6;      // 节拍段每 8 拍里几拍看动作（其余快切图）
const BEAT_WORDS = {
  zh: ['臣服', '流口水', '锁住', '乖女孩', '更深', '空白', '听话', '跪下', '是的', '想要', '放弃', '沉下去', '不准射', '软掉', '张嘴', '吞下去', '求我', '湿透'],
  en: ['SURRENDER', 'DROOL', 'LOCKED', 'GOOD GIRL', 'DEEPER', 'EMPTY', 'OBEY', 'KNEEL', 'YES', 'NEEDY', 'GIVE UP', 'SINK', 'NO CUM', 'SOFT', 'OPEN UP', 'SWALLOW', 'BEG', 'WET']
};
// 节拍段底下同时念暗示语：几句叠着、一句接一句挤着来、左右乱飘
const BAB_VOL = 0.45;     // 总音量（配音是 1）
const BAB_LAYERS = 5;     // 最多同时几句
const BAB_RATE = 1;       // 播放速度（调快音调会变高，原声最好）
const BAB_N = 20;         // 一段先载几句来轮（叠得多，句子要够杂）
// 每八拍换一个和弦：Am → F → G → E
const CHORDS = [[220, 261.6, 329.6], [174.6, 220, 261.6], [196, 246.9, 293.7], [164.8, 207.7, 246.9]];

const el = (tag, cls, txt) => { const n = document.createElement(tag); if (cls) n.className = cls; if (txt != null) n.textContent = txt; return n; };
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const fmt = s => { s = Math.max(0, Math.round(s)); const m = Math.floor(s / 60); return `${m}:${String(s % 60).padStart(2, '0')}`; };

function spiralSvg() {
  const pts = a => { const p = []; for (let t = 0; t < 14 * Math.PI; t += 0.08) { const r = 2.2 * t; p.push(`${(50 + r * Math.cos(t + a)).toFixed(1)},${(50 + r * Math.sin(t + a)).toFixed(1)}`); } return p.join(' '); };
  return `<svg viewBox="0 0 100 100" preserveAspectRatio="xMidYMid slice"><g fill="none" stroke-width="3.2" stroke-linecap="round">
    <polyline points="${pts(0)}" stroke="#ff4fb8"/><polyline points="${pts(Math.PI)}" stroke="#9b5cff"/></g></svg>`;
}

// 一串首尾帧相接的视频接着播：两个 video 轮流，下一段先载好，前一段停在最后一帧（＝下一段第一帧），等下一段真的在播才换上
// sound＝{ ac, out }：声音接进播放器那个 AudioContext（视频自己开声音输出，第一段会卡好几秒才动）；不给就静音
function chainPlay(wrap, urls, sound = null) {
  const vs = [0, 1].map(() => {
    const v = el('video'); v.playsInline = true; v.preload = 'auto'; v.muted = !sound; wrap.appendChild(v);
    if (sound) { try { const g = sound.ac.createGain(); g.gain.value = VID_VOL; sound.ac.createMediaElementSource(v).connect(g).connect(sound.out); } catch { v.muted = true; } }
    return v;
  });
  let i = 0, cur = 0, stopped = false, paused = false, finished = false, onDone;
  const done = new Promise(r => { onDone = r; });
  const go = v => v.play().catch(() => { v.muted = true; return v.play().catch(() => {}); });
  const prep = (v, k) => { if (k < urls.length) v.src = urls[k]; };
  vs[0].src = urls[0]; prep(vs[1], 1); vs[0].classList.add('cur');
  const onEnd = () => {
    if (stopped) return;
    if (i + 1 >= urls.length) { finished = true; onDone(); return; }
    i++;
    const a = vs[cur], b = vs[1 - cur];
    b.addEventListener('playing', () => { b.classList.add('cur'); a.classList.remove('cur'); prep(a, i + 1); }, { once: true });
    cur = 1 - cur;
    if (!paused) go(b);
  };
  vs.forEach(v => { v.onended = onEnd; });
  go(vs[0]);
  return {
    done, get finished() { return finished; },
    pause() { paused = true; vs[cur].pause(); },
    resume() { paused = false; if (!finished && !stopped) go(vs[cur]); },
    stop() { stopped = true; vs.forEach(v => { v.pause(); v.removeAttribute('src'); v.load(); }); onDone(); }
  };
}
const durOf = url => new Promise(res => {
  const v = el('video'); v.preload = 'metadata';
  const t = setTimeout(() => res(5.17), 3000);
  v.onloadedmetadata = () => { clearTimeout(t); res(v.duration || 5.17); };
  v.onerror = () => { clearTimeout(t); res(5.17); };
  v.src = url;
});

// o: { lines, imgs, allImgs, vids, chain, voice, tags, video, punish, open, sec, lang, setLang,
//      rem(), elapsed(), paused(), pause(), resume(), audio(key), image(name), movie(name), clip(name), onDone(), onClose() }
// vids：有视频的图名（Set），movie(图名) 给视频网址；chain：有的长视频片段名（Set，T1…、A1in／A1loop／A1out…），clip(片段名) 给网址
export function openHypno(root, o) {
  root.innerHTML = '';
  const box = el('div', 'hyp' + (o.video ? '' : ' audio'));
  const vids = o.vids || new Set();
  // 每层：底下一张放大模糊的铺满，上面一张完整显示（不裁切）；有视频时上面换成视频
  const pics = [0, 1].map(() => {
    const d = el('div', 'hyp-pic'), v = el('video', 'fg');
    v.playsInline = true; v.preload = 'auto'; v.volume = VID_VOL;
    d.append(el('img', 'bg'), el('img', 'fg'), v); return d;
  });
  const stopVid = p => { const v = p.querySelector('video'); v.pause(); };
  const playVid = v => v.play().catch(() => { v.muted = true; return v.play().catch(() => {}); });
  // 长视频：变身层（诱导时）；有齐进入／循环／退出三段的动作才抽
  const chain = o.video && o.clip ? (o.chain || new Set()) : new Set();
  const story = el('div', 'hyp-story');
  const hasTransform = TRANSFORM.every(k => chain.has(k));
  const acts = [...chain].map(k => k.match(/^(A\d+)in$/)?.[1]).filter(k => k && chain.has(k + 'loop') && chain.has(k + 'out'));
  let actBag = [], transform = null;
  const nextAct = () => { if (!actBag.length) actBag = shuffle(acts.slice()); return actBag.shift(); };
  const spiral = el('div', 'hyp-spiral'); spiral.innerHTML = spiralSvg();
  const veil = el('div', 'hyp-veil');
  const flash = el('div', 'hyp-flash');
  const cap = el('div', 'hyp-cap'); const capBig = el('div', 'hyp-big'); const capSub = el('div', 'hyp-sub');
  cap.append(capBig, capSub);
  const bar = el('div', 'hyp-bar');
  const clock = el('span', 'hyp-clock');
  const bLang = el('button', 'btn ghost', o.lang === 'en' ? 'EN' : '中');
  const bPause = el('button', 'btn ghost');
  const bClose = el('button', 'btn ghost', '✕');
  bar.append(clock, el('span', 'grow'), bLang, bPause, bClose);
  const endBox = el('div', 'hyp-end');
  box.append(...pics, story, spiral, veil, flash, cap, endBox, bar);
  root.appendChild(box);
  pics.forEach(p => p.querySelectorAll('img').forEach(i => { i.alt = ''; i.onerror = () => p.classList.remove('on'); }));

  // —— 时钟：有任务计时器就用它；计时器关掉时自己数 o.sec ——
  let localStart = Date.now(), localPaused = 0, localPauseAt = 0;
  const ownClock = o.rem() == null;
  const remain = () => {
    if (!ownClock) return o.rem();
    const p = localPaused + (localPauseAt ? Date.now() - localPauseAt : 0);
    return o.sec - (Date.now() - localStart - p) / 1000;
  };
  const total = () => ownClock ? o.sec : o.rem() + o.elapsed();
  const started = () => ownClock ? total() - remain() : o.elapsed();

  // —— 声音 ——
  let ac = null, master = null, drone = null;
  const bufs = new Map();
  let sources = [], waits = [], gen = 0, dead = false, beatStop = null;
  try {
    ac = new (window.AudioContext || window.webkitAudioContext)();
    master = ac.createGain(); master.connect(ac.destination);
  } catch { ac = null; }
  async function load(key) {
    if (!ac) return null;
    if (bufs.has(key)) return bufs.get(key);
    const p = (async () => { try { const b = await o.audio(key); return b ? await ac.decodeAudioData(b) : null; } catch { return null; } })();
    bufs.set(key, p);
    return p;
  }
  function startDrone() {
    if (!ac || drone) return;
    const g = ac.createGain(); g.gain.value = 0; g.connect(master);
    const m = ac.createChannelMerger(2); m.connect(g);
    const mk = (f, ch, v) => { const s = ac.createOscillator(), gg = ac.createGain(); s.frequency.value = f; gg.gain.value = v; s.connect(gg).connect(m, 0, ch); s.start(); return s; };
    // 左 110、右 116：差 6 Hz（θ 波）；再垫一层 55 Hz
    const os = [mk(110, 0, .5), mk(116, 1, .5), mk(55, 0, .35), mk(55, 1, .35)];
    g.gain.linearRampToValueAtTime(0.07, ac.currentTime + 4);
    drone = { g, os };
  }
  function fadeDrone(sec = 4) {
    if (!drone) return;
    const t = ac.currentTime;
    drone.g.gain.cancelScheduledValues(t); drone.g.gain.setValueAtTime(drone.g.gain.value, t); drone.g.gain.linearRampToValueAtTime(0, t + sec);
    const d = drone; drone = null;
    setTimeout(() => d.os.forEach(s => { try { s.stop(); } catch {} }), sec * 1000 + 100);
  }
  // 播一段；echo＝叠两层错开的回声
  function play(buf, { echo = false } = {}) {
    const my = gen;
    if (!ac || !buf) return Promise.resolve(false);
    return new Promise(res => {
      const t = ac.currentTime + 0.05;
      const one = (delay, gain, pan, lp) => {
        const s = ac.createBufferSource(); s.buffer = buf;
        let n = s;
        if (lp) { const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = lp; n.connect(f); n = f; }
        const g = ac.createGain(); g.gain.value = gain; n.connect(g); n = g;
        if (pan && ac.createStereoPanner) { const p = ac.createStereoPanner(); p.pan.value = pan; n.connect(p); n = p; }
        n.connect(master);
        s.start(t + delay);
        sources.push(s);
        return s;
      };
      const side = Math.random() < .5 ? -1 : 1;
      const main = one(0, 1, 0, 0);
      if (echo) { one(.35, .28, -.7 * side, 1600); one(.7, .14, .7 * side, 1200); }
      main.onended = () => { sources = sources.filter(s => s !== main); res(my === gen); };
      main._res = res;
    });
  }
  const wait = ms => new Promise(res => { const my = gen; const w = { res }; w.t = setTimeout(() => { waits = waits.filter(x => x !== w); res(my === gen); }, Math.max(0, ms)); waits.push(w); });
  function abort() {
    gen++;
    for (const w of waits) { clearTimeout(w.t); w.res(false); }
    for (const s of sources) { try { s.stop(); } catch {} s._res?.(false); }
    waits = []; sources = [];
    beatStop?.();
  }

  // —— 节拍音乐：鼓点（每拍）＋反拍沙沙声＋三音和弦铺底（每拍压一下、滤波慢慢打开），整段一次排好 ——
  let noise = null;
  function music(t0, n) {
    if (!ac) return () => {};
    const end = t0 + n * SPB;
    const bus = ac.createGain(); bus.connect(master);
    bus.gain.setValueAtTime(0, t0); bus.gain.linearRampToValueAtTime(BEAT_VOL, t0 + 2);
    bus.gain.setValueAtTime(BEAT_VOL, end - 2); bus.gain.linearRampToValueAtTime(0, end);
    const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 3;
    lp.frequency.setValueAtTime(350, t0); lp.frequency.linearRampToValueAtTime(1600, end);
    const pump = ac.createGain(); lp.connect(pump).connect(bus);
    const pad = [0, 1, 2].flatMap(j => [-7, 7].map(dt => {
      const s = ac.createOscillator(), g = ac.createGain();
      s.type = 'sawtooth'; s.detune.value = dt; g.gain.value = .07;
      s.connect(g).connect(lp); s.start(t0); s.stop(end + .1);
      return { s, j };
    }));
    if (!noise) { noise = ac.createBuffer(1, ac.sampleRate * .1, ac.sampleRate); const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
    for (let b = 0; b < n; b++) {
      const t = t0 + b * SPB;
      if (b % 8 === 0) { const ch = CHORDS[(b / 8) % CHORDS.length]; pad.forEach(({ s, j }) => s.frequency.setValueAtTime(ch[j], t)); }
      pump.gain.setValueAtTime(.2, t); pump.gain.linearRampToValueAtTime(1, t + .4);
      const k = ac.createOscillator(), kg = ac.createGain();
      k.frequency.setValueAtTime(150, t); k.frequency.exponentialRampToValueAtTime(42, t + .12);
      kg.gain.setValueAtTime(1, t); kg.gain.exponentialRampToValueAtTime(.001, t + .35);
      k.connect(kg).connect(bus); k.start(t); k.stop(t + .4);
      const h = ac.createBufferSource(), hf = ac.createBiquadFilter(), hg = ac.createGain();
      h.buffer = noise; hf.type = 'highpass'; hf.frequency.value = 7000;
      hg.gain.setValueAtTime(.18, t + SPB / 2); hg.gain.exponentialRampToValueAtTime(.001, t + SPB / 2 + .06);
      h.connect(hf).connect(hg).connect(bus); h.start(t + SPB / 2);
    }
    return () => {
      const t = ac.currentTime;
      bus.gain.cancelScheduledValues(t); bus.gain.setValueAtTime(bus.gain.value, t); bus.gain.linearRampToValueAtTime(0, t + .08);
      setTimeout(() => { pad.forEach(({ s }) => { try { s.stop(); } catch {} }); bus.disconnect(); }, 150);
    };
  }
  // 暗示语轰炸：BAB_LAYERS 条轨，每拍看一次，哪条轨空了就在拍点上起一句（随机一句、随机左右，带一层回声），整段一次排好
  function babble(t0, n, bufs) {
    if (!ac || !bufs.length) return () => {};
    const end = t0 + n * SPB;
    const bus = ac.createGain(); bus.connect(master);
    bus.gain.setValueAtTime(0, t0); bus.gain.linearRampToValueAtTime(BAB_VOL, t0 + 3);
    bus.gain.setValueAtTime(BAB_VOL, end - 2); bus.gain.linearRampToValueAtTime(0, end);
    const srcs = [], free = Array(BAB_LAYERS).fill(0), recent = [];
    const one = (buf, t, gain, pan, lp) => {
      const s = ac.createBufferSource(); s.buffer = buf; s.playbackRate.value = BAB_RATE;
      let x = s;
      if (lp) { const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = lp; x.connect(f); x = f; }
      const g = ac.createGain(); g.gain.value = gain; x.connect(g); x = g;
      if (ac.createStereoPanner) { const p = ac.createStereoPanner(); p.pan.value = pan; x.connect(p); x = p; }
      x.connect(bus); s.start(t); srcs.push(s);
    };
    for (let b = 2; b < n - 4; b++) {
      const t = t0 + b * SPB, lane = free.findIndex(f => f <= t);
      if (lane < 0) continue;
      let j; do { j = Math.floor(Math.random() * bufs.length); } while (bufs.length > recent.length && recent.includes(j));
      recent.push(j); if (recent.length > Math.min(4, bufs.length - 1)) recent.shift();
      const pan = (Math.random() < .5 ? -1 : 1) * (.3 + Math.random() * .6);
      one(bufs[j], t, .45 + Math.random() * .3, pan, 0);
      one(bufs[j], t + .3, .2, -pan, 1500);
      free[lane] = t + bufs[j].duration / BAB_RATE + Math.random() * .5;
    }
    return () => {
      const t = ac.currentTime;
      bus.gain.cancelScheduledValues(t); bus.gain.setValueAtTime(bus.gain.value, t); bus.gain.linearRampToValueAtTime(0, t + .08);
      setTimeout(() => { srcs.forEach(s => { try { s.stop(); } catch {} }); bus.disconnect(); }, 150);
    };
  }

  // —— 文字估时（没有配音时照这个时间显示字幕） ——
  const est = t => o.lang === 'en' ? t.split(/\s+/).length * .4 + 1 : t.replace(/[\s，。…、！？：；,.!?]/g, '').length * .28 + 1;
  const vline = n => o.voice.find(v => v.n === n);
  const vkey = n => `hypv_${o.lang}_${n}`;
  const loadT = key => Promise.race([load(key), new Promise(r => setTimeout(() => r(null), LOAD_MAX))]);
  const lineLen = async n => { const v = vline(n); if (!v) return 0; const b = await loadT(vkey(n)); return (b ? b.duration : est(v[o.lang] || v.zh)) + GAP; };
  const other = () => o.lang === 'en' ? 'zh' : 'en';

  function caption(big, sub = '', cls = '') {
    capBig.textContent = big; capSub.textContent = sub;
    cap.className = 'hyp-cap on ' + cls;
  }
  async function say(n) {
    const v = vline(n);
    if (!v) return true;
    caption(v[o.lang] || v.zh, '', 'voice');
    const my = gen;
    const b = await loadT(vkey(n));
    if (my !== gen) return false;
    const ok = b ? await play(b, { echo: true }) : await wait(est(v[o.lang] || v.zh) * 1000);
    return ok && wait(GAP * 1000);
  }

  // —— 画面 ——
  let front = 0;
  const pick = a => a[Math.floor(Math.random() * a.length)];
  // 变身还没播完就不换图；播完了，换第一张图时淡出变身层
  function startTransform() {
    if (transform || !hasTransform) return;
    transform = { p: null };
    Promise.all(TRANSFORM.map(k => o.clip(k))).then(urls => {
      if (dead || !transform || urls.some(u => !u)) { transform = null; return; }
      transform.p = chainPlay(story, urls, ac && { ac, out: master });
      if (paused) transform.p.pause();
      story.classList.add('on');
    });
  }
  function endTransform() {
    if (!transform) return;
    const t = transform; transform = null;
    story.classList.remove('on');
    setTimeout(() => { t.p?.stop(); story.innerHTML = ''; }, 1700);
  }
  async function showPic(aff) {
    if (!o.video) return;
    if (transform) { if (!transform.p?.finished) return; endTransform(); }
    const list = (aff && o.imgs[aff.id]?.length ? o.imgs[aff.id] : o.allImgs);
    if (!list.length) return;
    const vl = aff && o.movie ? list.filter(k => vids.has(k)) : [];
    const key = vl.length && Math.random() < VID_PREFER ? pick(vl) : pick(list);
    const [url, mv] = await Promise.all([o.image(key), vl.includes(key) ? o.movie(key) : null]);
    if (!url || dead) return;
    const nx = pics[1 - front], cur = pics[front], v = nx.querySelector('video');
    nx.querySelectorAll('img').forEach(i => { i.src = url; });
    // 视频从第一帧（＝这张图）开始，放完停在最后一帧
    nx.classList.toggle('mv', !!mv);
    if (mv) { v.src = mv; v.currentTime = 0; if (!paused) playVid(v); }
    nx.classList.remove('kb'); void nx.offsetWidth; nx.classList.add('kb', 'on');
    cur.classList.remove('on');
    setTimeout(() => { if (!cur.classList.contains('on')) stopVid(cur); }, 1700);
    front = 1 - front;
  }
  let flashT = null;
  function scheduleFlash() {
    flashT = setTimeout(() => {
      if (dead) return;
      if (!paused && !box.classList.contains('beat')) {
        const a = o.lines[Math.floor(Math.random() * o.lines.length)];
        flash.textContent = Math.random() < .5 ? WORDS[Math.floor(Math.random() * WORDS.length)] : (a?.[o.lang] || '');
        flash.classList.add('on');
        setTimeout(() => flash.classList.remove('on'), 90);
      }
      scheduleFlash();
    }, 4000 + Math.random() * 6000);
  }

  // —— 节拍段 ——
  const now = () => ac ? ac.currentTime : performance.now() / 1000;
  // 先把要轮的图解好码，切的时候才不会闪白（在加深那句播的时候就开始载）；4 路并发，解码成功的才放进 got，边载边用
  // 底下念的暗示语也一起先载，载好的放进 voice
  function beatPics() {
    const got = [], voice = [], clips = [], res = { got, voice, clips, act: null };
    const vp = Promise.all(ac ? shuffle(pool.slice()).slice(0, BAB_N).map(a => load(`aff_${o.lang}_${a.id}`).then(b => { if (b) voice.push(b); })) : []);
    // 动作：进入＋循环 N 遍＋退出，N 按三段实际长度排到刚好不超过一段
    const ap = acts.length ? (async () => {
      const k = nextAct();
      const u = await Promise.all(['in', 'loop', 'out'].map(s => o.clip(k + s)));
      if (u.some(x => !x) || dead) return;
      const d = await Promise.all(u.map(durOf));
      const n = Math.max(1, Math.floor((BEAT_SEC + .3 - d[0] - d[2]) / d[1]));
      res.act = [u[0], ...Array(n).fill(u[1]), u[2]];
    })() : null;
    if (!o.video || !o.allImgs.length) return { ...res, done: Promise.all([vp, ap]) };
    const keys = shuffle(o.allImgs.slice()).slice(0, BEAT_IMGS);
    let next = 0;
    const worker = async () => {
      while (next < keys.length && !dead) {
        try { const u = await o.image(keys[next++]); if (!u) continue; const i = new Image(); i.alt = ''; i.src = u; await i.decode(); got.push(i); } catch {}
      }
    };
    // 视频片段：静音，载到能播才放进 clips
    const vk = o.movie && !acts.length ? shuffle([...vids]).slice(0, BEAT_VIDS) : [];
    const cp = vk.map(async k => {
      try {
        const u = await o.movie(k); if (!u || dead) return;
        const v = el('video'); v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = u;
        await new Promise((ok, bad) => { v.onloadeddata = ok; v.onerror = bad; });
        clips.push(v);
      } catch {}
    });
    return Object.assign(res, { done: Promise.all([vp, ap, ...cp, ...[0, 1, 2, 3].map(worker)]) });
  }
  async function beatRun(pre) {
    const my = gen;
    caption('', '', 'idle');
    await Promise.race([pre.done, wait(3000)]);
    if (my !== gen || dead) return false;
    const layer = el('div', 'hyp-beat'), ims = pre.got;
    box.insertBefore(layer, spiral);
    box.classList.add('beat');
    pics.forEach(stopVid);
    if (transform) { transform.p?.stop(); transform = null; story.classList.remove('on'); story.innerHTML = ''; }
    const words = shuffle((BEAT_WORDS[o.lang] || BEAT_WORDS.zh).slice());
    const n = Math.round(BEAT_SEC / SPB), t0 = now() + .15;
    const musStop = music(t0, n), babStop = babble(t0, n, pre.voice);
    const clips = pre.clips || [];
    let i = 0, k = 0, kv = 0, cur = null, timers = [];
    const show = n => {
      if (cur?.tagName === 'VIDEO') cur.pause();
      cur?.classList.remove('on'); cur = n;
      if (cur.parentNode !== layer) layer.appendChild(cur);
      cur.classList.add('on');
    };
    const flip = () => { if (ims.length) show(ims[k++ % ims.length]); };
    // 视频片段从中段随便一处开始放 VID_BEATS 拍
    const clip = () => {
      const v = clips[kv++ % clips.length], len = VID_BEATS * SPB;
      v.currentTime = Math.random() * Math.max(0, (v.duration || 5) - len - .5) + .3;
      show(v); v.play().catch(() => {});
    };
    // 动作在底下从头播到尾（切去看图时也不停），每 8 拍里 ACT_BEATS 拍露出来
    let actP = null, actDiv = null;
    if (pre.act) {
      actDiv = el('div', 'hyp-act'); layer.appendChild(actDiv);
      timers.push(setTimeout(() => { actP = chainPlay(actDiv, pre.act); }, (t0 - now()) * 1000));
    }
    const inAct = b => actDiv && b % 8 < ACT_BEATS;
    const inClip = b => !actDiv && clips.length && b % VID_EVERY >= VID_EVERY - VID_BEATS;
    const word = b => { flash.textContent = words[b % words.length]; flash.classList.add('on'); setTimeout(() => flash.classList.remove('on'), 260); };
    // 画面跟音频钟对齐：每 50 毫秒把快到的拍子排进 setTimeout
    const sched = setInterval(() => {
      while (i < n && t0 + i * SPB < now() + .2) {
        const b = i++, at = (t0 + b * SPB - now()) * 1000;
        if (inAct(b)) timers.push(setTimeout(() => { if (cur !== actDiv) show(actDiv); word(b); }, at));
        else if (!inClip(b)) timers.push(setTimeout(() => { flip(); word(b); }, at));
        else timers.push(setTimeout(() => { if (b % VID_EVERY === VID_EVERY - VID_BEATS) clip(); word(b); }, at));
        if (b % 8 === 7 && !inClip(b) && !inAct(b)) timers.push(setTimeout(flip, at + SPB * 500));  // 每八拍多切一下（半拍）
      }
    }, 50);
    beatStop = () => {
      beatStop = null;
      actP?.stop();
      clips.forEach(v => v.pause());
      clearInterval(sched); timers.forEach(clearTimeout); musStop(); babStop();
      layer.remove(); box.classList.remove('beat'); flash.classList.remove('on', 'beat');
    };
    flash.classList.add('beat');
    const ok = await wait((t0 + n * SPB - now()) * 1000);
    beatStop?.();
    return ok;
  }

  // —— 句子：先挑和任务主题相同的，不够 20 句就全部一起轮 ——
  const tagSet = new Set((o.tags || []).filter(t => t !== 'ANY'));
  let pool = o.lines.filter(a => a.tags?.some(t => tagSet.has(t)));
  if (pool.length < 20) pool = o.lines.slice();
  let queue = [], lastId = null;
  const nextAff = () => {
    if (!queue.length) { queue = shuffle(pool.slice()); if (queue[0]?.id === lastId && queue.length > 1) queue.push(queue.shift()); }
    const a = queue.shift(); lastId = a.id; return a;
  };

  // —— 流程 ——
  let phase = 'intro', idx = 0, count = 0, deepI = 0, beatI = 0, outroLen = 0, paused = false;
  const mini = !o.open && total() < MINI_MIN * 60;
  // 有配音（第 1 句配好了）就只抽整套都配好的；还没配音的新句不会冷场
  const voiced = n => !o.hasAudio || !o.hasAudio(vkey(1)) || o.hasAudio(vkey(n));
  const pickSet = keys => { const ok = VOICE_SETS.filter(s => keys.every(k => s[k].every(voiced))); return ok.length ? ok[Math.floor(Math.random() * ok.length)] : VOICE_SETS[0]; };
  const VI = pickSet(['intro', 'introShort', 'introMini']);
  const VO = pickSet(['outro', 'outroPun', 'outroMini', 'outroPunMini']);
  let VDEEP = shuffle(VOICE_DEEP.filter(voiced)); if (!VDEEP.length) VDEEP = VOICE_DEEP.slice();
  const introList = () => mini ? VI.introMini : total() >= FULL_INTRO_MIN * 60 ? VI.intro : VI.introShort;
  let outroList = o.punish ? (mini ? VO.outroPunMini : VO.outroPun) : (mini ? VO.outroMini : VO.outro);
  let outroLens = [], beatPre = null;
  if (started() > 90) { phase = 'back'; }  // 中途才打开：短短拉回去就进主体

  async function sentence(a) {
    const text = a[o.lang] || a.zh;
    showPic(a);
    caption(text, a[other()] || '');
    const my = gen;
    const b = await loadT(`aff_${o.lang}_${a.id}`);
    if (my !== gen) return false;
    const nextA = queue[0]; if (nextA) load(`aff_${o.lang}_${nextA.id}`);
    if (!(b ? await play(b, { echo: true }) : await wait(est(text) * 1000))) return false;
    return wait(GAP * 1000);
  }
  async function sentenceLen(a) {
    const text = a[o.lang] || a.zh;
    const b = await loadT(`aff_${o.lang}_${a.id}`);
    return (b ? b.duration : est(text)) + GAP;
  }

  const every = o.deepEvery || DEEP_EVERY;
  async function run() {
    const my = gen;
    const alive = () => my === gen && !dead;
    if (!o.open && phase !== 'outro') {
      outroLens = await Promise.all(outroList.map(n => lineLen(n)));
      outroLen = outroLens.reduce((s, x) => s + x, 0);
    }
    if (!alive()) return;
    startDrone();
    if (remain() <= 0 && !o.open) return end();
    if (phase === 'back' || phase === 'intro') {
      if (phase === 'intro' && idx === 0) startTransform();
      const list = phase === 'back' ? VOICE_BACK : introList();
      while (idx < list.length) {
        const need = await lineLen(list[idx]);
        if (!alive()) return;
        if (!o.open && remain() - outroLen < need + 5) break;
        if (!(await say(list[idx]))) return;
        idx++;
      }
      phase = 'body'; idx = 0;
    }
    if (phase === 'body') {
      for (;;) {
        if (count && count % every === 0 && deepI < count / every) {
          const n = VDEEP[deepI % VDEEP.length];
          const need = await lineLen(n);
          if (!alive()) return;
          if (!o.open && remain() - outroLen < need) break;
          if (deepI === beatI) beatPre = beatPics();
          if (!(await say(n))) return;
          deepI++;
        }
        // 加深之后接一段节拍；剩的时间不够一整段就跳过
        if (beatI < deepI) {
          if (o.open || remain() - outroLen >= BEAT_SEC + 2) {
            if (!(await beatRun(beatPre || beatPics()))) return;
          }
          beatI = deepI; beatPre = null;
        }
        const a = queue[0] || (queue = shuffle(pool.slice()), queue[0]);
        const need = await sentenceLen(a);
        if (!alive()) return;
        if (!o.open && remain() - outroLen < need) break;
        nextAff();
        if (!(await sentence(a))) return;
        count++;
      }
      // 剩下几秒：螺旋和嗡声垫着，到点开始结尾
      caption('', '', 'idle');
      showPic(null);
      if (!(await wait((remain() - outroLen) * 1000))) return;
      // 时间不够整段结尾：从前面删句，至少留最后一句
      while (outroList.length > 1 && outroLen > remain() + 2) { outroLen -= outroLens.shift(); outroList = outroList.slice(1); }
      phase = 'outro'; idx = 0;
    }
    if (phase === 'outro') {
      while (idx < outroList.length) { if (!(await say(outroList[idx]))) return; idx++; }
      phase = 'end';
    }
    if (alive()) end();
  }

  function end() {
    phase = 'end';
    fadeDrone(o.punish ? 8 : 4);
    caption('', '', 'idle');
    endBox.innerHTML = '';
    endBox.append(el('div', 'hyp-big', o.punish ? '时间到。你还在下面。' : '时间到'));
    const done = el('button', 'btn primary', '完成任务'); done.onclick = () => { stop(); o.onDone(); };
    const close = el('button', 'btn ghost', '关闭'); close.onclick = () => { stop(); o.onClose(); };
    endBox.append(done, close);
    endBox.classList.add('on');
  }

  function setPaused(p, fromTask = false) {
    paused = p;
    bPause.textContent = p ? '继续' : '暂停';
    box.classList.toggle('paused', p);
    if (p) {
      abort();
      pics.forEach(stopVid);
      transform?.p?.pause();
      if (!fromTask) o.pause();
      if (ownClock && !localPauseAt) localPauseAt = Date.now();
      ac?.suspend().catch(() => {});
      caption(o.lang === 'en' ? 'Paused' : '暂停中', '', 'idle');
    } else {
      if (!fromTask) o.resume();
      if (ownClock && localPauseAt) { localPaused += Date.now() - localPauseAt; localPauseAt = 0; }
      ac?.resume().catch(() => {});
      transform?.p?.resume();
      if (phase !== 'end') restart();  // 从被打断的那一句重来
    }
  }
  // 任何时候只让一条流程在跑：先作废旧的再开新的
  let begun = false;
  function restart() { if (dead || paused || phase === 'end') return; begun = true; abort(); run(); }
  bPause.onclick = e => { e.stopPropagation(); setPaused(!paused); };
  bClose.onclick = () => { stop(); o.onClose(); };
  bLang.onclick = () => {
    o.lang = o.lang === 'en' ? 'zh' : 'en'; o.setLang(o.lang); bLang.textContent = o.lang === 'en' ? 'EN' : '中';
    if (begun) restart();
  };

  let lastTP = o.paused();
  const tick = setInterval(() => {
    const r = remain();
    clock.textContent = o.open ? (r >= 0 ? `时限 ${fmt(r)}` : `超时 ${fmt(-r)}`) : (r > 0 ? fmt(r) : '0:00');
    // 在任务页那边被暂停／继续了，这边跟着
    const tp = o.paused();
    if (tp !== lastTP) { lastTP = tp; if (tp !== paused) setPaused(tp, true); }
  }, 500);
  // 切回前台：重新对时（setTimeout 在后台会被拖慢）
  const onVis = () => { if (document.visibilityState === 'visible' && begun) { ac?.resume().catch(() => {}); if (!paused) transform?.p?.resume(); restart(); } };
  document.addEventListener('visibilitychange', onVis);

  function stop() {
    if (dead) return;
    dead = true;
    abort();
    pics.forEach(stopVid);
    transform?.p?.stop();
    clearInterval(tick); clearTimeout(flashT);
    document.removeEventListener('visibilitychange', onVis);
    fadeDrone(.3);
    setTimeout(() => ac?.close().catch(() => {}), 500);
  }

  scheduleFlash();
  // 先把开头、结尾和头几句暗示语的配音载进来
  if (ac) { introList().forEach(n => load(vkey(n))); outroList.forEach(n => load(vkey(n))); queue = shuffle(pool.slice()); queue.slice(0, 3).forEach(a => load(`aff_${o.lang}_${a.id}`)); }
  if (o.paused()) { paused = true; bPause.textContent = '继续'; box.classList.add('paused'); caption('暂停中', '按「继续」接着播', 'idle'); }
  else {
    bPause.textContent = '暂停';
    // 手机要先有一下点按才能出声：没被允许就先等一下点按
    if (ac && ac.state === 'suspended') {
      caption(o.lang === 'en' ? 'Tap to begin' : '点一下开始', '', 'idle');
      box.addEventListener('click', () => { ac.resume().catch(() => {}).then(restart); }, { once: true });
    } else restart();
  }
  return stop;
}
