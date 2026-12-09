import * as Vt from './vault.js';
import * as E from './engine.js';
import { openGame } from './minigame.js';
import { openHypno } from './hypno.js';
import { openReader } from './reader.js';
import { openPlayer } from './player.js';

const APP_VER = '1.3.19';
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const app = () => $('#app');

let screen = 'boot';
let tab = 'home';
let more = 'menu';
let classFilter = 'mine';
let monthFilter = 'all';
let advFilter = 'mine';
let showGrad = false;
let openKids = new Set();     // 展开的细则
let sheets = [];
let sel = new Map();          // 一起开始：key|vk → view
let showModMatch = false;
let hiddenAt = 0;
let saveTimer = null;
let imgIdx = {};
const imgUrls = new Map();
let audIdx = {};               // 暗示语配音：aff_zh_<id>／aff_en_<id> → MIME
let novIdx = null;             // 小说包的书目 { version, books:[{id,title,sub,chapters:[{k,no,title,han}]}] }；正文在 nov:nov_<书>_<章>
let readerStop = null;
let filmIdx = { films: {}, have: {} };          // 片库：{ films:{<片>: {id,title,sub,segs,dur}}, have:{<片>: [段号]} }；每段在 flm:flm_<片>_<序>
let player = null;             // 正在放的片（openPlayer 回的控制），全屏层 #player
const audUrls = new Map();
let voiceEl = null, voiceSeq = 0;
let gameStop = null;
let wake = null;
let scrollMem = {};

// ———————————————— 更新 ————————————————

let updReady = false;         // 新版程序已下载，重新载入就生效

async function checkUpdate() {
  let ver = '';
  try { ver = (await (await fetch('sw.js?t=' + Date.now(), { cache: 'no-store' })).text()).match(/pb-([\d.]+)/)?.[1] || ''; } catch {}
  if (!ver) return toast('连不上网，没法检查');
  if (ver === APP_VER && !updReady) return toast('已经是最新版 ' + APP_VER);
  applyUpdate(ver);
}

async function applyUpdate(ver = '') {
  toast('正在更新' + (ver ? '到 ' + ver : '') + '…', 6000);
  await save(true);
  const reg = await navigator.serviceWorker?.getRegistration();
  if (!reg) return location.reload();
  navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true });
  try { await reg.update(); } catch {}
  // 新程序在装：等它接管再重载；已装好（或没变）就直接重载
  if (reg.installing || reg.waiting) setTimeout(() => location.reload(), 10000);
  else location.reload();
}

// ———————————————— 存取 ————————————————

function save(now = false) {
  if (!Vt.unlocked() || !E.S) return;
  clearTimeout(saveTimer);
  const go = () => Vt.putJSON('state', E.S).catch(err => toast('存档失败：' + err.message));
  if (now) return go();
  saveTimer = setTimeout(go, 300);
}

async function loadAll() {
  const content = await Vt.getJSON('content');
  imgIdx = (await Vt.getJSON('imgidx')) || {};
  novIdx = await Vt.getJSON('novidx');
  filmIdx = (await Vt.getJSON('filmidx')) || { films: {}, have: {} };
  audIdx = (await Vt.getJSON('audidx')) || {};
  E.useState(await Vt.getJSON('state'));
  E.hooks({ notify });
  if (!content) { screen = 'import'; return; }
  E.loadContent(content);
  E.rollover();
  screen = E.S.onboarded ? 'app' : 'ask';
}

// ———————————————— 提醒 ————————————————

function toast(msg, ms = 2600) {
  document.querySelectorAll('.toast').forEach(o => o.remove());
  const t = document.createElement('div');
  t.className = 'toast'; t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.classList.add('out'), ms);
  setTimeout(() => t.remove(), ms + 400);
}

function beep() {
  if (!E.S.settings.sound) return;
  try {
    const ac = new (window.AudioContext || window.webkitAudioContext)();
    [0, 0.25].forEach(d => {
      const o = ac.createOscillator(), g = ac.createGain();
      o.frequency.value = 988; g.gain.value = 0.2;
      o.connect(g).connect(ac.destination);
      o.start(ac.currentTime + d); o.stop(ac.currentTime + d + 0.15);
    });
  } catch {}
}

async function sysNotify(body, tag) {
  if (!('Notification' in window) || Notification.permission !== 'granted' || !document.hidden) return;
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg) reg.showNotification('进度簿', { body, tag, icon: 'icon-192.png', badge: 'icon-192.png' });
  } catch {}
}

function notify(kind, p) {
  if (kind === 'due') { beep(); vib([300, 150, 300]); toast('计时到了：' + p.short); sysNotify('计时到了', p.rid); }
  if (kind === 'over') { vib(200); toast('已超时：' + p.short); sysNotify('已超时', p.rid); }
  if (kind === 'pun' && p?.length) toast('领到惩罚：' + p.map(e => e.name).join('、'));
}
const vib = p => { if (E.S.settings.vibrate && navigator.vibrate) navigator.vibrate(p); };

// ———————————————— 对话框 ————————————————

function dialog({ title = '', html = '', fields = [], buttons = [{ label: '确定', value: true, cls: 'primary' }, { label: '取消', value: false }] }) {
  return new Promise(res => {
    const d = document.createElement('div');
    d.className = 'modal';
    d.innerHTML = `<div class="modal-box">
      ${title ? `<h3>${esc(title)}</h3>` : ''}
      ${html ? `<div class="modal-body">${html}</div>` : ''}
      ${fields.map((f, i) => `<label class="field"><span>${esc(f.label)}</span>
        <input data-i="${i}" type="${f.type || 'text'}" value="${esc(f.value || '')}" ${f.inputmode ? `inputmode="${f.inputmode}"` : ''} autocomplete="off" placeholder="${esc(f.placeholder || '')}"></label>`).join('')}
      <div class="row end">${buttons.map((b, i) => `<button class="btn ${b.cls || ''}" data-b="${i}">${esc(b.label)}</button>`).join('')}</div>
    </div>`;
    document.body.appendChild(d);
    const ins = [...d.querySelectorAll('input')];
    ins[0]?.focus();
    const done = i => { const data = ins.map(x => x.value); d.remove(); res({ value: buttons[i].value, data }); };
    d.querySelectorAll('[data-b]').forEach(b => b.onclick = () => done(+b.dataset.b));
    ins.forEach(x => x.onkeydown = e => { if (e.key === 'Enter') done(0); });
  });
}
const confirmBox = async (msg, ok = '确定', cls = 'primary') => (await dialog({ html: msg, buttons: [{ label: ok, value: true, cls }, { label: '取消', value: false }] })).value;

// ———————————————— 图片 ————————————————

const pic = (id, cls = 'r34') => `<div class="pic ${cls}" data-img="${esc(id)}">${imgIdx[id] ? '' : `<span>${esc(id)}</span>`}</div>`;

// 图片到了屏幕附近才解密（课堂页一百多张，一次全解太慢）
let imgIO = null;
function hydrateImages(root = document) {
  imgIO ||= new IntersectionObserver(es => {
    for (const e of es) {
      if (!e.isIntersecting) continue;
      imgIO.unobserve(e.target);
      imgUrl(e.target.dataset.img).then(u => { if (u) e.target.innerHTML = `<img src="${u}" alt="">`; });
    }
  }, { rootMargin: '600px 0px' });
  for (const n of root.querySelectorAll('[data-img]')) {
    const id = n.dataset.img;
    if (!imgIdx[id] || n.dataset.done) continue;
    n.dataset.done = '1';
    const u = imgUrls.get(id);
    if (u) n.innerHTML = `<img src="${u}" alt="">`; else imgIO.observe(n);
  }
}
function dropImageUrls() {
  stopVoice();
  for (const u of [...imgUrls.values(), ...audUrls.values()]) URL.revokeObjectURL(u);
  imgUrls.clear(); audUrls.clear();
}

// 播一段配音，播完回 true；没有这段或被打断回 false
async function playVoice(key) {
  stopVoice();
  const my = voiceSeq;
  if (!audIdx[key]) return false;
  let url = audUrls.get(key);
  if (!url) {
    try {
      const b = await Vt.getBytes('aud:' + key);
      if (!b) return false;
      url = URL.createObjectURL(new Blob([b], { type: audIdx[key] }));
      audUrls.set(key, url);
    } catch { return false; }
  }
  if (my !== voiceSeq) return false;
  const a = voiceEl = new Audio(url);
  return new Promise(res => {
    a.onended = () => res(true);
    a.onerror = () => res(false);
    a._res = res;
    a.play().catch(() => res(false));
  });
}
function stopVoice() {
  voiceSeq++;
  if (voiceEl) { voiceEl.pause(); voiceEl._res?.(false); voiceEl = null; }
}

// ———————————————— 画面：锁定／设定／导入 ————————————————

function viewLock() {
  return `<div class="center">
    <div class="logo">${logoSvg()}</div>
    <h2>进度簿</h2>
    <input id="pin" type="password" inputmode="numeric" autocomplete="off" placeholder="PIN">
    <button class="btn primary wide" data-act="unlock">打开</button>
    <p class="muted small" id="pinmsg"></p>
  </div>`;
}

function viewSetup() {
  return `<div class="center">
    <div class="logo">${logoSvg()}</div>
    <h2>设定 PIN</h2>
    <p class="muted small">所有记录与图片都用这个 PIN 加密存在本机。<b>忘了就救不回来</b>，只能清除重来。</p>
    <input id="pin1" type="password" inputmode="numeric" autocomplete="off" placeholder="PIN（至少 4 位）">
    <input id="pin2" type="password" inputmode="numeric" autocomplete="off" placeholder="再输入一次">
    <button class="btn primary wide" data-act="setup">设定</button>
    <p class="muted small" id="pinmsg"></p>
  </div>`;
}

function viewImport() {
  return `<div class="center">
    <h2>导入内容包</h2>
    <p class="muted small">选手机里的 .bin 内容包，再输入打包时设的口令。导入后可以把 .bin 删掉。</p>
    <button class="btn primary wide" data-act="pick">选择文件</button>
    <p class="muted small" id="impmsg"></p>
  </div>`;
}

function viewAsk() {
  const ph = E.C.placeholders;
  return `<div class="page">
    <h2>几个称呼</h2>
    <p class="muted small">会代入任务文字里。之后可在「更多 › 设置」改。</p>
    ${ph.map(p => `<label class="field"><span>${esc(p.label)}${p.ask ? '' : '（可留默认）'}</span>
      <input data-ph="${p.key}" value="${esc(E.S.settings.ph[p.key] || '')}" placeholder="${esc(p.default || '')}"></label>`).join('')}
    <button class="btn primary wide" data-act="askDone">完成</button>
  </div>`;
}

// ———————————————— 主画面 ————————————————

const TABS = [['home', '首页'], ['adv', '学位'], ['month', '月份'], ['class', '课堂'], ['pun', '惩罚'], ['more', '更多']];

function viewApp() {
  const pc = E.S.puns.length;
  let body = '';
  if (tab === 'home') body = viewHome();
  if (tab === 'class') body = viewClasses();
  if (tab === 'month') body = viewMonths();
  if (tab === 'adv') body = viewAdv();
  if (tab === 'pun') body = viewPun();
  if (tab === 'more') body = viewMore();
  return `<header class="top">
      <div><b>${E.S.credits}</b> <span class="muted">学分</span></div>
      <div class="muted small">${E.TIER_LABEL[E.S.tier]}｜${E.dayKey().slice(5)} 周${E.WEEK[E.weekday(E.dayKey())]}</div>
      <button class="icon" data-act="lock" title="上锁">${lockSvg()}</button>
    </header>
    <main id="main" class="page">${body}</main>
    <nav class="tabs">${TABS.map(([k, l]) => `<button class="${tab === k ? 'on' : ''}" data-act="tab" data-k="${k}">${l}${k === 'pun' && pc ? `<i class="dot">${pc}</i>` : ''}${k === 'home' && E.S.runs.length ? `<i class="dot alt">${E.S.runs.length}</i>` : ''}</button>`).join('')}</nav>`;
}

// —— 首页 ——

function viewHome() {
  const S = E.S;
  let out = '';
  if (updReady) out += `<div class="notice" data-act="applyUpd">新版程序已下载，点这里更新（要再输入 PIN）→</div>`;
  const ci = S.checkin.day === E.dayKey(), cc = S.chastity.day === E.dayKey();
  out += `<div class="row gap">
    <button class="btn ${ci ? 'ghost' : ''}" data-act="checkin" data-k="normal" ${ci ? 'disabled' : ''}>${ci ? '已签到' : '签到'}｜${E.checkinStreak('normal')}%</button>
    <button class="btn ${cc ? 'ghost' : ''}" data-act="checkin" data-k="chastity" ${cc ? 'disabled' : ''}>${cc ? '贞操已签' : '贞操签到'}｜${E.checkinStreak('chastity')}%</button>
  </div>`;
  // 待配合
  const pm = E.pendingMods();
  if (pm.length) {
    out += `<div class="banner"><div class="row between"><b>${pm.length} 项待配合</b>
      <button class="btn small" data-act="modMatch">${showModMatch ? '收起' : '能配合的任务'}</button></div>
      ${pm.map(m => `<div class="modline">· ${m.text}<span class="muted small">　来自「${esc(m.from)}」${m.usesLeft > 1 ? '，还剩 ' + m.usesLeft + ' 次' : ''}</span></div>`).join('')}`;
    if (showModMatch) {
      const list = E.startableNow(v => E.matchingMods(v).length > 0);
      out += list.length ? list.map(v => taskCard(v, { compact: true })).join('') : `<p class="muted small">现在没有能配合的任务（先加入课堂，或检查道具）。</p>`;
    }
    out += `</div>`;
  }
  // 进行中
  if (S.runs.length) {
    out += `<h3>进行中</h3>` + S.runs.filter(r => !r.parentRid).map(runCard).join('');
  }
  // 待做惩罚
  for (const c of E.entities('Class').filter(c => E.canGraduate(c.id))) out += `<div class="notice" data-act="ent" data-id="${c.id}">「${E.TIER_LABEL[c.tier || 0]}・${esc(c.name)}」可以结业了 →</div>`;
  const pend = S.puns.filter(p => !p.rid);
  if (pend.length) out += `<div class="notice" data-act="tab" data-k="pun">${pend.length} 项惩罚待做，每项会扣完成任务时的学分 →</div>`;
  // 可开始
  // 做过的（课堂／课程／学位）不再自动列出：要重复当练习，去该课堂里找（用户 2026-11-23）；月份课从本月排起
  const list = E.startableNow(v => !v.parentId && !(['Class', 'Course', 'Degree'].includes(v.entType) && E.doneEver(v.key)))
    .sort((a, b) => (monthOf(a.e) ? monthRank(a.e) : -1) - (monthOf(b.e) ? monthRank(b.e) : -1));
  out += `<h3>现在可以开始 <span class="muted small">${list.length} 项</span></h3>`;
  if (!list.length) out += `<p class="muted">没有。去「课堂」加入课堂。</p>`;
  else {
    out += `<p class="muted small">勾选多项可一起开始；会互相冲突的会自动变灰。</p>`;
    out += list.map(v => taskCard(v, { selectable: true, compact: true })).join('');
  }
  if (sel.size) out += `<div class="floatbar"><button class="btn primary wide" data-act="startSel">一起开始（${sel.size}）</button><button class="btn ghost" data-act="clearSel">清除</button></div>`;
  return out;
}

function selConflicts(v) {
  const extra = [...sel.values()].filter(x => x.key !== v.key).map(x => ({ short: E.stripTags(E.renderView(x).title || E.renderView(x).text).slice(0, 16), parts: x.parts, activity: x.activity, isParallel: x.isParallel, eid: x.eid }));
  return E.conflicts(v, extra);
}

// —— 任务卡 ——

// 标签、需要的道具、时长学分等，任务卡和进行中卡的「任务细则」共用
function taskBits(v, R) {
  const cr = E.creditsFor(v).final;
  const cost = E.startCost(v);
  const d = E.S.done[v.key];
  const tags = [];
  if (v.isExam) tags.push('<i class="pill warn">考试</i>');
  tags.push(`<i class="pill">${E.TYPE_LABEL[v.type] || v.type}</i>`);
  if (v.type !== 'MODIFIER_TASK') tags.push(`<i class="pill ${v.activity === 'active' ? 'act' : 'pas'}">${v.activity === 'active' ? '主动' : '被动'}</i>`);
  if (v.isParallel) tags.push('<i class="pill">可并行</i>');
  for (const p of v.parts) tags.push(`<i class="pill part">${esc(p)}</i>`);
  const meta = [];
  if (R.durSec && v.type !== 'COMPOSITE_TASK') meta.push((v.type === 'TIMED_TASK' ? '限时 ' : '') + E.fmtDur(R.durSec));
  if (R.mult !== 1) meta.push('难度 ×' + R.mult);
  if (cr) meta.push('+' + cr + ' 学分');
  if (cost) meta.push('费用 ' + cost);
  if (d?.count) meta.push('已完成 ' + d.count + ' 次');
  if (d?.practice) meta.push('练习 ' + d.practice + ' 次');
  const reqs = (v.requiredItems || []).map(E.reqText).filter(Boolean);
  const rs = v.requiredStats;
  if (rs && !Array.isArray(rs)) for (const [k, n] of Object.entries(rs)) reqs.push((E.C.stats[k] || k) + ' ≥ ' + n);
  if (Array.isArray(rs)) for (const r of rs) if (r.anyStatMin) reqs.push('任一服装数值 ≥ ' + r.anyStatMin);
  return { tags, meta, reqs };
}

// 实体小标：小图＋名称＋所属课程／学位，点了开详情
function entTag(eid, extra = '') {
  const e = E.C.ent[eid];
  if (!e) return `<div class="muted small">${esc(eid)}${extra}</div>`;
  let sub = E.ENT_LABEL[e.type] || '';
  if (e.type === 'Class') { const c = ownerOf(eid, 'Course'); sub = E.TIER_LABEL[e.tier || 0] + (c ? '・' + c.name : ''); }
  else if (e.type === 'Course') { const g = ownerOf(eid, 'Degree'); if (g) sub += '・' + g.name; }
  return `<div class="etag" data-act="ent" data-id="${eid}">${pic(eid, 'r34 mini')}<div class="grow"><b>${esc(e.name)}</b><div class="muted small">${esc(sub)}${extra}</div></div><span class="muted">›</span></div>`;
}

function ownerOf(id, type) {
  const f = type === 'Course' ? E.courseClasses : E.degreeCourses;
  const all = E.entities(type).filter(x => f(x.id).includes(id));
  return all.find(x => E.isMember(x.id)) || all[0];
}

function taskCard(v, o = {}) {
  const R = E.renderView(v);
  const chk = E.check(v);
  const run = E.runOf(v.key);
  const selKey = v.key + '|' + v.vk;
  const selOn = sel.has(selKey);
  const selBlock = o.selectable && !selOn && sel.size ? selConflicts(v) : [];
  const { tags, meta, reqs } = taskBits(v, R);
  const mm = !run && chk.ok ? E.matchingMods(v) : [];
  const head = o.showEnt !== false && o.compact ? entTag(v.eid) : '';
  let btn = '';
  if (chk.unsupported) btn = `<span class="muted small">此版本不支持</span>${!E.doneToday(v.key) && E.isMember(v.eid) ? ` <button class="btn small ghost" data-act="skipU" data-e="${v.eid}" data-t="${v.tid}">跳过</button>` : ''}`;
  else if (run) btn = `<span class="pill act">进行中</span>`;
  else if (chk.ok) btn = `<button class="btn small primary" data-act="start" data-e="${v.eid}" data-t="${v.tid}" data-v="${v.vk}">开始</button>`;
  const prac = !run && !chk.ok && !chk.unsupported && E.canPractice(v);
  if (prac) btn = `<button class="btn small ghost" data-act="practice" data-e="${v.eid}" data-t="${v.tid}" data-v="${v.vk}">练习</button>`;
  const why = !chk.ok && !run && !chk.unsupported ? chk.why.concat(prac ? ['可以重复练习：不加学分、不抽惩罚'] : []) : chk.why.filter(w => w.startsWith('提示·'));
  return `<div class="card task ${o.selectable && selBlock.length ? 'dim' : ''}">
    ${head}
    <div class="row between top-al">
      <div class="tags">${o.selectable && chk.ok ? `<input type="checkbox" class="sel" data-sel="${esc(selKey)}" data-e="${v.eid}" data-t="${v.tid}" data-v="${v.vk}" ${selOn ? 'checked' : ''} ${selBlock.length ? 'disabled' : ''}>` : ''}${tags.join('')}</div>
      <div>${btn}</div>
    </div>
    ${R.title ? `<div class="ttl">${R.title}</div>` : ''}
    <div class="txt">${R.text}</div>
    ${R.comment ? `<div class="muted small">${R.comment}</div>` : ''}
    ${reqs.length ? `<div class="req">需要：${reqs.map(esc).join('；')}</div>` : ''}
    ${meta.length ? `<div class="muted small">${meta.join('｜')}</div>` : ''}
    ${v.variants.length > 1 ? `<div class="chips">${v.variants.map(k => `<button class="chip ${k === v.vk ? 'on' : ''}" data-act="variant" data-k="${k}">${E.variantLabel(k)}</button>`).join('')}</div>` : ''}
    ${mm.length ? `<div class="hint">会一并执行：${mm.map(m => m.text).join('；')}</div>` : ''}
    ${why.length ? `<div class="why">${why.map(w => esc(w.replace('提示·', '提示：'))).join('<br>')}</div>` : ''}
    ${selBlock.length ? `<div class="why">${selBlock.map(esc).join('<br>')}</div>` : ''}
  </div>`;
}

function fold(key, label, inner) {
  const on = openKids.has(key);
  return `<button class="fold" data-act="fold" data-k="${esc(key)}">${on ? '▾' : '▸'} ${label}</button>${on ? inner() : ''}`;
}

// —— 进行中卡 ——

function runCard(r) {
  const V = E.view(r.eid, r.tid, r.vk);
  const rem = E.remaining(r);
  const f = E.canFinish(r);
  const mods = E.S.mods.filter(m => r.mods.includes(m.mid));
  const own = E.S.mods.filter(m => m.srcRid === r.rid);
  let timer = '';
  if (r.type === 'DURATION_TASK' && r.durSec) timer = `<div class="timer ${rem <= 0 ? 'due' : ''}" data-timer="${r.rid}">${rem > 0 ? E.fmtClock(rem) : '时间到'}</div>`;
  else if (r.limitSec) timer = `<div class="timer ${rem < 0 ? 'due' : ''}" data-timer="${r.rid}">${E.fmtClock(rem)}</div><div class="muted small">剩余时限</div>`;
  else if (r.type !== 'MODIFIER_TASK') timer = `<div class="timer soft" data-elapsed="${r.rid}">${E.fmtClock(E.elapsed(r))}</div>`;
  const many = (r.count || []).length > 1;
  const counter = (r.count || []).map((c, i) => `<div class="counter">
      <button class="cnt-tap ${c.done >= c.need ? 'full' : ''}" data-act="cnt" data-r="${r.rid}" data-i="${i}">${many && c.label ? esc(c.label) + ' ' : ''}<b data-cnt="${r.rid}_${i}">${c.done}</b>／${c.need} ${c.unit}<i>${c.done >= c.need ? '够数了' : '做一' + c.unit + '点一下'}</i></button>
      <button class="btn ghost" data-act="cntDown" data-r="${r.rid}" data-i="${i}">−1</button>
    </div>`).join('');
  let kids = '';
  if (r.type === 'COMPOSITE_TASK' && V) {
    // 细则多时只摊开眼前要做的：进行中的＋下一步（按顺序）或前两项；做完的、后面的收起来
    const all = E.childTasks(r.eid, r.tid).map(k => ({ k, kv: E.view(r.eid, k.id) }));
    const done = all.filter(x => (r.kidsDone || []).includes(x.k.id));
    const todo = all.filter(x => !done.includes(x));
    const running = todo.filter(x => E.runOf(x.kv.key));
    const rest = todo.filter(x => !running.includes(x));
    const front = running.concat(r.sequential ? (running.length ? [] : rest.slice(0, 1)) : rest.slice(0, Math.max(0, 2 - running.length)));
    const later = rest.filter(x => !front.includes(x));
    const card = x => E.runOf(x.kv.key) ? runCard(E.runOf(x.kv.key)) : taskCard(x.kv, { compact: false, showEnt: false });
    kids = `<div class="kids">
      ${done.length ? fold('d' + r.rid, `已完成 ${done.length}／${all.length} 步`, () => done.map(x => `<div class="kid done">✓ ${E.stripTags(E.renderView(x.kv).text).slice(0, 40)}</div>`).join('')) : ''}
      ${front.map(card).join('')}
      ${later.length ? fold('l' + r.rid, `${r.sequential ? '后面' : '其余'}还有 ${later.length} 项`, () => later.map(card).join('')) : ''}
    </div>`;
    if (r.stepWindow && (r.kidsDone || []).length) {
      const left = r.stepWindow - (Date.now() - r.lastStepAt) / 1000;
      if (!E.S.runs.some(k => k.parentRid === r.rid)) kids = `<div class="why">下一步要在 ${E.fmtClock(left)} 内开始</div>` + kids;
    }
  }
  const btns = [];
  if (r.game && !r.gameDone) btns.push(`<button class="btn primary" data-act="game" data-r="${r.rid}">${r.type === 'METRONOME_MINIGAME_TASK' ? '打开节拍器' : '开始'}</button>`);
  const hy = r.hypno || E.hypnoOf(r);
  if (hy && E.C.hypno) btns.push(`<button class="btn primary" data-act="hypno" data-r="${r.rid}">${hy.video ? '播放催眠视频' : '播放催眠音频'}</button>`);
  if (E.pornOf(r) && filmSegs().length) btns.push(`<button class="btn primary" data-act="pornTask" data-r="${r.rid}">播放影片</button>`);
  if (f.ok) btns.push(`<button class="btn primary" data-act="done" data-r="${r.rid}">完成</button>`);
  if (r.type === 'DURATION_TASK' || r.type === 'COMPOSITE_TASK') btns.push(r.pausedAt ? `<button class="btn" data-act="resume" data-r="${r.rid}">继续</button>` : `<button class="btn ghost" data-act="pause" data-r="${r.rid}">暂停</button>`);
  btns.push(`<button class="btn ghost" data-act="runMenu" data-r="${r.rid}">⋯</button>`);
  const extra = `${r.practice ? '・练习（不加学分）' : ''}${r.isExam ? '・考试' : ''}・${E.TYPE_LABEL[r.type] || ''}${r.pausedAt ? '・暂停中' : ''}`;
  return `<div class="card run ${r.pausedAt ? 'paused' : ''}">
    ${r.parentRid ? `<div class="muted small">${esc(E.C.ent[r.eid]?.name || r.eid)}${extra}</div>` : entTag(r.eid, extra)}
    <div class="tap" data-act="fold" data-k="i${r.rid}">
      ${r.title ? `<div class="ttl">${r.title}</div>` : ''}
      <div class="txt">${r.text}</div>
    </div>
    ${V ? fold('i' + r.rid, '任务细则', () => runInfo(r, V)) : ''}
    ${mods.length ? `<div class="hint">一并执行：${mods.map(m => m.text).join('；')}</div>` : ''}
    ${own.length ? `<div class="hint alt">等下一个任务配合：${own.map(m => m.text).join('；')}</div>` : ''}
    ${timer}
    ${counter}
    ${!f.ok && r.type !== 'MODIFIER_TASK' && r.type !== 'COMPOSITE_TASK' && !(r.game && !r.gameDone) ? `<div class="muted small">${f.why}</div>` : ''}
    <div class="row gap wrap">${btns.join('')}</div>
    ${kids}
  </div>`;
}

function runInfo(r, V) {
  const { tags, meta, reqs } = taskBits(V, E.renderView(V));
  meta.push('开始于 ' + new Date(r.startedAt).toLocaleString([], { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }));
  return `<div class="info">
    <div class="tags">${tags.join('')}</div>
    ${r.comment ? `<div class="muted small">${r.comment}</div>` : ''}
    ${reqs.length ? `<div class="req">需要：${reqs.map(esc).join('；')}</div>` : ''}
    <div class="muted small">${meta.join('｜')}</div>
  </div>`;
}

// —— 拼图格（课堂、课程、学位、社团） ——
// 用户（2026-11-09）：「显示课程的时候可以换成拼图式的吗？我不要列表式的」→ 封面大图排成格子，名称压在图上，说明点开看

const grid = tiles => `<div class="grid">${tiles.join('')}</div>`;

function statusPill(id) {
  if (E.graduated(id)) return `<i class="pill ok">已结业 ${E.S.enrolled[id].grade || ''}</i>`;
  if (E.isMember(id)) return `<i class="pill act">${E.C.ent[id].type === 'Degree' ? '在读' : '已加入'}</i>`;
  return '';
}

function tile(id, { badge = statusPill(id), sub = '', extra = '', dim = false } = {}) {
  const e = E.C.ent[id];
  return `<div class="tile ${dim ? 'dim' : ''}" data-act="ent" data-id="${id}">
    ${pic(id, 'r34')}
    ${badge ? `<div class="tbadge">${badge}</div>` : ''}
    <div class="tcap"><b>${esc(e.name)}</b>${sub ? `<div class="tsub">${esc(sub)}</div>` : ''}${extra}</div>
  </div>`;
}

// 课堂格；withTier＝写出程度（课堂页按程度分组时不写）
function classTile(e, withTier = true) {
  const bits = [];
  if (withTier) bits.push(E.TIER_LABEL[e.tier || 0]);
  const ds = (e.days || []).filter(d => E.WEEK[d]);
  if (ds.length) bits.push('周' + ds.map(d => E.WEEK[d]).join(''));
  if (E.isMember(e.id)) { const g = E.gradeInfo(e.id); bits.push(g.done + '／' + g.total); }
  const now = monthOf(e) && monthOf(e) === new Date().getMonth() + 1;  // 只是提示，哪个月都能加入
  return tile(e.id, { badge: (now ? '<i class="pill warn">本月</i>' : '') + statusPill(e.id),
    sub: bits.join('｜'), dim: !E.isMember(e.id) && !E.graduated(e.id) && !E.tierOk(e.id) });
}
// 月份课：自制课程带 month，原站 Locktober 算十月；排序时从本月起往后数
const monthOf = e => e.month || (/^CLASS_LOCKTOBER_/.test(e.id) ? 10 : 0);
const monthRank = e => { const m = monthOf(e); return m ? (m - 1 - new Date().getMonth() + 12) % 12 : 99; };

// 课程格：底下一排「初中高专考」看进度（绿＝结业、蓝＝在读）
function courseTile(cid) {
  const steps = E.courseClasses(cid).map(k => `<i class="${E.graduated(k) ? 'ok' : E.isMember(k) ? 'act' : ''}">${E.TIER_LABEL[E.C.ent[k].tier || 0][0]}</i>`).join('');
  const canExam = E.isMember(cid) && !E.examLock(cid);
  const badge = canExam ? `<i class="pill warn">可考试</i>` : statusPill(cid);
  return tile(cid, { badge, extra: `<div class="tsteps">${steps}<i class="${E.graduated(cid) ? 'ok' : canExam ? 'warn' : ''}">考</i></div>` });
}

function filterEnts(list, f) {
  if (f === 'mine') return list.filter(e => E.isMember(e.id));
  if (f === 'open') return list.filter(e => !E.isMember(e.id) && !E.graduated(e.id) && E.tierOk(e.id) && E.prereqOk(e.id));
  if (f === 'done') return list.filter(e => E.graduated(e.id));
  return list;
}
const filterChips = (cur, act) => `<div class="chips">${[['mine', '我的'], ['open', '可加入'], ['done', '已结业'], ['all', '全部']].map(([k, l]) => `<button class="chip ${cur === k ? 'on' : ''}" data-act="${act}" data-k="${k}">${l}</button>`).join('')}</div>`;

function viewClasses() {
  const next = E.S.tier + 1;
  let out = '';
  if (next <= 4) out += `<div class="row between card"><span>已解锁到 <b>${E.TIER_LABEL[E.S.tier]}</b></span><button class="btn small" data-act="unlockTier">解锁${E.TIER_LABEL[next]}（${E.C.rules.tierUnlockCost[next]}）</button></div>`;
  out += filterChips(classFilter, 'cf');
  const list = filterEnts(E.entities('Class').filter(e => !monthOf(e)), classFilter).sort((a, b) => (a.tier || 0) - (b.tier || 0) || monthRank(a) - monthRank(b) || a.id.localeCompare(b.id));
  if (!list.length) return out + `<p class="muted">没有。${classFilter === 'mine' ? '点「可加入」挑课堂。' : ''}</p>`;
  for (const t of [...new Set(list.map(e => e.tier || 0))]) {
    const ls = list.filter(e => (e.tier || 0) === t);
    out += `<h3>${E.TIER_LABEL[t]} <span class="muted small">${ls.length}</span></h3>` + grid(ls.map(e => classTile(e, false)));
  }
  return out;
}

// —— 月份课：独立一栏（用户 2026-11-14「月份课程能另外一个栏吗？就像学位一样」），从本月排起，每月主课在前、两门副课在后
const MONTH_CN = ['', '一月', '二月', '三月', '四月', '五月', '六月', '七月', '八月', '九月', '十月', '十一月', '十二月'];
const isMainMonth = e => /^CLASS_[A-Z]+$/.test(e.id) || e.id === 'CLASS_LOCKTOBER_CHASTITY';

function viewMonths() {
  let out = filterChips(monthFilter, 'mf');
  const list = filterEnts(E.entities('Class').filter(e => monthOf(e)), monthFilter)
    .sort((a, b) => monthRank(a) - monthRank(b) || isMainMonth(b) - isMainMonth(a) || a.id.localeCompare(b.id));
  if (!list.length) return out + `<p class="muted">没有。${monthFilter === 'mine' ? '点「全部」挑这个月的课。' : ''}</p>`;
  for (const m of [...new Set(list.map(monthOf))]) {
    const ls = list.filter(e => monthOf(e) === m);
    out += `<h3>${MONTH_CN[m]}</h3>` + grid(ls.map(e => classTile(e, false)));
  }
  return out;
}

function viewAdv() {
  if (showGrad) return viewGrad();
  const g = E.graduationInfo();
  let out = '';
  if (g.ok) out += `<div class="banner"><b>恭喜，可以毕业了！</b><div class="muted small">已完成 ${g.degrees.length} 个学位。</div><button class="btn primary" data-act="gradUni">毕业</button></div>`;
  else if (g.degrees.length) out += `<p class="muted small">已完成 ${g.degrees.length} 个学位；要毕业，先清掉：${g.block.join('、')}。</p>`;
  const last = E.S.graduations.at(-1);
  if (last) out += `<button class="card menu" data-act="gradShow">🎓 已毕业（${new Date(last.at).toLocaleDateString()}）<span>›</span></button>`;
  out += filterChips(advFilter, 'af');
  const list = filterEnts(E.entities('Degree'), advFilter);
  if (!list.length) return out + `<p class="muted">没有。${advFilter === 'mine' ? '点「可加入」挑学位；加入后它的课程和初级课堂会一并加入。' : ''}</p>`;
  // 在读／已结业的学位摊开课程格；其余学位本身排成格子
  const big = list.filter(d => E.isMember(d.id) || E.graduated(d.id));
  const rest = list.filter(d => !big.includes(d));
  out += big.map(degreeCard).join('');
  if (rest.length) out += (big.length ? `<h3>其他学位</h3>` : '') + grid(rest.map(d => tile(d.id, { sub: `课程 ${E.degreeCourses(d.id).length} 门` })));
  return out;
}

function degreeCard(d) {
  const cs = E.degreeCourses(d.id), done = E.graduated(d.id), lock = E.examLock(d.id);
  return `<div class="card">
    <div class="ent" data-act="ent" data-id="${d.id}">
      ${pic(d.id, 'r34 thumb')}
      <div class="grow">
        <div class="row between"><b>${esc(d.name)}</b>${statusPill(d.id)}</div>
        <div class="muted small">课程 ${cs.filter(E.graduated).length}／${cs.length}｜点课程看说明和任务</div>
      </div>
    </div>
    ${grid(cs.map(courseTile))}
    <div class="crow" data-act="ent" data-id="${d.id}"><div class="row between"><b>学位考试</b>${done ? `<i class="pill ok">已完成</i>` : lock ? `<i class="pill">${lock}</i>` : `<i class="pill warn">可考试</i>`}</div></div>
  </div>`;
}

function viewGrad() {
  const g = E.S.graduations.at(-1);
  if (!g) { showGrad = false; return viewAdv(); }
  return `<button class="btn ghost small" data-act="gradClose">‹ 返回</button>
    <div class="center-t"><div style="font-size:3em">🎓</div>
    <h2>恭喜，${esc(E.S.settings.ph.PLAYER_ROLE || '')}毕业了！</h2>
    <p class="muted small">${new Date(g.at).toLocaleString()}</p></div>
    <p>你修完了这些学位：</p>
    ${g.degrees.map(d => `<div class="row between card"><span>${esc(E.C.ent[d.id]?.name || d.id)}</span><i class="pill ok">${d.grade}</i></div>`).join('')}
    <p class="muted small">学位成绩＝课程成绩平均 40%＋学位考试 60%；课程成绩＝四个程度平均 40%＋课程考试 60%。</p>`;
}

// —— 惩罚 ——

function viewPun() {
  const S = E.S;
  let out = '';
  const max = E.maxPunTier();
  out += `<p class="muted small">惩罚上限：${max ? E.PUN_TIER_LABEL[max] : '未开放（解锁中级课堂后才会有惩罚）'}。每项待做惩罚在完成课堂任务时扣学分。</p>`;
  if (!S.puns.length) out += `<p class="muted">没有待做的惩罚。</p>`;
  for (const p of S.puns) {
    const e = E.C.ent[p.ent];
    if (!e) { out += `<div class="card">已不存在的惩罚（${esc(p.ent)}）<button class="btn small" data-act="punDrop" data-p="${p.pid}">移除</button></div>`; continue; }
    const run = p.rid && E.runById(p.rid);
    out += `<div class="card">
      <div class="row between top-al">${entTag(e.id)}<i class="pill warn">${E.PUN_TIER_LABEL[p.tier]}</i></div>
      <div class="muted small">${esc(p.why || '')}</div>
      ${run ? runCard(run) : E.topTasks(e.id).map(t => taskCard(E.view(e.id, t.id), { showEnt: false })).join('')}
      ${run ? '' : `<div class="row gap"><button class="btn small" data-act="punReroll" data-p="${p.pid}">重抽（${E.C.rules.punRerollCost[p.tier - 1]}）</button><button class="btn small ghost" data-act="punAbandon" data-p="${p.pid}">放弃（扣 ${E.C.rules.punAbandonCost[p.tier - 1]}）</button></div>`}
    </div>`;
  }
  if (max) out += `<div class="row gap"><button class="btn ghost" data-act="punSelf">自愿领一项</button></div>`;
  // 惩罚一览：领到之前就能看图和做法
  const all = E.entities('Punishment');
  out += `<h3>惩罚一览 <span class="muted small">${all.length} 项</span></h3><p class="muted small">点开看图和完整做法。领惩罚时从目前上限那一级里抽；灰的是还没开放的等级。</p>`;
  for (const t of [1, 2, 3]) {
    const list = all.filter(e => e.tier === t);
    if (list.length) out += `<div class="card">${fold('pun:' + t, `${E.PUN_TIER_LABEL[t]} ${list.length} 项${t > max ? '（还没开放）' : t === max ? '（目前从这级抽）' : ''}`, () => grid(list.map(e => punTile(e, t > max))))}</div>`;
  }
  return out;
}

// 惩罚格：待做的标「待做」；做法摘要不放格子里，点开看
const punTile = (e, dim) => tile(e.id, { badge: E.S.puns.some(p => p.ent === e.id) ? `<i class="pill warn">待做</i>` : '', dim });

// —— 更多 ——

function viewMore() {
  if (more === 'menu') {
    const items = [['books', '书库'], ['films', '片库'], ['clubs', '社团'], ['items', '物品与服装'], ['inf', '医务室'], ['log', '记录'], ['settings', '设置'], ['data', '备份与内容包']];
    return items.map(([k, l]) => `<button class="card menu" data-act="more" data-k="${k}">${l}<span>›</span></button>`).join('') +
      `<div class="card"><div class="row between"><span>程序版本 <b>${APP_VER}</b></span>${updReady
        ? `<button class="btn small primary" data-act="applyUpd">新版已下载，更新</button>`
        : `<button class="btn small" data-act="checkUpd">检查更新</button>`}</div>
        <div class="muted small">内容包 ${esc(E.C.version || '')}｜更新后要再输入 PIN，进度不受影响</div></div>`;
  }
  const back = `<button class="btn ghost small" data-act="more" data-k="menu">‹ 返回</button>`;
  if (more === 'clubs') return back + viewClubs();
  if (more === 'items') return back + viewItems();
  if (more === 'inf') return back + viewInf();
  if (more === 'log') return back + `<h3>记录</h3>` + E.S.log.slice(0, 300).map(l => `<div class="logline"><span class="muted small">${new Date(l.t).toLocaleString('zh-CN', { hour12: false })}</span> ${esc(l.msg)}</div>`).join('');
  if (more === 'settings') return back + viewSettings();
  if (more === 'data') return back + viewData();
  if (more === 'books') return back + viewBooks();
  if (more === 'films') return back + viewFilms();
  if (more.startsWith('book:')) return `<button class="btn ghost small" data-act="more" data-k="books">‹ 书库</button>` + viewBookToc(more.slice(5));
  return '';
}

function perkText(m) {
  if (m.description) return E.render(m.description, E.applyParams(m.params || {}, 1));
  const out = [];
  for (const f of m.effects || []) {
    if (f.type === 'inventory') out.push((f.operation === 'show' ? '解锁专属物品 ' : '隐藏物品 ') + (f.itemIds || []).length + ' 件');
    if (f.type === 'credits') out.push(f.operation === 'multiply' ? '学分 +' + Math.round(f.value * 100) + '%' : '每任务 +' + f.value + ' 学分');
    if (f.type === 'requirements') out.push('难度 +' + f.value + '%');
    if (f.type === 'audio') out.push('（音频，此版本不播放）');
  }
  if (m.task) out.push('附每日任务');
  return out.join('，') || '福利';
}

function viewClubs() {
  const cs = E.entities('Club');
  const sub = e => { const c = E.S.clubs[e.id]; if (!c) return ''; const ms = Object.keys(e.modifiers || {}); return `福利开 ${ms.filter(m => c.perks?.[m]).length}／${ms.length}`; };
  return `<h3>社团 <span class="muted small">${cs.length}</span></h3><p class="muted small">点开看福利、加入或退出；福利在里面逐项开关。</p>` + grid(cs.map(e => tile(e.id, { sub: sub(e) })));
}

// 社团详情：福利逐项开关，开了的福利带的任务接在底下
function clubBody(id) {
  const e = E.C.ent[id], c = E.S.clubs[id];
  const mods = Object.values(e.modifiers || {});
  if (!mods.length) return '';
  return `<h3>福利</h3>` + mods.map(m => {
    if (!c) return `<div class="modline">· ${perkText(m)}</div>`;
    const ts = c.perks?.[m.id] ? Object.keys(e.tasks || {}).filter(t => e.tasks[t].perkId === m.id).map(t => taskCard(E.view(id, t), { showEnt: false })).join('') : '';
    return `<label class="toggle"><input type="checkbox" data-perk="${id}|${m.id}" ${c.perks?.[m.id] ? 'checked' : ''}><span>${perkText(m)}</span></label>${ts}`;
  }).join('') + (c ? '' : `<p class="muted small">加入后可以逐项开关福利。</p>`);
}

function viewItems() {
  const vis = E.visibility();
  const st = E.outfitStats();
  const top = Math.max(0, ...Object.values(st));
  const rate = 1 + Math.floor(top / E.C.rules.outfitStep) * E.C.rules.outfitRate;
  let out = `<div class="card"><b>目前穿着</b>：${Object.entries(st).map(([k, v]) => `${esc(E.C.stats[k] || k)} ${v}`).join('，') || '无'}<div class="muted small">课堂学分加成 ×${rate}（看最高一项，每 ${E.C.rules.outfitStep} 点 +${E.C.rules.outfitRate * 100}%）</div></div>
    <p class="muted small">勾「有」＝你手上有这件；勾「穿」＝现在穿着／戴着。同一部位只能穿一件，穿上新的会自动换下旧的（化妆、配件、玩具可叠）。</p>`;
  const cl = E.wearClashes();
  if (cl.length) out += `<div class="notice">这几组是同部位、却同时勾了「穿」，取消其中一件：${cl.map(p => p.map(k => esc(E.C.items[k].name)).join('／')).join('；')}</div>`;
  const groups = {};
  for (const it of Object.values(E.C.items)) {
    if (!E.itemVisible(it.id, vis)) continue;
    const loc = (it.location || ['其他'])[0];
    (groups[loc] = groups[loc] || []).push(it);
  }
  for (const [loc, list] of Object.entries(groups)) {
    out += `<h3>${esc(E.C.locations[loc] || loc)}</h3>`;
    out += list.map(it => { const sl = E.slotText(it.id); return `<div class="card item">
      ${pic(it.id, 'r11 thumb')}
      <div class="grow"><b>${esc(it.name)}</b>${sl ? ` <i class="pill">${esc(sl)}</i>` : ''}<div class="muted small">${esc(it.description || '')}</div>
      <div class="muted small">${Object.entries(it.stats || {}).map(([k, v]) => esc(E.C.stats[k] || k) + ' ' + v).join('，')}</div></div>
      <div class="col"><label><input type="checkbox" data-own="${it.id}" ${E.S.owned[it.id] ? 'checked' : ''}>有</label>
      <label><input type="checkbox" data-wear="${it.id}" ${E.S.wearing[it.id] ? 'checked' : ''} ${E.S.owned[it.id] ? '' : 'disabled'}>穿</label></div>
    </div>`; }).join('');
  }
  return out;
}

function viewInf() {
  const I = E.C.infirmary;
  const today = E.dayKey();
  const used = E.S.inf.day === today ? E.S.inf.uses : 0;
  return `<h3>医务室</h3>
    <div class="card"><div>护士今天：<b>${esc(I.moods[E.moodIndex()])}</b></div>
    <div class="muted small">完成任务会让心情变好，失败或放弃会变差。今天还能来 ${Math.max(0, E.C.rules.infirmaryPerDay - used)} 次。</div></div>
    ${I.requests.map(r => `<button class="btn wide" data-act="inf" data-k="${r.id}" ${used >= E.C.rules.infirmaryPerDay ? 'disabled' : ''}>${esc(r.label)}</button>`).join('')}
    <div id="infres"></div>`;
}

function viewSettings() {
  const s = E.S.settings;
  const tg = (k, label, note = '') => `<label class="toggle"><input type="checkbox" data-set="${k}" ${s[k] ? 'checked' : ''}><span>${label}${note ? `<br><span class="muted small">${note}</span>` : ''}</span></label>`;
  const selx = (k, label, opts) => `<label class="field"><span>${label}</span><select data-set="${k}">${opts.map(([v, l]) => `<option value="${v}" ${String(s[k]) === String(v) ? 'selected' : ''}>${l}</option>`).join('')}</select></label>`;
  return `<h3>规则</h3>
    ${selx('mode', '同时进行', [['replica', '复刻版：主动任务一次一个，被动可叠，撞部位就挡'], ['original', '原版：同一门课的非并行任务不能同时做']])}
    ${tg('progressive', '渐进难度', '同一任务每做一次，难度 +20%')}
    <label class="field"><span>手动加难 ×<b id="manualv">${s.manual}</b></span><input type="range" min="1" max="2" step="0.1" value="${s.manual}" data-set="manual"></label>
    ${selx('schedule', '排课', [['free', '自由：哪天都能做'], ['fixed', '固定：课堂任务只在排定的星期能做']])}
    ${tg('strictItems', '道具检查从严', '关掉的话，缺道具只提示、不挡')}
    ${selx('preferVariant', '有多种玩法时默认', [['default_variant', '一般'], ['metronome_variant', '节拍器'], ['beattrack_variant', '节拍轨'], ['affirmations_variant', '暗示语']])}
    <h3>计时</h3>
    ${tg('timer', '持续任务要计时', '关掉就随时可按完成')}
    ${tg('autoComplete', '时间到自动完成')}
    ${tg('pauseLimit', '暂停超过 2 小时算失败')}
    ${selx('dayStartHour', '换日时间', [0, 1, 2, 3, 4, 5, 6].map(h => [h, h + ':00']))}
    ${selx('affLang', '暗示语先用哪种语言', [['zh', '中文'], ['en', 'English']])}
    ${tg('sound', '提示音')}${tg('vibrate', '震动')}${tg('wakeLock', '小游戏时屏幕常亮')}
    <button class="btn wide" data-act="notifPerm">开启系统通知（内容只写“计时到了”）</button>
    <p class="muted small">App 被系统关掉时不会提醒；回到 App 会自动补算。</p>
    <h3>称呼</h3>
    ${E.C.placeholders.map(p => `<label class="field"><span>${esc(p.label)}</span><input data-ph="${p.key}" value="${esc(s.ph[p.key] || '')}" placeholder="${esc(p.default || '')}"></label>`).join('')}
    <h3>隐私</h3>
    ${selx('lockMin', '离开多久后要重新输入 PIN', [[0, '马上'], [1, '1 分钟'], [5, '5 分钟'], [15, '15 分钟'], [60, '1 小时']])}
    <button class="btn wide" data-act="changePin">改 PIN</button>
    <h3>急救</h3>
    <button class="btn wide" data-act="clearRuns">清掉所有进行中（不罚）</button>
    <button class="btn wide" data-act="clearMods">清掉所有待配合条件</button>
    <button class="btn wide danger" data-act="wipe">全部清除（进度、内容、图片）</button>`;
}

function viewData() {
  const n = Object.keys(imgIdx).length;
  return `<h3>备份</h3>
    <p class="muted small">备份文件用你另设的口令加密。换手机或清掉浏览器资料前先备份。</p>
    <button class="btn wide primary" data-act="backup">导出备份</button>
    <h3>导入</h3>
    <p class="muted small">同一个按钮可导入：内容包（pack.bin）、新增包（pack_add_*.bin）、图片包、小说包（novels.bin）、备份，会自动认出种类。影片包（film_*.bin）一片一个，分几个包的要全部导入。导入是累加的，旧图会留着；新增包可一次选多个，照文件名顺序导。</p>
    <button class="btn wide" data-act="pick">选择 .bin 文件</button>
    <p class="muted small" id="impmsg"></p>
    <h3>图片</h3>
    <p>已存 ${n} 张（加密存在 App 里，相册与文件搜索看不到）。</p>
    <p class="muted small">暗示语配音 ${Object.keys(audIdx).length} 段。</p>
    ${n ? `<button class="btn wide ghost" data-act="clearImgs">删除全部图片</button>` : ''}`;
}

// —— 实体详情（叠层） ——

function viewEnt(id) {
  const e = E.C.ent[id];
  if (!e) return '<p>找不到</p>';
  const S = E.S;
  const btns = [];
  if (e.type === 'Punishment') { }
  else if (e.type === 'Club') {
    btns.push(E.isMember(id) ? `<span class="pill ok">已加入</span><button class="btn ghost" data-act="leave" data-id="${id}">退出</button>` : `<button class="btn primary" data-act="join" data-id="${id}">加入</button>`);
  }
  else if (E.isMember(id)) {
    if (e.type === 'Class') btns.push(`<span class="pill ok">${E.classDayOk(id) ? '已出席' : '今天不排课'}</span>`);
    if (E.canGraduate(id)) btns.push(`<button class="btn primary" data-act="graduate" data-id="${id}">结业</button>`);
    const lc = E.leaveCost(id);
    btns.push(`<button class="btn ghost" data-act="leave" data-id="${id}">退出${lc ? '（扣 ' + lc + '）' : ''}</button>`);
    btns.push(`<button class="btn ghost" data-act="resetEnt" data-id="${id}">重置今天</button>`);
  } else if (E.graduated(id)) {
    btns.push(`<span class="pill ok">已结业 ${S.enrolled[id].grade || ''}</span>`);
  } else {
    const inDeg = e.type !== 'Course' || E.entities('Degree').some(d => E.isMember(d.id) && E.degreeCourses(d.id).includes(id));
    const ok = E.tierOk(id) && E.prereqOk(id) && inDeg;
    btns.push(`<button class="btn primary" data-act="join" data-id="${id}" ${ok ? '' : 'disabled'}>加入</button>`);
    if (!E.tierOk(id)) btns.push(`<span class="muted small">要先解锁${E.TIER_LABEL[e.tier]}：到「课堂」页最上面，花 ${E.C.rules.tierUnlockCost[e.tier]} 学分</span>`);
    else if (!E.prereqOk(id)) btns.push(`<span class="muted small">先完成上一个程度</span>`);
    else if (!inDeg) btns.push(`<span class="muted small">先加入包含这门课程的学位</span>`);
  }
  let pre = (e.prerequisites || []).filter(p => E.C.ent[p]);
  let info = '';
  if (e.type === 'Class') {
    const g = E.gradeInfo(id);
    info = `<div class="muted small">${E.TIER_LABEL[e.tier || 0]}｜每任务基础 ${E.va(e.tier)} 学分｜考试 ×${E.C.rules.examMult}${e.days?.some(d => E.WEEK[d]) ? '｜排在周' + e.days.filter(d => E.WEEK[d]).map(d => E.WEEK[d]).join('、') : ''}</div>
      ${E.isMember(id) ? `<div class="muted small">进度 ${g.done}／${g.total}，目前成绩 ${g.grade}。全部做完＝A；或做完考试即可结业。</div>` : ''}`;
  }
  if (e.type === 'Course' || e.type === 'Degree') {
    const lock = E.isMember(id) ? E.examLock(id) : '';
    info = `<div class="muted small">${e.type === 'Course' ? '四个程度都完成、没有惩罚，才能考课程考试' : '全部课程完成，才能考学位考试'}；考试几选一，做完一个即可结业。开始考试要付 ${E.startCost({ entType: e.type })} 学分。</div>
      ${lock ? `<div class="notice">${lock}</div>` : ''}
      ${E.isMember(id) || E.graduated(id) ? `<div class="muted small">目前成绩 ${E.graduated(id) ? S.enrolled[id].grade : E.finalGrade(id)}（下层平均 40%＋考试 60%）</div>` : ''}`;
    pre = e.type === 'Course' ? E.courseClasses(id) : E.degreeCourses(id);
  }
  if (e.type === 'Punishment') info = `<div class="muted small">${E.PUN_TIER_LABEL[e.tier]}惩罚｜领到后重抽 ${E.C.rules.punRerollCost[e.tier - 1]} 学分、放弃扣 ${E.C.rules.punAbandonCost[e.tier - 1]} 学分</div>`;
  if (e.type === 'Club') info = `<div class="muted small">福利 ${Object.keys(e.modifiers || {}).length} 项｜退出不扣学分</div>`;
  if (e.type === 'Class' && E.nextClass(id)) info += `<div class="muted small">下一程度：${esc(E.C.ent[E.nextClass(id)].name)}</div>`;
  // 课程／学位底下的课堂／课程用拼图；课堂的先修仍用小标签
  const sub = (e.type === 'Course' || e.type === 'Degree') && pre.length
    ? `<h3>${e.type === 'Course' ? '课堂' : '课程'}</h3>` + grid(pre.map(p => e.type === 'Course' ? classTile(E.C.ent[p]) : courseTile(p)))
    : '';
  if (e.type === 'Course' || e.type === 'Degree') pre = [];
  const tops = e.type === 'Club' ? [] : E.topTasks(id);
  const tasks = tops.map(t => {
    const v = E.view(id, t.id);
    let html = taskCard(v, { showEnt: false });
    if (v.type === 'COMPOSITE_TASK') {
      const kids = E.childTasks(id, t.id);
      const nd = kids.filter(k => E.S.done[id + ':' + k.id]?.count).length;
      html += `<div class="kids">${fold(id + ':' + t.id, `细则 ${kids.length} 项${nd ? `（做过 ${nd}）` : ''}`, () => kids.map(k => taskCard(E.view(id, k.id), { showEnt: false })).join(''))}</div>`;
    }
    return html;
  }).join('');
  return `<div class="ent-head">${pic(id, 'r34 hero')}
      <div class="grow"><h2>${esc(e.name)}</h2>
      <div class="muted small">${E.ENT_LABEL[e.type]}${(e.tags || []).length ? '｜' + e.tags.map(t => esc(E.C.tags[t] || t)).join('、') : ''}</div>
      ${info}</div></div>
    <p>${esc(e.description || '')}</p>
    ${pre.length ? `<div class="small">${e.type === 'Class' ? '先修' : e.type === 'Course' ? '课堂' : '课程'}：${pre.map(p => `<button class="pill ${E.graduated(p) ? 'ok' : E.isMember(p) ? 'act' : ''}" data-act="ent" data-id="${p}">${esc(E.C.ent[p].name)}${E.C.ent[p].type === 'Class' ? '（' + E.TIER_LABEL[E.C.ent[p].tier || 0] + '）' : ''}</button>`).join(' ')}</div>` : ''}
    <div class="row gap wrap">${btns.join('')}</div>
    ${sub}
    ${e.type === 'Club' ? clubBody(id) : `<h3>任务</h3>${tasks || '<p class="muted">没有任务</p>'}`}`;
}

// ———————————————— 绘制 ————————————————

function render() {
  const m = $('#main');
  if (m) scrollMem[tab + more] = m.scrollTop;
  let html = '';
  if (screen === 'lock') html = viewLock();
  else if (screen === 'setup') html = viewSetup();
  else if (screen === 'import') html = viewImport();
  else if (screen === 'ask') html = viewAsk();
  else if (screen === 'app') html = viewApp();
  app().innerHTML = html;
  app().className = screen === 'app' ? 'shell' : '';
  const m2 = $('#main');
  if (m2) m2.scrollTop = scrollMem[tab + more] || 0;
  imgIO?.disconnect();
  renderSheet();
  hydrateImages();
  const pin = $('#pin') || $('#pin1');
  if (pin) pin.focus();
}

function renderSheet() {
  let sh = $('#sheet');
  if (!sheets.length || screen !== 'app') { if (sh) sh.remove(); return; }
  if (!sh) { sh = document.createElement('div'); sh.id = 'sheet'; document.body.appendChild(sh); }
  const top = sheets[sheets.length - 1];
  const keep = sh.querySelector('.sheet-body')?.scrollTop || 0;
  sh.innerHTML = `<div class="sheet-bar"><button class="btn ghost small" data-act="back">‹ 返回</button><span class="muted small">${sheets.length > 1 ? sheets.length + ' 层' : ''}</span><span>${E.S.credits} 学分</span></div>
    <div class="sheet-body">${top.kind === 'ent' ? viewEnt(top.id) : ''}</div>`;
  sh.querySelector('.sheet-body').scrollTop = keep;
  hydrateImages(sh);
}

function openSheet(s) { sheets.push(s); history.pushState({ sh: sheets.length }, ''); renderSheet(); }
window.addEventListener('popstate', () => {
  if ($('#zoom')) { $('#zoom').remove(); if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); return; }
  if ($('#reader')) { closeReader(); return; }
  if ($('#player')) { closePlayer(); return; }
  if ($('#game')) { closeGame(); return; }
  if (sheets.length) { sheets.pop(); renderSheet(); }
});

// ———————————————— 书库（小说） ————————————————

const bookOf = id => novIdx?.books.find(b => b.id === id);
const readOf = id => (E.S.read = E.S.read || {})[id] || (E.S.read[id] = { last: null, chs: {} });
const wan = n => (n / 10000).toFixed(1) + ' 万字';

function viewBooks() {
  if (!novIdx?.books?.length) return `<h3>书库</h3><p class="muted">还没导入小说包。在电脑上打 <b>novels.bin</b>，到「备份与内容包」导入。</p>`;
  return `<h3>书库</h3>` + novIdx.books.map(b => {
    const rd = readOf(b.id), all = b.chapters.reduce((s, c) => s + c.han, 0);
    const readHan = b.chapters.reduce((s, c) => s + c.han * Math.min(1, rd.chs[c.k] || 0), 0);
    const cur = b.chapters.find(c => c.k === rd.last);
    return `<div class="card book">
      <div class="row between top-al"><div class="grow"><b>${esc(b.title)}</b><div class="muted small">${esc(b.sub)}・${b.chapters.length} 章・约 ${wan(all)}</div></div></div>
      <div class="bar"><i style="width:${all ? (readHan / all * 100).toFixed(1) : 0}%"></i></div>
      <div class="muted small">${cur ? `读到 ${esc(cur.no)}「${esc(cur.title)}」${Math.round((rd.chs[cur.k] || 0) * 100)}%` : '还没开始读'}</div>
      <div class="row end" style="margin-top:8px"><button class="btn small ghost" data-act="more" data-k="book:${b.id}">目录</button>
        <button class="btn small primary" data-act="readBook" data-b="${b.id}">${cur ? '继续读' : '从头读'}</button></div>
    </div>`;
  }).join('');
}

function viewBookToc(id) {
  const b = bookOf(id);
  if (!b) return `<p class="muted">没有这本书。</p>`;
  const rd = readOf(id);
  return `<h3>${esc(b.title)} <span class="muted small">${b.chapters.length} 章</span></h3>` + b.chapters.map(c => {
    const p = rd.chs[c.k] || 0;
    return `<button class="chrow ${rd.last === c.k ? 'cur' : ''}" data-act="readBook" data-b="${id}" data-k="${esc(c.k)}"><span class="no">${esc(c.no)}</span><span class="t">${esc(c.title)}</span><span class="c">${(c.han / 1000).toFixed(1)}k${p >= 0.98 ? '・读完' : p > 0 ? '・' + Math.round(p * 100) + '%' : ''}</span></button>`;
  }).join('');
}

function openBook(id, k) {
  const b = bookOf(id);
  if (!b || $('#reader')) return;
  const rd = readOf(id);
  k = k || rd.last || b.chapters[0]?.k;
  const p = rd.chs[k] || 0;
  const r = document.createElement('div');
  r.id = 'reader';
  document.body.appendChild(r);
  history.pushState({ reader: 1 }, '');
  const s = E.S.settings;
  readerStop = openReader(r, {
    book: b, k, pos: p >= 0.98 ? 0 : p,
    settings: { fs: s.rdFs || 20, lh: s.rdLh || 1.95, theme: s.rdTheme || '' },
    getText: async ck => { const u = await Vt.getBytes('nov:nov_' + id + '_' + ck); return u ? new TextDecoder().decode(u) : null; },
    progress: ck => rd.chs[ck] || 0,
    onPos: (ck, ratio) => { rd.last = ck; rd.chs[ck] = Math.max(ratio, rd.chs[ck] >= 0.98 ? rd.chs[ck] : 0); save(); },
    onSettings: v => { s.rdFs = v.fs; s.rdLh = v.lh; s.rdTheme = v.theme; save(); },
    onClose: () => closeReader(true)
  });
}

function closeReader(viaUi = false) {
  if (readerStop) readerStop();
  readerStop = null;
  $('#reader')?.remove();
  if (viaUi && history.state?.reader) history.back();
  if (screen === 'app') render();
}

// ———————————————— 片库（影片） ————————————————

const segName = (id, k) => 'flm_' + id + '_' + String(k).padStart(3, '0');
const watchOf = id => (E.S.watch = E.S.watch || {})[id] || (E.S.watch[id] = { t: 0, done: false });
const mins = s => Math.max(1, Math.round(s / 60)) + ' 分钟';
const filmList = () => Object.values(filmIdx?.films || {});
// 任务用：全部已导入的段 [{id, k, dur}]
const filmSegs = () => filmList().flatMap(f => (filmIdx.have[f.id] || []).map(k => ({ id: f.id, k, dur: f.segs[k] })));

function viewFilms() {
  const fs = filmList();
  if (!fs.length) return `<h3>片库</h3><p class="muted">还没导入影片。在电脑上打 <b>film_*.bin</b>，到「备份与内容包」导入。</p>`;
  return `<h3>片库</h3>` + fs.map(f => {
    const w = watchOf(f.id), have = (filmIdx.have[f.id] || []).length, part = have < f.segs.length, mid = w.t > 5 && !w.done;
    return `<div class="card book">
      <div class="row between top-al"><div class="grow"><b>${esc(f.title)}</b><div class="muted small">${esc(f.sub)}・${mins(f.dur)}${part ? `・只导入了 ${have}／${f.segs.length} 段` : ''}</div></div></div>
      <div class="bar"><i style="width:${(w.done ? 100 : w.t / f.dur * 100).toFixed(1)}%"></i></div>
      <div class="muted small">${w.done ? '看完了' : mid ? '看到 ' + Math.floor(w.t / 60) + ' 分 ' + Math.floor(w.t % 60) + ' 秒' : '还没看'}</div>
      <div class="row end gap" style="margin-top:8px"><button class="btn small ghost" data-act="delFilm" data-f="${f.id}">删除</button>
        ${mid ? `<button class="btn small ghost" data-act="playFilm" data-f="${f.id}" data-k="0">从头看</button>` : ''}
        <button class="btn small primary" data-act="playFilm" data-f="${f.id}">${mid ? '继续看' : '播放'}</button></div>
    </div>`;
  }).join('');
}

const filmUrls = new Map();
async function segUrl(id, k) {
  const key = segName(id, k);
  if (filmUrls.has(key)) return filmUrls.get(key);
  try {
    const b = await Vt.getBytes('flm:' + key);
    if (!b) return null;
    const u = URL.createObjectURL(new Blob([b], { type: 'video/mp4' }));
    filmUrls.set(key, u);
    return u;
  } catch { return null; }
}
function dropSeg(id, k) { const key = segName(id, k), u = filmUrls.get(key); if (u) { URL.revokeObjectURL(u); filmUrls.delete(key); } }

async function playerLayer(opts) {
  if ($('#player')) return null;
  const p = document.createElement('div');
  p.id = 'player';
  document.body.appendChild(p);
  history.pushState({ player: 1 }, '');
  p.requestFullscreen?.().catch(() => {});
  if (navigator.wakeLock) { try { wake = await navigator.wakeLock.request('screen'); } catch {} }
  const s = E.S.settings;
  player = openPlayer(p, { muted: !!s.pvMute, onMute: b => { s.pvMute = b; save(); }, onClose: () => closePlayer(true), ...opts });
  return player;
}

function openFilm(id, fromStart) {
  const f = filmIdx.films[id];
  if (!f) return;
  const w = watchOf(id);
  playerLayer({
    film: f, pos: fromStart || w.done ? 0 : w.t,
    seg: k => segUrl(id, k), drop: k => dropSeg(id, k),
    onPos: t => { if (t > 0) { w.t = t; w.done = false; } save(); },
    onEnd: () => { w.t = 0; w.done = true; save(); }
  });
}

// 看片任务：全部已导入的段随机接着放，只有暂停和静音；暂停＝任务暂停，时间到就关
let pornTimer = null;
async function openPornTask(rid) {
  const r = E.runById(rid), all = filmSegs();
  if (!r || !all.length) return;
  const canPause = r.type === 'DURATION_TASK' && r.durSec;
  const pl = await playerLayer({
    film: { id: 'mix', title: '看片', segs: all.map(x => x.dur) },
    shuffle: true, loop: true, bare: true,
    seg: j => segUrl(all[j].id, all[j].k), drop: j => dropSeg(all[j].id, all[j].k),
    onPause: () => { if (canPause) { E.pause(rid); save(); } },
    onResume: () => { if (canPause) { E.resume(rid); save(); } }
  });
  if (!pl) return;
  if (r.pausedAt && canPause) { E.resume(rid); save(); }
  const upd = () => {
    const run = E.runById(rid), ttl = $('#player .pv-ttl');
    if (!run) { closePlayer(true); return; }
    const left = E.remaining(run);
    if (ttl && left != null) ttl.textContent = left > 0 ? '看片・剩 ' + E.fmtClock(left) + (run.pausedAt ? '（暂停）' : '') : '看片・时间到';
    if (left != null && left <= 0 && run.type === 'DURATION_TASK') { closePlayer(true); toast('时间到，可以按「完成」了'); }
  };
  upd();
  pornTimer = setInterval(upd, 1000);
}

function closePlayer(viaUi = false) {
  clearInterval(pornTimer); pornTimer = null;
  if (player) player.stop();
  player = null;
  if (!$('#player')) return;
  $('#player').remove();
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  if (wake) { wake.release().catch(() => {}); wake = null; }
  if (viaUi && history.state?.player) history.back();
  if (screen === 'app') render();
}

function refresh() { save(); render(); }

// ———————————————— 小游戏 ————————————————

async function showGame(rid) {
  const r = E.runById(rid);
  if (!r?.game) return;
  const g = document.createElement('div');
  g.id = 'game';
  document.body.appendChild(g);
  history.pushState({ game: 1 }, '');
  if (E.S.settings.wakeLock && navigator.wakeLock) { try { wake = await navigator.wakeLock.request('screen'); } catch {} }
  gameStop = openGame(r.game, g, {
    sound: E.S.settings.sound, vibrate: E.S.settings.vibrate, commands: E.C.commands,
    affirm: {
      lines: E.C.affirmations || [], lang: E.S.settings.affLang,
      setLang: l => { E.S.settings.affLang = l; save(); },
      voice: (id, l) => playVoice(`aff_${l}_${id}`), stop: stopVoice
    },
    onDone: () => {
      r.gameDone = true;
      closeGame(true);
      finishRun(rid);
    },
    onClose: () => closeGame(true)
  });
}
// 催眠播放器：和小游戏共用 #game 全屏层；屏幕一律常亮
async function imgUrl(id) {
  if (!imgIdx[id]) return null;
  let url = imgUrls.get(id);
  if (!url) {
    try {
      const b = await Vt.getBytes('img:' + id);
      if (!b) return null;
      url = URL.createObjectURL(new Blob([b], { type: imgIdx[id] }));
      imgUrls.set(id, url);
    } catch { return null; }
  }
  return url;
}
async function showHypno(rid) {
  const r = E.runById(rid);
  const hy = r && (r.hypno || E.hypnoOf(r));
  const H = E.C.hypno;
  if (!hy || !H || $('#game')) return;
  const g = document.createElement('div');
  g.id = 'game';
  document.body.appendChild(g);
  history.pushState({ game: 1 }, '');
  if (navigator.wakeLock) { try { wake = await navigator.wakeLock.request('screen'); } catch {} }
  const canPause = r.type === 'DURATION_TASK' && r.durSec;
  // 催眠图名 hyp_<句号><版本>：按开头的句号配到那句暗示语
  const affs = E.C.affirmations || [], byN = new Map(affs.map(a => [a.n, a.id]));
  const allImgs = Object.keys(imgIdx).filter(k => k.startsWith('hyp_')), imgs = {};
  for (const k of allImgs) { const id = byN.get(parseInt(k.slice(4))); if (id) (imgs[id] ||= []).push(k); }
  // 图生视频 hypm_<句号><版本>：和图同名，有视频的图就放视频
  const vids = new Set(allImgs.filter(k => imgIdx['hypm_' + k.slice(4)]));
  // 长视频片段 hypc_<片段名>（T1…T9 变身、A<k>in／loop／out 动作）
  const chain = new Set(Object.keys(imgIdx).filter(k => k.startsWith('hypc_')).map(k => k.slice(5)));
  // 还没配到图的句子（如第 83 句）先不念，等图补进包里自动加入；包里完全没催眠图时照旧全念
  const lines = allImgs.length ? affs.filter(a => imgs[a.id]) : affs;
  gameStop = openHypno(g, {
    lines, imgs, allImgs, vids, chain, voice: H.voice || [],
    tags: r.tags || [], video: hy.video, punish: hy.punish, open: hy.open, sec: hy.sec,
    lang: E.S.settings.affLang || 'zh', setLang: l => { E.S.settings.affLang = l; save(); },
    rem: () => E.runById(rid) ? E.remaining(r) : 0,
    elapsed: () => E.elapsed(r),
    paused: () => !!r.pausedAt,
    pause: () => { if (canPause) { E.pause(rid); refresh(); } },
    resume: () => { if (canPause) { E.resume(rid); refresh(); } },
    audio: async key => {
      if (!audIdx[key]) return null;
      try { const b = await Vt.getBytes('aud:' + key); return b ? b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) : null; } catch { return null; }
    },
    image: imgUrl,
    movie: k => imgUrl('hypm_' + k.slice(4)),
    clip: k => imgUrl('hypc_' + k),
    onDone: () => { closeGame(true); finishRun(rid); },
    onClose: () => closeGame(true)
  });
}
function closeGame(viaUi = false) {
  if (gameStop) gameStop();
  gameStop = null;
  $('#game')?.remove();
  if (wake) { wake.release().catch(() => {}); wake = null; }
  if (viaUi && history.state?.game) history.back();
}

// ———————————————— 动作 ————————————————

function finishRun(rid, force = false) {
  const r = E.runById(rid);
  const res = E.complete(rid, { force });
  if (res?.ok) {
    E.infMood(3);
    toast(r?.practice ? '练习完成（不加学分）' : '完成' + (res.credits ? '，+' + res.credits + ' 学分' : ''));
    vib(60);
  } else if (res?.why) toast(res.why);
  refresh();
  if (res?.ok && r && !r.practice) askGraduate(r.eid);
}

// 课堂任务全部做完：提醒结业，下一程度能加入就一并问
async function askGraduate(eid) {
  const e = E.C.ent[eid];
  if (e?.type !== 'Class' || !E.canGraduate(eid) || !E.allTasksDone(eid)) return;
  const nid = E.nextClass(eid), nx = nid && E.C.ent[nid];
  const canNext = nx && !E.isMember(nid) && !E.graduated(nid) && E.tierOk(nid);
  const buttons = [{ label: '结业', value: 'grad', cls: canNext ? '' : 'primary' }, { label: '等一下', value: false }];
  if (canNext) buttons.unshift({ label: `结业，加入${E.TIER_LABEL[nx.tier]}`, value: 'next', cls: 'primary' });
  const { value } = await dialog({ html: `「${E.TIER_LABEL[e.tier || 0]}・${esc(e.name)}」的任务都做完了，可以结业。`, buttons });
  if (!value) return;
  const g = E.graduate(eid);
  if (!g.ok) { toast(g.why || '不能结业'); refresh(); return; }
  toast('结业' + (g.grade ? '，成绩 ' + g.grade : '') + (g.bonus ? '，+' + g.bonus + ' 学分' : ''));
  if (value === 'next') { E.join(nid); toast(`已加入「${nx.name}」`); }
  else if (nx && !E.tierOk(nid) && !E.graduated(nid)) toast(`下一程度「${nx.name}」要先解锁${E.TIER_LABEL[nx.tier]}：到「课堂」页最上面，花 ${E.C.rules.tierUnlockCost[nx.tier]} 学分`, 5000);
  refresh();
}

async function startTask(v, practice = false) {
  const mm = practice ? [] : E.matchingMods(v);
  if (mm.length && !(await confirmBox(`这个任务会一并执行：<br><b>${mm.map(m => m.text).join('<br>')}</b>`, '开始'))) return;
  const cost = practice ? 0 : E.startCost(v);
  if (cost && !(await confirmBox(`开始要付 ${cost} 学分。`, '付并开始'))) return;
  const res = E.start(v, { practice });
  if (!res.ok) { toast(res.why?.join('；') || '不能开始'); return; }
  sel.clear();
  refresh();
  if (res.run.game) showGame(res.run.rid);
  else if (res.run.hypno && E.C.hypno) showHypno(res.run.rid);
}

const ACT = {
  async unlock() {
    const pin = $('#pin').value;
    $('#pinmsg').textContent = '解锁中…';
    if (!(await Vt.unlock(pin))) { $('#pinmsg').textContent = 'PIN 不对'; $('#pin').value = ''; vib(200); return; }
    await loadAll(); render();
  },
  async setup() {
    const a = $('#pin1').value, b = $('#pin2').value;
    if (a.length < 4) { $('#pinmsg').textContent = '至少 4 位'; return; }
    if (a !== b) { $('#pinmsg').textContent = '两次不一样'; return; }
    $('#pinmsg').textContent = '设定中…';
    await Vt.setup(a);
    E.useState(null);
    await Vt.putJSON('state', E.S);
    screen = 'import'; render();
  },
  pick() { $('#file').value = ''; $('#file').click(); },
  lock() { doLock(); },
  tab(d) { tab = d.k; if (tab !== 'more') more = 'menu'; sel.clear(); render(); },
  more(d) { more = d.k; render(); },
  readBook(d) { openBook(d.b, d.k); },
  playFilm(d) { openFilm(d.f, !!d.k); },
  pornTask(d) { openPornTask(d.r); },
  async delFilm(d) {
    const f = filmIdx.films[d.f];
    if (!f || !(await confirmBox(`从手机删掉「${esc(f.title)}」？进度会留着，之后可以再导入。`, '删除', 'danger'))) return;
    for (const k of filmIdx.have[d.f] || []) await Vt.blobDelete('flm:' + segName(d.f, k));
    delete filmIdx.films[d.f]; delete filmIdx.have[d.f];
    await Vt.putJSON('filmidx', filmIdx); render();
  },
  checkUpd() { checkUpdate(); },
  applyUpd() { applyUpdate(); },
  cf(d) { classFilter = d.k; render(); },
  mf(d) { monthFilter = d.k; render(); },
  af(d) { advFilter = d.k; render(); },
  back() { history.back(); },
  ent(d) { openSheet({ kind: 'ent', id: d.id }); },
  modMatch() { showModMatch = !showModMatch; render(); },
  checkin(d) { E.checkin(d.k === 'chastity' ? 'chastity' : 'normal'); refresh(); },
  async join(d) {
    const e = E.C.ent[d.id];
    if (e.type === 'Degree') {
      const cs = E.degreeCourses(d.id).filter(c => !E.graduated(c) && !E.isMember(c));
      if (!(await confirmBox(`加入「${esc(e.name)}」？会一并加入 ${cs.length} 门课程和它们的初级课堂。`, '加入'))) return;
    }
    const r = E.join(d.id);
    if (!r.ok) toast(r.why); else toast('已加入');
    refresh();
  },
  async leave(d) {
    const e = E.C.ent[d.id];
    const lc = E.leaveCost(d.id);
    const also = e.type === 'Degree' ? '它的课程和课堂也会一并退出（别的在读学位还要用的课程保留）。' : e.type === 'Course' ? '它底下在读的课堂也会一并退出。' : '';
    if (!(await confirmBox(`退出「${esc(e.name)}」？${also}进行中的任务会取消（不罚）。${lc ? `<br><b>扣 ${lc} 学分</b>${e.type === 'Degree' ? '（现有学分的一半）' : ''}。` : ''}`, '退出', 'danger'))) return;
    const r = E.leave(d.id);
    if (!r.ok) toast(r.why);
    refresh();
  },
  async graduate(d) {
    const r = E.graduate(d.id);
    if (r.ok) toast('结业' + (r.grade ? '，成绩 ' + r.grade : '') + (r.bonus ? '，+' + r.bonus + ' 学分' : ''));
    refresh();
    const nx = r.next && E.C.ent[r.next];
    if (nx && !E.isMember(nx.id) && !E.graduated(nx.id)) {
      if (!E.tierOk(nx.id)) toast(`下一程度「${nx.name}」要先解锁${E.TIER_LABEL[nx.tier]}：到「课堂」页最上面，花 ${E.C.rules.tierUnlockCost[nx.tier]} 学分`, 5000);
      else if (await confirmBox(`接着加入下一程度「${esc(nx.name)}」？`, '加入')) { E.join(nx.id); toast('已加入'); refresh(); }
    } else if (r.ok && E.graduationInfo().ok) toast('全部学位完成了，到「学位」页毕业', 4000);
  },
  async gradUni() {
    if (!(await confirmBox('毕业？成绩会记下来；之后还可以再读新的学位。', '毕业'))) return;
    const r = E.graduateUniversity();
    if (!r.ok) { toast(r.why); return; }
    showGrad = true; refresh();
  },
  gradShow() { showGrad = true; render(); },
  gradClose() { showGrad = false; render(); },
  fold(d) { openKids.has(d.k) ? openKids.delete(d.k) : openKids.add(d.k); render(); },
  async resetEnt(d) {
    if (!(await confirmBox('清掉这门今天的进行中任务（不罚），累计完成次数保留。用于卡住时。', '重置'))) return;
    E.resetEntity(d.id); refresh();
  },
  async unlockTier() {
    const next = E.S.tier + 1;
    if (!(await confirmBox(`花 ${E.C.rules.tierUnlockCost[next]} 学分解锁${E.TIER_LABEL[next]}课堂？解锁后惩罚上限也会提高。`, '解锁'))) return;
    const r = E.unlockTier(); if (!r.ok) toast(r.why); refresh();
  },
  start(d) { const v = E.view(d.e, d.t, d.v); if (v) startTask(v); },
  practice(d) { const v = E.view(d.e, d.t, d.v); if (v) startTask(v, true); },
  variant(d, el) {
    const card = el.closest('.card');
    const sb = card.querySelector('[data-act="start"]') || card.querySelector('[data-sel]');
    const eid = sb?.dataset.e, tid = sb?.dataset.t;
    if (!eid) { E.S.settings.preferVariant = d.k; refresh(); return; }
    const v = E.view(eid, tid, d.k);
    card.outerHTML = taskCard(v, { showEnt: !card.closest('#sheet'), compact: !card.closest('#sheet') });
  },
  skipU(d) { E.skipUnsupported(E.view(d.e, d.t)); refresh(); },
  game(d) { showGame(d.r); },
  hypno(d) { showHypno(d.r); },
  done(d) { finishRun(d.r); },
  // 次数计数：没够数只改数字（不重画，免得点快了跳）；够数那一下才重画出「完成」
  cnt(d) {
    const i = +d.i || 0, r = E.runById(d.r), c0 = r?.count?.[i];
    if (!c0 || c0.done >= c0.need) return;
    const c = E.bump(d.r, 1, i);
    if (c.done >= c.need) { vib([80, 60, 160]); toast(E.countLeft(r) ? (c.label || '这项') + '够数了' : '够数了，可以按完成'); refresh(); return; }
    vib(15); save(true);
    for (const n of document.querySelectorAll(`[data-cnt="${d.r}_${i}"]`)) n.textContent = c.done;
  },
  cntDown(d) {
    const i = +d.i || 0, c0 = E.runById(d.r)?.count?.[i];
    if (!c0 || !c0.done) return;
    const full = c0.done >= c0.need;
    const c = E.bump(d.r, -1, i);
    if (full) { refresh(); return; }
    save(true);
    for (const n of document.querySelectorAll(`[data-cnt="${d.r}_${i}"]`)) n.textContent = c.done;
  },
  pause(d) { E.pause(d.r); refresh(); },
  resume(d) { E.resume(d.r); refresh(); },
  async runMenu(d) {
    const r = E.runById(d.r);
    if (!r) return;
    const pun = r.entType === 'Punishment';
    const failNote = pun ? `扣 ${E.C.rules.punAbandonCost[(E.C.ent[r.eid]?.tier || 1) - 1]} 学分` : (r.entType === 'Club' || r.parentRid ? '不罚' : '抽 1 项惩罚');
    const { value } = await dialog({
      title: r.short,
      buttons: [
        { label: `放弃（${failNote}）`, value: 'fail', cls: 'danger' },
        { label: '放弃（不罚，用于卡住）', value: 'free' },
        { label: '强制完成', value: 'force' },
        { label: '取消', value: null }
      ]
    });
    if (value === 'fail') { E.fail(d.r); E.infMood(-10); }
    if (value === 'free') E.fail(d.r, { noPenalty: true, reason: '手动' });
    if (value === 'force') { finishRun(d.r, true); return; }
    refresh();
  },
  async startSel() {
    const vs = [...sel.values()];
    sel.clear();
    const bad = [];
    for (const v of vs) {
      const res = E.start(v);
      if (!res.ok) bad.push(E.stripTags(E.renderView(v).text).slice(0, 12) + '：' + res.why.join('，'));
    }
    if (bad.length) toast('没开始：' + bad.join('；'), 5000);
    else toast('已开始 ' + vs.length + ' 项');
    refresh();
    const g = E.S.runs.find(r => r.game && !r.gameDone && vs.some(v => v.key === r.key));
    if (g) showGame(g.rid);
  },
  clearSel() { sel.clear(); render(); },
  punReroll(d) { const r = E.rerollPunishment(d.p); if (r && !r.ok) toast(r.why); refresh(); },
  async punAbandon(d) { if (await confirmBox('放弃这项惩罚？会扣学分。', '放弃', 'danger')) { E.abandonPunishment(d.p); E.infMood(-10); refresh(); } },
  punDrop(d) { E.abandonPunishment(d.p, true); refresh(); },
  async punSelf() { if (await confirmBox('自愿领一项随机惩罚？')) { E.rollPunishments(1, null, [], '自愿'); refresh(); } },
  inf(d) {
    const r = E.infirmary(d.k);
    if (!r.ok) { toast(r.why); return; }
    refresh();
    const box = $('#infres');
    if (box) box.innerHTML = `<div class="card big-t">${esc(r.granted ? E.C.infirmary.grant : E.C.infirmary.deny)}</div>`;
  },
  async notifPerm() {
    if (!('Notification' in window)) { toast('这个浏览器不支持通知'); return; }
    const p = await Notification.requestPermission();
    toast(p === 'granted' ? '已开启' : '没有开启');
  },
  async changePin() {
    const { value, data } = await dialog({ title: '改 PIN', fields: [{ label: '旧 PIN', type: 'password', inputmode: 'numeric' }, { label: '新 PIN（至少 4 位）', type: 'password', inputmode: 'numeric' }, { label: '再输入一次', type: 'password', inputmode: 'numeric' }] });
    if (!value) return;
    if (data[1].length < 4 || data[1] !== data[2]) { toast('新 PIN 不符'); return; }
    toast((await Vt.changePin(data[0], data[1])) ? '已改' : '旧 PIN 不对');
  },
  async clearRuns() {
    if (!(await confirmBox('所有进行中的任务都取消，不罚、退回费用。', '清掉', 'danger'))) return;
    for (const r of [...E.S.runs]) if (E.runById(r.rid)) E.fail(r.rid, { noPenalty: true, reason: '急救' });
    refresh();
  },
  async clearMods() {
    if (!(await confirmBox('清掉所有等着配合的条件？', '清掉', 'danger'))) return;
    E.S.mods = []; E.log('急救：清掉所有待配合条件'); refresh();
  },
  async wipe() {
    if (!(await confirmBox('<b>全部清除</b>：进度、内容包、图片都会删掉，没有备份就救不回。', '全部清除', 'danger'))) return;
    const { value, data } = await dialog({ title: '再确认一次', fields: [{ label: '输入「清除」两字' }] });
    if (!value || data[0] !== '清除') return;
    dropImageUrls(); await Vt.wipeAll(); location.reload();
  },
  async backup() {
    const { value, data } = await dialog({ title: '备份口令', html: '<span class="muted small">导入备份时要用；可以和 PIN 不同。</span>', fields: [{ label: '口令', type: 'password' }, { label: '再输入一次', type: 'password' }] });
    if (!value) return;
    if (!data[0] || data[0] !== data[1]) { toast('口令不符'); return; }
    const bytes = await Vt.makeFile({ kind: 'backup', ver: APP_VER, at: Date.now(), state: E.exportState() }, data[0]);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([bytes], { type: 'application/octet-stream' }));
    a.download = 'pb-' + E.dayKey().replace(/-/g, '') + '.bin';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    toast('已导出');
  },
  async clearImgs() {
    if (!(await confirmBox('删除全部图片？', '删除', 'danger'))) return;
    for (const id of Object.keys(imgIdx)) await Vt.blobDelete('img:' + id);
    imgIdx = {}; await Vt.putJSON('imgidx', imgIdx); dropImageUrls(); render();
  },
  async askDone() {
    readPh();
    E.S.onboarded = true;
    screen = 'app'; tab = 'more'; more = 'items';
    refresh();
    toast('先在这里勾选你有的物品，之后随时可改');
  }
};

function readPh() {
  for (const i of document.querySelectorAll('[data-ph]')) {
    const v = i.value.trim();
    if (v) E.S.settings.ph[i.dataset.ph] = v; else delete E.S.settings.ph[i.dataset.ph];
  }
}

async function importFiles(list) {
  const msg = t => { const m = $('#impmsg'); if (m) m.textContent = t; };
  const { value, data } = await dialog({ title: '输入口令', fields: [{ label: '打包／备份时设的口令', type: 'password' }] });
  if (!value) return;
  // 照文件名排：pack.bin 在 pack_add_月日-时分秒.bin 之前，新增包按时间先后
  const files = [...list].sort((x, y) => (x.name < y.name ? -1 : x.name > y.name ? 1 : 0));
  const sum = { ni: 0, na: 0, ok: 0 };
  for (const [i, f] of files.entries()) {
    const pre = files.length > 1 ? `（${i + 1}／${files.length}）${f.name}：` : '';
    const r = await importOne(f, data[0], t => msg(pre + t));
    if (!r) break;
    sum.ni += r.ni; sum.na += r.na; sum.ok++;
  }
  if (files.length > 1 && sum.ok) toast(`导入 ${sum.ok}／${files.length} 个文件：图片／视频 ${sum.ni}，语音 ${sum.na}`, 4000);
  if (sum.ok === files.length) msg('');
  if (screen === 'import') {
    if (!E.C) { msg('请先导入内容包'); return; }
    screen = E.S.onboarded ? 'app' : 'ask';
  }
  refresh();
}

// 导一个文件；失败回 null（错误已显示）
async function importOne(file, pass, msg) {
  msg('解密中…');
  let res;
  try { res = await Vt.openFile(await file.arrayBuffer(), pass); }
  catch (err) { msg(err.message); toast(err.message); return null; }
  const h = res.header;
  let ni = 0, na = 0;
  if (h.kind === 'backup') {
    if (E.C && !(await confirmBox('用这份备份<b>取代</b>目前的进度？', '取代', 'danger'))) { msg('已略过备份'); return null; }
    E.useState(h.state);
    await save(true);
  } else if (h.kind === 'pack' || h.kind === 'images') {
    if (h.kind === 'pack') {
      h.data.version = h.version;
      await Vt.putJSON('content', h.data);
      E.loadContent(h.data);
    }
    let n = 0;
    for (const f of res.files) {
      msg(`存图片／语音 ${++n}／${res.files.length}…`);
      if (f.type.startsWith('audio/')) {
        await Vt.putBytes('aud:' + f.name, f.bytes);
        audIdx[f.name] = f.type; na++;
      } else {
        await Vt.putBytes('img:' + f.name, f.bytes);
        imgIdx[f.name] = f.type; ni++;
      }
    }
    await Vt.putJSON('imgidx', imgIdx);
    if (na) await Vt.putJSON('audidx', audIdx);
    dropImageUrls();
    toast(h.kind === 'pack' ? `内容包已导入（${h.data.entities.length} 项，图片／视频 ${ni}，语音 ${na}）` : `图片已导入 ${ni} 张`);
  } else if (h.kind === 'film') {
    // 影片包：一片可能分几个包，导入累加；同一片重导就覆盖同号的段
    const f = h.film, have = new Set(filmIdx.have[f.id] || []);
    if (filmIdx.films[f.id] && JSON.stringify(filmIdx.films[f.id].segs) !== JSON.stringify(f.segs)) {  // 片子重剪过：旧段作废
      for (const k of have) await Vt.blobDelete('flm:' + segName(f.id, k));
      have.clear();
    }
    let n = 0;
    for (const x of res.files) {
      msg(`存影片 ${++n}／${res.files.length}…`);
      await Vt.putBytes('flm:' + x.name, x.bytes);
      have.add(parseInt(x.name.split('_').pop(), 10));
    }
    filmIdx.films[f.id] = f; filmIdx.have[f.id] = [...have].sort((a, b) => a - b);
    await Vt.putJSON('filmidx', filmIdx);
    const left = f.segs.length - have.size;
    toast(`影片已导入：${f.title}（第 ${h.part}／${h.parts} 包）` + (left ? `，还差 ${left} 段，请导入其余的包` : ''), 4000);
  } else if (h.kind === 'novels') {
    // 小说包：整套覆盖（书目＋每章正文）；读到哪里存在进度里，不受影响
    let n = 0;
    for (const f of res.files) {
      msg(`存章节 ${++n}／${res.files.length}…`);
      await Vt.putBytes('nov:' + f.name, f.bytes);
    }
    novIdx = { version: h.version, books: h.books };
    await Vt.putJSON('novidx', novIdx);
    toast(`小说已导入：${h.books.length} 本、${n} 章`);
  } else { msg('不认识的文件'); return null; }
  return { ni, na };
}

function doLock() {
  closeReader();
  closePlayer();
  save(true);
  closeGame();
  sheets = []; sel.clear();
  dropImageUrls();
  Vt.lock();
  screen = 'lock';
  render();
}

// ———————————————— 事件 ————————————————

// 点图放大：不在可点的格子／列里的图（实体页大图、物品图）点了手机全屏看（藏状态栏），点一下或按返回关
function zoomPic(src) {
  const z = document.createElement('div');
  z.id = 'zoom';
  z.innerHTML = `<img src="${src}" alt="">`;
  z.onclick = () => history.back();
  document.body.appendChild(z);
  history.pushState({ zoom: 1 }, '');
  if (!document.fullscreenElement) document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }).catch(() => {});
}

document.addEventListener('click', e => {
  const im = e.target.closest('.pic img');
  if (im && !im.closest('[data-act]')) { e.preventDefault(); zoomPic(im.src); return; }
  const a = e.target.closest('[data-act]');
  if (!a || a.disabled) return;
  const f = ACT[a.dataset.act];
  if (f) { e.preventDefault(); f(a.dataset, a, e); }
});

document.addEventListener('change', e => {
  const t = e.target;
  if (!E.S) return;
  if (t.id === 'file') { const fs = [...t.files]; t.value = ''; if (fs.length) importFiles(fs); return; }
  if (t.dataset.sel) {
    const v = E.view(t.dataset.e, t.dataset.t, t.dataset.v);
    if (t.checked) sel.set(t.dataset.sel, v); else sel.delete(t.dataset.sel);
    render(); return;
  }
  if (t.dataset.own) { E.S.owned[t.dataset.own] = t.checked; if (!t.checked) delete E.S.wearing[t.dataset.own]; refresh(); return; }
  if (t.dataset.wear) {
    const off = E.wear(t.dataset.wear, t.checked);
    if (off.length) toast('同部位，已换下：' + off.map(k => E.C.items[k]?.name || k).join('、'), 3500);
    refresh(); return;
  }
  if (t.dataset.perk) { const [c, m] = t.dataset.perk.split('|'); E.togglePerk(c, m, t.checked); refresh(); return; }
  if (t.dataset.ph && screen === 'app') { readPh(); save(); return; }
  if (t.dataset.set) {
    const k = t.dataset.set;
    let v = t.type === 'checkbox' ? t.checked : t.value;
    if (['manual'].includes(k)) v = parseFloat(v);
    if (['dayStartHour', 'lockMin'].includes(k)) v = parseInt(v);
    E.S.settings[k] = v;
    refresh();
  }
});
document.addEventListener('input', e => { if (e.target.dataset.set === 'manual') { const b = $('#manualv'); if (b) b.textContent = e.target.value; } });
document.addEventListener('keydown', e => {
  if (e.key !== 'Enter') return;
  if (e.target.id === 'pin') ACT.unlock();
  if (e.target.id === 'pin2') ACT.setup();
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    hiddenAt = Date.now();
    document.body.classList.add('veil');
    if (player) player.pause();
    save(true);
  } else {
    document.body.classList.remove('veil');
    if (Vt.unlocked() && screen !== 'lock' && E.S && Date.now() - hiddenAt >= (E.S.settings.lockMin || 0) * 60e3 && hiddenAt) doLock();
    else if (screen === 'app') { E.tick(); refresh(); }
  }
});

// 每秒：更新计时、检查到时
setInterval(() => {
  if (screen !== 'app' || !Vt.unlocked()) return;
  const before = JSON.stringify(E.S.runs.map(r => [r.rid, r.notified]));
  const ev = E.tick();
  const after = JSON.stringify(E.S.runs.map(r => [r.rid, r.notified]));
  if (ev.length || before !== after) { refresh(); return; }
  for (const n of document.querySelectorAll('[data-timer]')) {
    const r = E.runById(n.dataset.timer); if (!r) continue;
    const rem = E.remaining(r);
    if (r.type === 'DURATION_TASK') { n.textContent = rem > 0 ? E.fmtClock(rem) : '时间到'; }
    else n.textContent = E.fmtClock(rem);
    n.classList.toggle('due', r.type === 'DURATION_TASK' ? rem <= 0 : rem < 0);
    if (r.type === 'DURATION_TASK' && rem <= 0 && !n.dataset.ref) { n.dataset.ref = 1; refresh(); return; }
  }
  for (const n of document.querySelectorAll('[data-elapsed]')) { const r = E.runById(n.dataset.elapsed); if (r) n.textContent = E.fmtClock(E.elapsed(r)); }
}, 1000);

// ———————————————— 图标 ————————————————

function logoSvg() { return `<svg viewBox="0 0 64 64" width="72" height="72"><rect x="10" y="6" width="44" height="52" rx="6" fill="var(--acc)"/><rect x="18" y="16" width="28" height="4" rx="2" fill="var(--bg)"/><rect x="18" y="26" width="20" height="4" rx="2" fill="var(--bg)"/><rect x="18" y="36" width="24" height="4" rx="2" fill="var(--bg)"/></svg>`; }
function lockSvg() { return `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>`; }

// ———————————————— 启动 ————————————————

export async function boot() {
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').then(reg => {
      reg.addEventListener('updatefound', () => {
        const w = reg.installing;
        w?.addEventListener('statechange', () => {
          if (w.state === 'installed' && navigator.serviceWorker.controller) { updReady = true; toast('新版程序已下载：更多 → 更新', 5000); if (screen === 'app') render(); }
        });
      });
    }).catch(() => {});
  }
  // 版本变了就说一声，知道更新有没有成功
  try {
    const was = localStorage.getItem('pbVer');
    if (was && was !== APP_VER) setTimeout(() => toast(`已更新：${was} → ${APP_VER}`, 5000), 500);
    localStorage.setItem('pbVer', APP_VER);
  } catch {}
  screen = (await Vt.isSetUp()) ? 'lock' : 'setup';
  render();
}
