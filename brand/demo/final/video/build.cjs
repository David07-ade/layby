// Builds the Layby hackathon demo (storyline A + "what could go wrong" montage): index.html + compositions/*.html.
// The voiceover is the clock: each scene lasts LEAD + its narration line + TAIL.
// Facts on screen come from ../../footage/log.json (live run on Aevum testnet, 2026-12-08)
// and ../../../../deployments/e2e-foreclose.md (missed-payment refund numbers).
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');
const D = __dirname;
const log = JSON.parse(fs.readFileSync(path.join(D, '../../footage/log.json'), 'utf8'));
const NAR = Object.fromEntries(JSON.parse(fs.readFileSync(path.join(D, '../narration.json'), 'utf8')).map((n) => [n.id, n.text]));
const r = (x) => +(+x).toFixed(3);
const dur = (f) => +execSync(`ffprobe -v error -show_entries format=duration -of csv=p=0 "${f}"`).toString().trim();
const short = (h, a = 8, b = 4) => h.slice(0, a) + '…' + h.slice(-b);

const ORDER = ['hook', 'why', 'reveal', 'sell', 'checkout', 'collect', 'payoff', 'safety', 'account', 'proof', 'pitch', 'end'];
const LEAD = 0.4, TAIL = { default: 0.6, reveal: 0.8, safety: 0.8, end: 2.9 };
const V = {}, T = {};
let at = 0;
for (const id of ORDER) {
  V[id] = dur(path.join(D, 'assets/voice', id + '.wav'));
  const d = r(LEAD + V[id] + (TAIL[id] ?? TAIL.default));
  T[id] = { start: r(at), dur: d };
  at += d;
}
const TOTAL = r(at);
// scene second at which a phrase of the line is spoken (by character position; ~0.3 s for even speech)
const cue = (id, phrase) => {
  const t = NAR[id]; const i = t.indexOf(phrase);
  if (i < 0) throw new Error(`cue: "${phrase}" not in ${id}`);
  return r(LEAD + V[id] * (i / t.length));
};

// ---- facts ----
const C = log.clips;
const mom = (clip, what) => { const m = C[clip].moments.find((x) => x.what.startsWith(what)); if (!m) throw new Error(`moment ${clip}: ${what}`); return m; };
const sec = (clip, what) => mom(clip, what).t / 1000;
const TX = {
  list: mom('sell', 'tx sent: list').tx,
  checkout: mom('checkout', 'tx sent: checkoutWithAuths').tx,
  c1: mom('collect', 'payment 1 collected').tx,
  c2: mom('collect', 'payment 2 collected').tx,
  c3: mom('collect', 'payment 3 collected').tx,
};
const LAYBY = log.layby;
const FORECLOSE = fs.readFileSync(path.join(D, '../../../../deployments/e2e-foreclose.md'), 'utf8');
const fc = FORECLOSE.match(/Refund to buyer: ([\d.]+) tUSD8; restock fee to merchant: ([\d.]+) tUSD8/);
const fcPaid = FORECLOSE.match(/paid in: ([\d.]+) tUSD8/);
const fcTx = FORECLOSE.match(/Foreclose plan \d+[^\n]*?\/tx\/(0x[0-9a-f]+)/);
const DEMOPASS = FORECLOSE.match(/DemoPass \[(0x[0-9a-fA-F]+)\]/)[1];
const TOKEN = FORECLOSE.match(/token \[(0x[0-9a-fA-F]+)\]/)[1];
if (!fc || fc[1] !== '0.08' || fc[2] !== '0.02') throw new Error('foreclose numbers changed');

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const words = (s) => s.split(' ').map((w) => `<span class="w">${esc(w)}</span>`).join(' ');
const MARK = (px) => `<svg width="${px}" height="${px}" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="#0C2D29"/><g class="ring" style="transform-origin:16px 16px"><circle cx="16" cy="16" r="9" fill="none" stroke="#7DDCBF" stroke-width="3" stroke-dasharray="42 15" stroke-linecap="round" transform="rotate(-90 16 16)"/></g><circle cx="16" cy="16" r="3" fill="#7DDCBF"/></svg>`;

const CSS = `
@font-face { font-family: 'Familjen Grotesk'; src: url('assets/fonts/familjen-grotesk.woff2') format('woff2'); font-weight: 400 700; }
@font-face { font-family: 'Atkinson Hyperlegible'; src: url('assets/fonts/atkinson-400.woff2') format('woff2'); font-weight: 400; }
@font-face { font-family: 'Atkinson Hyperlegible'; src: url('assets/fonts/atkinson-700.woff2') format('woff2'); font-weight: 700; }
#root { position: absolute; inset: 0; background: #EEF4F1; color: #0C2D29; font-family: 'Atkinson Hyperlegible', sans-serif; overflow: hidden; }
.disp { font-family: 'Familjen Grotesk', sans-serif; letter-spacing: -.02em; }
.mono { font-family: 'JetBrains Mono', monospace; letter-spacing: -.01em; }
.w { display: inline-block; }
.glow { position: absolute; width: 1400px; height: 1400px; right: -520px; top: -640px; border-radius: 50%; background: radial-gradient(circle, rgba(125,220,191,.42) 0%, rgba(125,220,191,0) 62%); }
.ringbg { position: absolute; width: 900px; height: 900px; right: -300px; top: -420px; border-radius: 50%; border: 2px solid rgba(12,45,41,.07); }
.ttl { position: absolute; left: 224px; top: 62px; display: flex; align-items: center; gap: 20px; white-space: nowrap; }
.ttl .n { width: 68px; height: 68px; border-radius: 50%; background: #0C2D29; color: #7DDCBF; display: grid; place-items: center; font-family: 'Familjen Grotesk', sans-serif; font-size: 36px; font-weight: 700; flex: none; }
.ttl .t { font-family: 'Familjen Grotesk', sans-serif; font-size: 56px; font-weight: 700; letter-spacing: -.03em; }
.chip { position: absolute; right: 224px; top: 78px; background: #fff; border: 1.5px solid rgba(12,45,41,.14); border-radius: 999px; padding: 8px 22px; font-size: 28px; font-weight: 700; color: #3D5C56; white-space: nowrap; }
.chip i { display: inline-block; width: 12px; height: 12px; border-radius: 50%; background: #1B6B5F; margin-right: 12px; vertical-align: 2px; }
.win { position: absolute; overflow: hidden; border-radius: 20px; background: #EEF4F1; box-shadow: 0 0 0 1.5px rgba(12,45,41,.14), 0 2px 4px rgba(12,45,41,.05), 0 40px 80px -40px rgba(12,45,41,.45); }
.zoom { position: absolute; left: 0; top: 0; width: 1920px; height: 1080px; }
.media { position: absolute; left: 0; top: 0; width: 1920px; height: 1080px; object-fit: cover; }
.tag { position: absolute; background: #fff; border-radius: 16px; padding: 16px 24px 16px 26px; box-shadow: 0 0 0 1.5px rgba(12,45,41,.12), 0 24px 48px -20px rgba(12,45,41,.45); border-left: 8px solid #7DDCBF; white-space: nowrap; }
.tag b { display: block; font-family: 'Familjen Grotesk', sans-serif; font-size: 32px; font-weight: 700; letter-spacing: -.02em; line-height: 1.15; }
.tag span { display: block; font-size: 28px; color: #3D5C56; margin-top: 4px; }
.tag .mono { font-size: 28px; color: #1B6B5F; }
.tag.ink { background: #0C2D29; color: #EEF4F1; border-left-color: #7DDCBF; }
.tag.ink span { color: #A0C0B7; }
.tag.ink .mono { color: #7DDCBF; }
.hl { position: absolute; border: 4px solid #1B6B5F; border-radius: 14px; box-shadow: 0 0 0 6px rgba(125,220,191,.45); }
`;

const GS = `
const tl = gsap.timeline({ paused: true });
const words = (sel, at) => tl.fromTo(sel + ' .w', { opacity: 0, filter: 'blur(6px)' }, { opacity: 1, filter: 'blur(0px)', duration: 0.14, stagger: 0.07, ease: 'power2.out' }, at);
const rise = (sel, at, d) => tl.fromTo(sel, { opacity: 0, y: 36 }, { opacity: 1, y: 0, duration: d || 0.55, ease: 'expo.out' }, at);
const pop = (sel, at) => tl.fromTo(sel, { opacity: 0, scale: 0.92 }, { opacity: 1, scale: 1, duration: 0.45, ease: 'back.out(1.6)' }, at);
const fade = (sel, at, d) => tl.fromTo(sel, { opacity: 0 }, { opacity: 1, duration: d || 0.25, ease: 'none' }, at);
const hide = (sel, at, d) => tl.to(sel, { opacity: 0, filter: 'blur(6px)', duration: d || 0.2, ease: 'power2.in' }, at);
const slide = (sel, at) => tl.fromTo(sel, { opacity: 0, x: 40 }, { opacity: 1, x: 0, duration: 0.5, ease: 'expo.out' }, at);
`;

function scene(id, body, script, extraCss = '', bg = true) {
  return `<template>
  <style>${CSS}${extraCss}</style>
  <div id="root" data-composition-id="${id}" data-width="1920" data-height="1080" data-start="0" data-duration="${T[id].dur}">
${bg ? '    <div class="glow"></div><div class="ringbg"></div>' : ''}
${body}
  </div>
  <script>${GS}
${script}
    window.__timelines["${id}"] = tl;
  </script>
</template>
`;
}

// ---- footage windows ----
const WIN = { x: 224, y: 176, w: 1472, h: 828 };
// segments: { src, ms, me (media seconds), at, end (scene seconds) } -> rate
const seg = (src, ms, me, at, end) => ({ src, ms: r(ms), at: r(at), end: r(end), rate: r((me - ms) / (end - at)) });
const m2s = (s, t) => r(s.at + (t - s.ms) / s.rate);
let TRK = 1;
const win = (pfx, segs, box = WIN) => `    <div class="win" id="${pfx}-win" style="left:${box.x}px;top:${box.y}px;width:${box.w}px;height:${box.h}px" data-layout-allow-overflow><div class="zoom" id="${pfx}-z">
${segs.map((s, i) => s.img ? `      <img id="${pfx}-v${i}" class="clip media" src="assets/footage/${s.img}" alt="" data-start="${s.at}" data-duration="${r(s.end - s.at)}" data-track-index="${TRK++}">` : `      <video id="${pfx}-v${i}" class="clip media" src="assets/footage/${s.src}.mp4" data-start="${s.at}" data-duration="${r(s.end - s.at)}" data-media-start="${s.ms}" data-playback-rate="${s.rate}" data-track-index="${TRK++}" muted playsinline></video>`).join('\n')}
    </div></div>`;
// camera framing of a footage rect (x, y, width in footage px) inside a window box
const foc = (box, x, y, w) => {
  let s = Math.max(box.w / w, box.w / 1920, box.h / 1080);
  x = Math.min(Math.max(0, x), 1920 - box.w / s); y = Math.min(Math.max(0, y), 1080 - box.h / s);
  return { s: r(s), x: r(-x * s), y: r(-y * s), fx: x, fy: y };
};
const fstr = (f) => `{ scale: ${f.s}, x: ${f.x}, y: ${f.y} }`;
const camSet = (pfx, f, at) => `tl.set('#${pfx}-z', { transformOrigin: '0px 0px', scale: ${f.s}, x: ${f.x}, y: ${f.y} }, ${r(at)});`;
const camTo = (pfx, f, at, d = 0.9) => `tl.to('#${pfx}-z', { scale: ${f.s}, x: ${f.x}, y: ${f.y}, duration: ${d}, ease: 'power2.inOut' }, ${r(at)});`;
// footage rect -> screen rect, for highlight boxes
const toScr = (box, f, x, y, w, h) => ({ left: r(box.x + f.x + x * f.s), top: r(box.y + f.y + y * f.s), width: r(w * f.s), height: r(h * f.s) });
const hlBox = (id, b) => `<div class="hl" id="${id}" style="left:${b.left - 8}px;top:${b.top - 8}px;width:${b.width + 16}px;height:${b.height + 16}px;opacity:0" data-layout-allow-overlap></div>`;

const ttl = (pfx, n, text) => `    <div class="ttl" id="${pfx}-ttl">${n ? `<div class="n">${n}</div>` : ''}<div class="t">${words(text)}</div></div>`;
const ttlIn = (pfx, at = 0.1, n = true) => `words('#${pfx}-ttl .t', ${at});${n ? `tl.fromTo('#${pfx}-ttl .n', { opacity: 0, scale: 0.6 }, { opacity: 1, scale: 1, duration: 0.4, ease: 'back.out(1.7)' }, ${at});` : ''}`;
const tag = (id, b, sub, style, cls = '') => `    <div class="tag ${cls}" id="${id}" style="${style};opacity:0" data-layout-allow-overlap><b>${b}</b>${sub ? `<span${/0x[0-9a-f]/.test(sub) ? ' class="mono"' : ''}>${sub}</span>` : ''}</div>`;

const S = {}; const SFX = [];
const sfx = (scene, kind, t, vol, len) => SFX.push({ scene, kind, t: r(t), vol, len });

// =============== 1. hook: Ada wants a 120 tUSD8 pass ===============
{
  const tCost = cue('hook', 'It costs'), tPay = cue('hook', 'and payday'), tCard = cue('hook', 'On a card'), tCoin = cue('hook', 'With stablecoins'), tAll = cue('hook', 'all or nothing');
  S.hook = scene('hook', `    <div id="hk-tk">
      <div class="tk-top"><span>EVENT PASS</span><span id="hk-for">for Ada</span></div>
      <div class="disp tk-name">Lagos Tech Fest</div>
      <div class="tk-sub">Day pass</div>
      <div class="tk-perf"></div>
      <div class="disp tk-price" id="hk-price">120 <small>tUSD8</small></div>
    </div>
    <div id="hk-pay" class="row"><div class="lab">Payday</div><div class="days">${Array.from({ length: 21 }, (_, i) => `<i id="hk-d${i}"${i === 20 ? ' class="pd"' : ''}></i>`).join('')}</div><div class="cap disp">3 weeks away</div></div>
    <div id="hk-card" class="row"><div class="lab">On a card</div><div class="parts">${[0, 1, 2, 3].map((i) => `<div class="pt" id="hk-p${i}">30</div>`).join('')}</div><div class="cap disp">Pay in 4</div></div>
    <div id="hk-coin" class="row"><div class="lab">Stablecoins</div><div class="parts"><div class="pt all" id="hk-all">120 now</div></div><div class="cap disp brick" id="hk-aon">All or nothing</div></div>`, `
tl.fromTo('#hk-tk', { y: 30, rotation: -5 }, { y: 0, rotation: -2, duration: 0.9, ease: 'expo.out' }, 0);
tl.fromTo('#hk-price', { opacity: 0, filter: 'blur(8px)' }, { opacity: 1, filter: 'blur(0px)', duration: 0.3, ease: 'power2.out' }, ${r(tCost)});
tl.fromTo('#hk-for', { color: '#7DDCBF' }, { color: '#EEF4F1', duration: 0.4 }, 0.6);
rise('#hk-pay', ${r(tPay - 0.15)});
tl.fromTo('#hk-pay .days i', { opacity: 0, scale: 0.3 }, { opacity: 1, scale: 1, duration: 0.18, stagger: 0.035, ease: 'power2.out' }, ${r(tPay)});
rise('#hk-card', ${r(tCard - 0.15)});
${[0, 1, 2, 3].map((i) => `tl.fromTo('#hk-p${i}', { opacity: 0, x: -20 }, { opacity: 1, x: 0, duration: 0.35, ease: 'expo.out' }, ${r(tCard + 0.25 + i * 0.22)});`).join('\n')}
rise('#hk-coin', ${r(tCoin - 0.15)});
tl.fromTo('#hk-all', { opacity: 0, scaleX: 0.2, transformOrigin: '0% 50%' }, { opacity: 1, scaleX: 1, duration: 0.6, ease: 'expo.out' }, ${r(tCoin + 0.3)});
tl.fromTo('#hk-aon', { opacity: 0 }, { opacity: 1, duration: 0.2 }, ${r(tAll)});
tl.fromTo('#hk-all', { x: 0 }, { keyframes: [{ x: -10 }, { x: 8 }, { x: -5 }, { x: 0 }], duration: 0.4, ease: 'none' }, ${r(tAll)});
`, `#hk-tk { position: absolute; left: 170px; top: 270px; width: 640px; height: 560px; background: #0C2D29; color: #EEF4F1; border-radius: 28px; padding: 44px 48px; box-shadow: 0 50px 90px -40px rgba(12,45,41,.6); }
.tk-top { display: flex; justify-content: space-between; font-size: 28px; font-weight: 700; letter-spacing: .12em; color: #7DDCBF; }
.tk-name { font-size: 76px; font-weight: 700; line-height: 1; margin-top: 64px; }
.tk-sub { font-size: 40px; color: #A0C0B7; margin-top: 14px; }
.tk-perf { margin: 56px -48px 0; border-top: 4px dashed rgba(125,220,191,.45); }
.tk-price { font-size: 110px; font-weight: 700; line-height: 1; margin-top: 44px; color: #7DDCBF; }
.tk-price small { font-size: 44px; color: #EEF4F1; }
.row { position: absolute; left: 930px; width: 830px; }
.lab { font-size: 28px; font-weight: 700; color: #3D5C56; letter-spacing: .02em; }
.cap { font-size: 44px; font-weight: 700; margin-top: 14px; letter-spacing: -.02em; }
.cap.brick { color: #B23A2E; }
#hk-pay { top: 250px; }
.days { display: flex; gap: 10px; margin-top: 14px; }
.days i { display: block; width: 30px; height: 30px; border-radius: 8px; background: rgba(12,45,41,.12); }
.days i.pd { background: #A67616; }
#hk-card { top: 460px; }
#hk-coin { top: 690px; }
.parts { display: flex; gap: 14px; margin-top: 14px; }
.pt { flex: 1; height: 76px; border-radius: 14px; background: #1B6B5F; color: #fff; display: grid; place-items: center; font-family: 'Familjen Grotesk', sans-serif; font-size: 38px; font-weight: 700; }
.pt.all { background: #fff; color: #B23A2E; border: 4px solid #B23A2E; }`);
  sfx('hook', 'whoosh', 0.15, 0.35);
  sfx('hook', 'typing', tPay, 0.18, 0.75);
  [0, 1, 2, 3].forEach((i) => sfx('hook', 'pop', tCard + 0.25 + i * 0.22, 0.3));
  sfx('hook', 'whoosh-short', tCoin + 0.3, 0.3);
  sfx('hook', 'impact', tAll, 0.35, 1.2);
}

// =============== 2. why: open allowance = drained wallet ===============
{
  const tAllow = cue('why', 'an open allowance'), tHope = cue('why', 'and hope'), tDrain = cue('why', "That's exactly");
  const drains = [0, 1, 2].map((i) => r(tHope + 0.5 + i * 0.55));
  S.why = scene('why', `    <div id="wy-req">
      <div class="lab2">Wallet request</div>
      <div class="disp q">Let <b>Shop</b> spend your tUSD8?</div>
      <div class="kv"><span>Spending cap</span><span class="inf" id="wy-inf">Unlimited</span></div>
      <div class="kv"><span>Expires</span><span>Never</span></div>
      <div class="btns"><div class="b2">Reject</div><div class="b1" id="wy-ok">Approve</div></div>
    </div>
    <div id="wy-wal">
      <div class="lab2">Ada’s wallet</div>
      <div class="bal disp"><span id="wy-b0">120.00</span><span id="wy-b1" style="opacity:0">80.00</span><span id="wy-b2" style="opacity:0">40.00</span><span id="wy-b3" style="opacity:0">0.00</span></div>
      <div class="unit">tUSD8</div>
      ${[0, 1, 2].map((i) => `<div class="out" id="wy-o${i}"><span>transferFrom → unknown</span><span class="mono">−40.00</span></div>`).join('')}
    </div>
    <h2 class="disp" id="wy-h">${words('That’s how wallets get drained.')}</h2>`, `
rise('#wy-req', 0.15);
rise('#wy-wal', 0.35);
tl.fromTo('#wy-inf', { backgroundColor: 'rgba(178,58,46,0)' }, { backgroundColor: 'rgba(178,58,46,.14)', duration: 0.3 }, ${tAllow});
tl.to('#wy-ok', { keyframes: [{ scale: 0.92, duration: 0.08 }, { scale: 1, duration: 0.16 }] }, ${r(tAllow + 0.7)});
tl.to('#wy-req', { opacity: 0.45, duration: 0.3 }, ${r(tHope)});
${drains.map((t, i) => `rise('#wy-o${i}', ${t}, 0.35); tl.set('#wy-b${i}', { opacity: 0 }, ${t}); tl.set('#wy-b${i + 1}', { opacity: 1 }, ${t});`).join('\n')}
tl.to('#wy-wal .bal', { color: '#B23A2E', duration: 0.2 }, ${drains[2]});
words('#wy-h', ${tDrain});
`, `#wy-req { position: absolute; left: 200px; top: 190px; width: 700px; background: #fff; border-radius: 26px; padding: 40px 44px; box-shadow: 0 0 0 1.5px rgba(12,45,41,.12), 0 40px 80px -40px rgba(12,45,41,.45); }
.lab2 { font-size: 28px; font-weight: 700; color: #3D5C56; letter-spacing: .04em; text-transform: uppercase; }
.q { font-size: 50px; font-weight: 700; line-height: 1.1; margin: 18px 0 26px; }
.kv { display: flex; justify-content: space-between; font-size: 32px; padding: 16px 0; border-top: 1.5px solid rgba(12,45,41,.1); }
.kv .inf { color: #B23A2E; font-weight: 700; padding: 0 10px; border-radius: 8px; }
.btns { display: flex; gap: 18px; margin-top: 26px; }
.btns div { flex: 1; text-align: center; font-family: 'Familjen Grotesk', sans-serif; font-size: 32px; font-weight: 700; padding: 18px 0; border-radius: 14px; }
.b1 { background: #1B6B5F; color: #fff; }
.b2 { border: 1.5px solid rgba(12,45,41,.25); }
#wy-wal { position: absolute; left: 1000px; top: 190px; width: 720px; background: #fff; border-radius: 26px; padding: 40px 44px; box-shadow: 0 0 0 1.5px rgba(12,45,41,.12), 0 40px 80px -40px rgba(12,45,41,.45); }
.bal { position: relative; height: 130px; font-size: 128px; font-weight: 700; line-height: 1; margin-top: 18px; }
.bal span { position: absolute; left: 0; top: 0; }
.unit { font-size: 32px; color: #3D5C56; margin-bottom: 18px; }
.out { display: flex; justify-content: space-between; font-size: 30px; padding: 14px 0; border-top: 1.5px solid rgba(12,45,41,.1); color: #B23A2E; opacity: 0; }
#wy-h { position: absolute; left: 0; right: 0; top: 860px; text-align: center; font-size: 72px; font-weight: 700; letter-spacing: -.035em; }`);
  sfx('why', 'whoosh', 0.15, 0.3);
  sfx('why', 'click', tAllow + 0.7, 0.6);
  drains.forEach((t) => sfx('why', 'key', t, 0.4));
  sfx('why', 'impact', tDrain, 0.4, 1.4);
}

// =============== 3. reveal ===============
{
  const tTag = cue('reveal', 'Pay for it'), tChips = cue('reveal', 'in T U S D'), tLast = cue('reveal', 'You get the item');
  S.reveal = scene('reveal', `    <div id="rv-mark">${MARK(220)}</div>
    <h1 class="disp" id="rv-h">${words('Layby')}</h1>
    <div class="disp" id="rv-s">${words('Pay for it in parts.')}</div>
    <div id="rv-chips"><span>tUSD8</span><span>on Aevum</span></div>
    <div id="rv-l" data-hold>${words('You get the item on the last payment. Nobody can take more than what’s due.')}</div>
    <div id="rv-note">Filmed on Aevum testnet with test wallets</div>`, `
tl.fromTo('#rv-mark', { opacity: 0, scale: 0.4 }, { opacity: 1, scale: 1, duration: 0.7, ease: 'back.out(1.6)' }, 0.1);
tl.fromTo('#rv-mark .ring', { rotation: -200 }, { rotation: 0, duration: 1.1, ease: 'expo.out' }, 0.1);
words('#rv-h', 0.45);
words('#rv-s', ${r(tTag)});
tl.fromTo('#rv-chips span', { opacity: 0, y: 16 }, { opacity: 1, y: 0, duration: 0.4, stagger: 0.25, ease: 'expo.out' }, ${r(tChips)});
words('#rv-l', ${r(tLast)});
fade('#rv-note', ${r(tLast + 0.6)}, 0.4);
`, `#rv-mark { position: absolute; left: 850px; top: 120px; width: 220px; height: 220px; }
#rv-h { position: absolute; left: 0; right: 0; top: 370px; text-align: center; font-size: 170px; font-weight: 700; letter-spacing: -.05em; line-height: 1; }
#rv-s { position: absolute; left: 0; right: 0; top: 572px; text-align: center; font-size: 70px; font-weight: 700; color: #1B6B5F; letter-spacing: -.03em; }
#rv-chips { position: absolute; left: 0; right: 0; top: 685px; display: flex; gap: 18px; justify-content: center; }
#rv-chips span { background: #0C2D29; color: #7DDCBF; font-size: 32px; font-weight: 700; padding: 10px 28px; border-radius: 999px; }
#rv-l { position: absolute; left: 160px; right: 160px; top: 790px; text-align: center; font-size: 40px; font-weight: 700; color: #3D5C56; }
#rv-note { position: absolute; left: 0; right: 0; top: 930px; text-align: center; font-size: 28px; color: #3D5C56; opacity: 0; }`);
  sfx('reveal', 'whoosh', 0.1, 0.4);
  sfx('reveal', 'impact', 0.45, 0.45, 1.6);
  sfx('reveal', 'pop', tChips, 0.3);
  sfx('reveal', 'pop', tChips + 0.25, 0.3);
}

// =============== 4. sell (sell.mp4) ===============
{
  const d = T.sell.dur, tMove = cue('sell', 'The pass moves'), tQ = cue('sell', 'a quarter today');
  const A = seg('sell', 2.6, 19.2, 0.3, tMove - 0.1);
  const B = seg('sell', 22.0, 33.9, tMove - 0.1, d);
  const fA0 = foc(WIN, 260, 60, 1400), fA1 = foc(WIN, 270, 370, 720), fB = foc(WIN, 1180, 700, 720);
  const tPrev = m2s(A, 13.3), tListed = m2s(B, sec('sell', 'toast: Listed'));
  S.sell = scene('sell', `${ttl('se', 1, 'A shop lists a pass')}
    <div class="chip" id="se-chip"><i></i>Live on Aevum testnet</div>
${win('se', [A, B])}
${tag('se-t1', '0.20 tUSD8 · 25% today, then 3 payments', 'testnet price, payments 2 min apart', `left:${WIN.x + 40}px;top:${WIN.y + WIN.h - 150}px`)}
${tag('se-t2', 'Listed: the pass is held by the Layby contract', 'list tx ' + short(TX.list, 10, 6), `left:${WIN.x + 40}px;top:${WIN.y + 40}px`, 'ink')}`, `
${ttlIn('se')}
fade('#se-chip', 0.3, 0.3);
tl.fromTo('#se-win', { opacity: 0, y: 60 }, { opacity: 1, y: 0, duration: 0.6, ease: 'expo.out' }, 0.2);
${camSet('se', fA0, 0)}
${camTo('se', fA1, tPrev - 0.5, 1.0)}
slide('#se-t1', ${tQ});
hide('#se-t1', ${r(tMove - 0.35)});
${camSet('se', fB, B.at)}
slide('#se-t2', ${r(Math.min(tListed, tMove + 0.9))});
`);
  sfx('sell', 'whoosh', 0.2, 0.35);
  sfx('sell', 'typing', m2s(A, 4.2), 0.2, 1.4);
  sfx('sell', 'pop', tQ, 0.35);
  sfx('sell', 'whoosh-short', tPrev - 0.5, 0.2);
  sfx('sell', 'pop', m2s(B, 24.2), 0.2);
  sfx('sell', 'pop', Math.min(tListed, tMove + 0.9), 0.45);
  sfx('sell', 'sparkle', Math.min(tListed, tMove + 0.9) + 0.1, 0.25);
}

// =============== 5. checkout (checkout.mp4) ===============
{
  const d = T.checkout.dur, tSign = cue('checkout', 'Her wallet signs'), tFirst = cue('checkout', 'and the first part');
  const A = seg('checkout', 4.0, 10.9, 0, tSign - 0.2);
  const B = seg('checkout', 10.9, 27.0, tSign - 0.2, tFirst + 0.3);
  const Cc = seg('checkout', 31.4, 36.2, tFirst + 0.3, d);
  const fA = foc(WIN, 260, 30, 1400), fB = foc(WIN, 560, 210, 1040), fC = foc(WIN, 440, 120, 1040);
  const sigs = ['signature 1 of 4', 'signature 2 of 4', 'signature 3 of 4', 'signature 4 of 4'].map((w) => m2s(B, sec('checkout', w)));
  const calls = [['One exact amount', '0.05 tUSD8 per signature', 'one exact amount'], ['Paid only to Layby', 'the token checks the payee', 'paid only to Layby'], ['Only inside its window', 'not before, not after', 'only valid inside']];
  S.checkout = scene('checkout', `${ttl('co', 2, 'Ada signs once per payment')}
    <div class="chip" id="co-chip"><i></i>Plan #10 · Aevum testnet</div>
${win('co', [A, B, Cc])}
${calls.map((c, i) => tag(`co-c${i}`, c[0], c[1], `left:${WIN.x + WIN.w - 470}px;top:${WIN.y + 60 + i * 150}px;width:430px`)).join('\n')}
${tag('co-t', 'Down payment taken in one transaction', short(TX.checkout, 10, 6), `left:${WIN.x + 40}px;top:${WIN.y + WIN.h - 150}px`, 'ink')}
${tag('co-no', 'No open allowance', 'nothing left over to spend', `left:${WIN.x + WIN.w - 470}px;top:${WIN.y + 60 + 3 * 150}px;width:430px`)}`, `
${ttlIn('co')}
fade('#co-chip', 0.3, 0.3);
${camSet('co', fA, 0)}
${camSet('co', fB, B.at)}
${calls.map((c, i) => `slide('#co-c${i}', ${cue('checkout', c[2].replace('paid only', 'paid only'))});`).join('\n')}
pop('#co-no', ${cue('checkout', "There's no open")});
tl.to('#co-c0, #co-c1, #co-c2, #co-no', { opacity: 0, duration: 0.2 }, ${r(Cc.at - 0.2)});
${camSet('co', fC, Cc.at)}
slide('#co-t', ${r(Cc.at + 0.4)});
`);
  sfx('checkout', 'whoosh-short', B.at, 0.25);
  sigs.forEach((t) => sfx('checkout', 'key', t, 0.45));
  calls.forEach((c) => sfx('checkout', 'pop', cue('checkout', c[2]), 0.25));
  sfx('checkout', 'click', m2s(B, sec('checkout', 'tx sent: checkoutWithAuths')) - 0.2, 0.5);
  sfx('checkout', 'pop', Cc.at + 0.4, 0.4);
}

// =============== 6. collect (collect.mp4) ===============
{
  const d = T.collect.dur, tGH = cue('collect', 'It runs on'), tKey = cue('collect', 'Its key pays');
  const A = seg('collect', 0.6, 8.2, 0, tGH - 0.3);
  const B = seg('collect', 16.2, 26.0, tGH - 0.3, d);
  const f = foc(WIN, 260, 170, 1400);
  const t1 = m2s(A, sec('collect', 'payment 1 collected')), t2 = m2s(B, sec('collect', 'payment 2 collected'));
  S.collect = scene('collect', `${ttl('cl', 3, 'Payments collect themselves')}
    <div class="chip" id="cl-chip"><i></i>Nobody clicks anything</div>
${win('cl', [A, B])}
${tag('cl-t1', 'Payment 1 collected', short(TX.c1, 10, 6), `left:${WIN.x + WIN.w - 520}px;top:${WIN.y + WIN.h - 150}px;width:480px`, 'ink')}
${tag('cl-t2', 'Payment 2 collected', short(TX.c2, 10, 6), `left:${WIN.x + WIN.w - 520}px;top:${WIN.y + WIN.h - 150}px;width:480px`, 'ink')}
${tag('cl-gh', 'Collected by the GitHub Actions collector', '9–13 s after each payment window opened', `left:${WIN.x + 40}px;top:${WIN.y + WIN.h - 150}px`)}
${tag('cl-key', 'Its key pays gas, nothing else', '', `left:${WIN.x + 40}px;top:${WIN.y + WIN.h - 260}px`)}`, `
${ttlIn('cl')}
fade('#cl-chip', 0.3, 0.3);
${camSet('cl', f, 0)}
slide('#cl-t1', ${r(t1 + 0.2)});
tl.set('#cl-t1', { opacity: 0 }, ${B.at});
slide('#cl-gh', ${tGH});
slide('#cl-t2', ${r(t2 + 0.2)});
slide('#cl-key', ${tKey});
`);
  sfx('collect', 'pop', t1, 0.45);
  sfx('collect', 'whoosh-short', B.at, 0.2);
  sfx('collect', 'pop', tGH, 0.3);
  sfx('collect', 'pop', t2, 0.45);
  sfx('collect', 'pop', tKey, 0.3);
}

// =============== 7. payoff (collect.mp4, payment 3 + paid off) ===============
{
  const d = T.payoff.dur, tEvery = cue('payoff', 'Every step');
  const A = seg('collect', 34.2, 40.6, 0, tEvery - 0.1);
  const B = seg('collect', 49.3, 54.0, tEvery - 0.1, d);
  const fA = foc(WIN, 260, 170, 1400), fB = foc(WIN, 260, 300, 1400);
  const tPaid = m2s(A, sec('collect', 'payment 3 collected'));
  S.payoff = scene('payoff', `${ttl('po', 4, 'Last payment: the pass is hers')}
    <div class="chip" id="po-chip"><i></i>Same transaction</div>
${win('po', [A, B])}
${tag('po-t', 'Paid off. Pass released to Ada', short(TX.c3, 10, 6), `left:${WIN.x + WIN.w - 600}px;top:${WIN.y + WIN.h - 150}px;width:560px`, 'ink')}`, `
${ttlIn('po')}
fade('#po-chip', 0.3, 0.3);
${camSet('po', fA, 0)}
slide('#po-t', ${r(tPaid + 0.15)});
${camSet('po', fB, B.at)}
`);
  sfx('payoff', 'impact', tPaid, 0.4, 1.4);
  sfx('payoff', 'sparkle', tPaid + 0.1, 0.4);
  sfx('payoff', 'whoosh-short', B.at, 0.2);
}

// =============== 8. safety montage ===============
{
  const d = T.safety.dur;
  const t1 = cue('safety', "A payment can't"), t2 = cue('safety', 'If Ada runs'), t3 = cue('safety', 'She can cancel'), t4 = cue('safety', 'or stop every');
  const PB = { x: 930, y: 250, w: 800, h: 450 };
  const D2 = { img: 'dashboard-refunds.png', at: r(t2 - 0.2), end: r(t3 - 0.2) }; // still from dashboard.webm 27.8 s (Refunds filter)
  const C3 = seg('collect', 9.6, 14.7, t3 - 0.2, d);
  const f2 = foc(PB, 280, 430, 760), f3 = foc(PB, 700, 560, 960);
  const rowFore = toScr(PB, f2, 290, 665, 560, 50);
  const f2b = foc(PB, 285, 520, 600), rowFore2 = toScr(PB, f2b, 290, 665, 560, 50), tPush = r(D2.at + 3.6);
  const bCancel = toScr(PB, f3, 750, 815, 415, 70), bStop = toScr(PB, f3, 1210, 815, 410, 70);
  const ROWS = [['Never early, never twice', 'each signature works once, in its own window'], ['Missed payment? Money back', 'refund minus a restock fee; the pass goes back'], ['Cancel any time', 'same refund rule, pass back to the shop'], ['Stop every future payment', 'cancel the signatures left in the token']];
  S.safety = scene('safety', `${ttl('sf', '', 'What could go wrong?')}
    <div id="sf-list">${ROWS.map(([a, b], i) => `<div class="sr" id="sf-r${i}"><div class="ck"><svg viewBox="0 0 24 24" width="30" height="30"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="#0C2D29" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></svg></div><div><div class="disp a">${esc(a)}</div><div class="b">${esc(b)}</div></div></div>`).join('')}</div>
    <div id="sf-p1">
      <div class="trk"><div class="wnd"><span>payment 2 window</span></div></div>
      <div class="ev" id="sf-e0" style="left:40px"><div class="x">✕</div>too early</div>
      <div class="ev ok" id="sf-e1" style="left:330px"><div class="x">✓</div>taken once</div>
      <div class="ev" id="sf-e2" style="left:560px"><div class="x">✕</div>taken twice</div>
    </div>
${win('sf2', [D2], PB)}
${win('sf3', [C3], PB)}
    ${hlBox('sf-hl2', rowFore)}
    ${hlBox('sf-hl2b', rowFore2)}
    ${hlBox('sf-hl3a', bCancel)}
    ${hlBox('sf-hl3b', bStop)}
    <div id="sf-num" style="opacity:0" data-hold><div class="lab3">Real test plan #2 · payment missed · foreclosed</div>
      <div class="nums"><div><b class="disp">${(+fcPaid[1]).toFixed(2)}</b><span>paid in</span></div><div><b class="disp mint">${fc[1]}</b><span>refunded to buyer</span></div><div><b class="disp">${fc[2]}</b><span>restock fee</span></div><div><b class="disp">Pass</b><span>back to the shop</span></div></div>
      <div class="mono tx">${short(fcTx[1], 10, 6)} · tUSD8</div></div>
    <div class="sfc" id="sf-c1" style="left:930px">Cancel plan<span>refund, pass back</span></div>
    <div class="sfc" id="sf-c2" style="left:1345px">Stop future payments<span>signatures cancelled</span></div>`, `
${ttlIn('sf', 0.1, false)}
${ROWS.map((_, i) => `tl.fromTo('#sf-r${i}', { opacity: 0, x: -30 }, { opacity: 1, x: 0, duration: 0.5, ease: 'expo.out' }, ${[t1, t2, t3, t4][i]}); tl.fromTo('#sf-r${i} .ck', { scale: 0 }, { scale: 1, duration: 0.4, ease: 'back.out(2)' }, ${r([t1, t2, t3, t4][i] + 0.15)});`).join('\n')}
${[1, 2].map((i) => `tl.to('#sf-r${i - 1}', { opacity: 0.4, duration: 0.3 }, ${r([t2, t3][i - 1])});`).join('\n')}
tl.fromTo('#sf-p1', { opacity: 0, y: 30 }, { opacity: 1, y: 0, duration: 0.5, ease: 'expo.out' }, ${r(t1)});
${[0, 1, 2].map((i) => `pop('#sf-e${i}', ${r(t1 + 0.6 + i * 0.6)});`).join('\n')}
hide('#sf-p1', ${r(t2 - 0.35)});
${camSet('sf2', f2, 0)}
tl.fromTo('#sf2-win', { opacity: 0 }, { opacity: 1, duration: 0.25 }, ${r(D2.at)});
fade('#sf-hl2', ${r(D2.at + 0.8)}, 0.2);
rise('#sf-num', ${r(D2.at + 1.4)});
hide('#sf-hl2', ${r(tPush - 0.2)}, 0.15);
${camTo('sf2', f2b, tPush, 0.9)}
fade('#sf-hl2b', ${r(tPush + 0.95)}, 0.2);
tl.to('#sf2-win, #sf-hl2b, #sf-num', { opacity: 0, duration: 0.2 }, ${r(C3.at - 0.2)});
${camSet('sf3', f3, 0)}
tl.fromTo('#sf3-win', { opacity: 0 }, { opacity: 1, duration: 0.25 }, ${r(C3.at)});
fade('#sf-hl3a', ${r(t3 + 0.2)}, 0.2);
rise('#sf-c1', ${r(t3 + 0.2)});
rise('#sf-c2', ${r(t4)});
fade('#sf-hl3b', ${r(t4)}, 0.2);
`, `#sf-list { position: absolute; left: 190px; top: 230px; width: 700px; }
.sr { display: flex; gap: 22px; align-items: flex-start; margin-bottom: 44px; opacity: 0; }
.ck { width: 52px; height: 52px; border-radius: 50%; background: #7DDCBF; display: grid; place-items: center; flex: none; margin-top: 2px; }
.sr .a { font-size: 44px; font-weight: 700; letter-spacing: -.025em; line-height: 1.1; }
.sr .b { font-size: 28px; color: #3D5C56; margin-top: 8px; }
#sf-p1 { position: absolute; left: 930px; top: 300px; width: 800px; height: 360px; background: #fff; border-radius: 24px; box-shadow: 0 0 0 1.5px rgba(12,45,41,.12), 0 40px 80px -40px rgba(12,45,41,.45); opacity: 0; }
.trk { position: absolute; left: 40px; right: 40px; top: 80px; height: 14px; border-radius: 7px; background: rgba(12,45,41,.12); }
.wnd { position: absolute; left: 250px; width: 300px; top: -36px; height: 86px; border-radius: 14px; background: rgba(125,220,191,.35); border: 3px solid #1B6B5F; }
.wnd span { position: absolute; left: 0; right: 0; top: -46px; text-align: center; font-size: 28px; font-weight: 700; color: #1B6B5F; white-space: nowrap; }
.ev { position: absolute; top: 190px; width: 200px; text-align: center; font-size: 30px; font-weight: 700; color: #B23A2E; opacity: 0; }
.ev .x { width: 64px; height: 64px; margin: 0 auto 12px; border-radius: 50%; background: #B23A2E; color: #fff; display: grid; place-items: center; font-size: 34px; }
.ev.ok { color: #1B6B5F; }
.ev.ok .x { background: #1B6B5F; }
#sf2-win, #sf3-win { opacity: 0; }
.sfc { position: absolute; top: 730px; width: 385px; background: #0C2D29; color: #EEF4F1; border-radius: 18px; padding: 18px 24px; font-family: 'Familjen Grotesk', sans-serif; font-size: 34px; font-weight: 700; opacity: 0; }
.sfc span { display: block; font-family: 'Atkinson Hyperlegible', sans-serif; font-size: 28px; font-weight: 400; color: #A0C0B7; margin-top: 4px; }
#sf-num { position: absolute; left: 930px; top: 730px; width: 800px; background: #0C2D29; color: #EEF4F1; border-radius: 22px; padding: 24px 30px; }
.lab3 { font-size: 28px; color: #A0C0B7; font-weight: 700; }
.nums { display: flex; justify-content: space-between; margin-top: 12px; }
.nums b { display: block; font-size: 52px; line-height: 1; }
.nums b.mint { color: #7DDCBF; }
.nums span { font-size: 28px; color: #A0C0B7; }
#sf-num .tx { font-size: 28px; color: #7DDCBF; margin-top: 12px; }`);
  [t1, t2, t3, t4].forEach((t) => sfx('safety', 'pop', t + 0.15, 0.4));
  [0, 1, 2].forEach((i) => sfx('safety', 'key', t1 + 0.6 + i * 0.6, 0.35));
  sfx('safety', 'whoosh-short', t2 - 0.2, 0.25);
  sfx('safety', 'whoosh-short', t3 - 0.2, 0.25);
}

// =============== 9. account (account.mp4) ===============
{
  const d = T.account.dur, tKey = cue('account', 'The collector holds'), tOnly = cue('account', 'it can only call'), tRev = cue('account', 'and Ada can revoke');
  const A = seg('account', 19.6, 26.4, 0, tKey - 0.1);
  const B = seg('account', 40.8, 47.3, tKey - 0.1, tRev - 0.2);
  const Cc = seg('account', 47.5, 52.3, tRev - 0.2, d);
  const fA = foc(WIN, 440, 250, 1040), fB = foc(WIN, 260, 380, 1400), fC = foc(WIN, 560, 300, 800);
  const LIM = [['only payNext', 'pay next'], ['only plan 11', 'inside the plan'], ['only inside its dates', "inside the plan's dates"], ['capped gas', 'with capped gas']];
  const keyRow = toScr(WIN, fB, 280, 556, 1360, 80);
  S.account = scene('account', `${ttl('ac', 5, 'Smart account: one click')}
    <div class="chip" id="ac-chip"><i></i>Plan #11 · Aevum testnet</div>
${win('ac', [A, B, Cc])}
${tag('ac-t', 'One transaction, not four signatures', 'approve · start · give the collector a key', `left:${WIN.x + 40}px;top:${WIN.y + WIN.h - 150}px`, 'ink')}
    ${hlBox('ac-hl', keyRow)}
    <div id="ac-lim">${LIM.map(([l], i) => `<span id="ac-l${i}">${esc(l)}</span>`).join('')}</div>`, `
${ttlIn('ac')}
fade('#ac-chip', 0.3, 0.3);
${camSet('ac', fA, 0)}
slide('#ac-t', ${r(cue('account', 'one click') + 0.2)});
tl.set('#ac-t', { opacity: 0 }, ${B.at});
${camSet('ac', fB, B.at)}
fade('#ac-hl', ${r(B.at + 0.6)}, 0.2);
${LIM.map(([, p], i) => `pop('#ac-l${i}', ${cue('account', p)});`).join('\n')}
tl.set('#ac-hl, #ac-lim', { opacity: 0 }, ${Cc.at});
${camSet('ac', fC, Cc.at)}
`, `#ac-lim { position: absolute; left: ${WIN.x + 40}px; right: ${1920 - WIN.x - WIN.w + 40}px; top: ${WIN.y + WIN.h - 120}px; display: flex; gap: 16px; }
#ac-lim span { background: #0C2D29; color: #7DDCBF; font-size: 32px; font-weight: 700; padding: 14px 26px; border-radius: 14px; opacity: 0; white-space: nowrap; box-shadow: 0 20px 40px -20px rgba(12,45,41,.6); }`);
  sfx('account', 'whoosh-short', 0.1, 0.25);
  sfx('account', 'click', m2s(A, 20.5), 0.5);
  sfx('account', 'whoosh-short', B.at, 0.2);
  LIM.forEach(([, p]) => sfx('account', 'pop', cue('account', p), 0.3));
  sfx('account', 'click', m2s(Cc, 47.7), 0.5);
}

// =============== 10. proof (explorer.mp4) ===============
{
  const d = T.proof.dur, tFlow = cue('proof', 'and every flow');
  const A = seg('explorer', 4.0, 11.2, 0, tFlow - 0.1);
  const B = seg('explorer', 13.6, 20.6, tFlow - 0.1, d);
  const fA = foc(WIN, 240, 0, 1100), fB = foc(WIN, 240, 150, 1100);
  S.proof = scene('proof', `${ttl('pr', '', 'Verified on the Aevum explorer')}
    <div class="chip" id="pr-chip"><i></i>chain ${log.chainId}</div>
${win('pr', [A, B])}
    <div class="tag" id="pr-addr" style="left:${WIN.x + 40}px;top:${WIN.y + WIN.h - 220}px;opacity:0" data-layout-allow-overlap><b>Contracts</b><div class="ad mono"><em>Layby</em>${LAYBY}</div><div class="ad mono"><em>DemoPass</em>${DEMOPASS}</div><div class="ad mono"><em>tUSD8</em>${TOKEN}</div></div>
${tag('pr-tx', 'checkoutWithAuths · Success', short(TX.checkout, 10, 6), `left:${WIN.x + WIN.w - 560}px;top:${WIN.y + WIN.h - 150}px;width:520px`, 'ink')}`, `
${ttlIn('pr', 0.1, false)}
fade('#pr-chip', 0.3, 0.3);
${camSet('pr', fA, 0)}
slide('#pr-addr', ${r(cue('proof', 'The contracts') + 0.3)});
tl.to('#pr-addr', { opacity: 0, duration: 0.2 }, ${r(B.at - 0.2)});
${camSet('pr', fB, B.at)}
slide('#pr-tx', ${r(B.at + 0.5)});
`, `.ad { font-size: 28px; color: #1B6B5F; margin-top: 6px; } .ad em { font-style: normal; font-family: 'Atkinson Hyperlegible', sans-serif; font-weight: 700; color: #3D5C56; display: inline-block; width: 170px; }`);
  sfx('proof', 'pop', cue('proof', 'The contracts') + 0.3, 0.35);
  sfx('proof', 'whoosh-short', B.at, 0.2);
  sfx('proof', 'pop', B.at + 0.5, 0.35);
}

// =============== 11. pitch ===============
{
  const d = T.pitch.dur;
  const PB = { x: 1000, y: 250, w: 760, h: 428 };
  const L = seg('landing', 0.3, 23.0, 0.2, d);
  const fL = foc(PB, 240, 0, 1440);
  const tNo = cue('pitch', 'No loans'), tM = cue('pitch', 'Merchants'), tFee = cue('pitch', 'and Layby earns'), tNext = cue('pitch', 'Next,'), tPm = cue('pitch', 'and a paymaster');
  S.pitch = scene('pitch', `    <div id="pi-col">
      <h2 class="disp" id="pi-h">${words('Layaway, not credit.')}</h2>
      <div class="pl" id="pi-l1">No loans. No credit check.</div>
      <div class="pl" id="pi-l2">Merchants get a new way to sell.</div>
      <div class="pl big" id="pi-l3"><b class="disp">1%</b> of each completed plan</div>
      <div class="nx" id="pi-nx">Next</div>
      <div class="pl" id="pi-l4"><i>→</i>Lender pool: the item on day one</div>
      <div class="pl" id="pi-l5"><i>→</i>Paymaster: no gas needed</div>
    </div>
${win('pi', [L], PB)}
    <div id="pi-cap">layby-pay.vercel.app, live</div>`, `
words('#pi-h', 0.25);
${camSet('pi', fL, 0)}
tl.fromTo('#pi-win', { opacity: 0, x: 60 }, { opacity: 1, x: 0, duration: 0.7, ease: 'expo.out' }, 0.2);
fade('#pi-cap', 0.8, 0.3);
rise('#pi-l1', ${tNo});
rise('#pi-l2', ${tM});
rise('#pi-l3', ${tFee});
rise('#pi-nx', ${r(tNext - 0.1)});
rise('#pi-l4', ${r(tNext + 0.15)});
rise('#pi-l5', ${tPm});
`, `#pi-col { position: absolute; left: 190px; top: 200px; width: 780px; }
#pi-h { font-size: 88px; font-weight: 700; letter-spacing: -.045em; line-height: 1; margin-bottom: 34px; }
.pl { font-size: 40px; font-weight: 700; margin-top: 18px; opacity: 0; }
.pl.big b { font-size: 76px; color: #1B6B5F; letter-spacing: -.04em; margin-right: 8px; }
.pl i { font-style: normal; color: #1B6B5F; margin-right: 14px; }
.nx { display: inline-block; margin-top: 46px; font-size: 28px; font-weight: 700; letter-spacing: .12em; text-transform: uppercase; color: #3D5C56; border-bottom: 5px solid #7DDCBF; padding-bottom: 4px; opacity: 0; }
#pi-cap { position: absolute; left: 1000px; top: 700px; width: 760px; text-align: center; font-size: 28px; color: #3D5C56; opacity: 0; }`);
  sfx('pitch', 'whoosh', 0.2, 0.3);
  [tNo, tM, tFee, tNext + 0.15, tPm].forEach((t) => sfx('pitch', 'pop', t, 0.25));
}

// =============== 12. end ===============
{
  S.end = scene('end', `    <div id="o-mark">${MARK(200)}</div>
    <h1 class="disp" id="o-h">${words('Layby. Pay for it in parts.')}</h1>
    <div id="o-url" class="disp">layby-pay.vercel.app</div>
    <div id="o-gh" class="mono">github.com/David07-ade/layby</div>`, `
tl.fromTo('#o-mark', { opacity: 0, scale: 0.5 }, { opacity: 1, scale: 1, duration: 0.7, ease: 'back.out(1.6)' }, 0.1);
tl.fromTo('#o-mark .ring', { rotation: -200 }, { rotation: 0, duration: 1.1, ease: 'expo.out' }, 0.1);
words('#o-h', ${cue('end', 'Layby')});
tl.fromTo('#o-url', { opacity: 0, y: 24 }, { opacity: 1, y: 0, duration: 0.5, ease: 'expo.out' }, ${r(cue('end', 'Layby') + 1.0)});
fade('#o-gh', ${r(cue('end', 'Layby') + 1.4)}, 0.4);
`, `#o-mark { position: absolute; left: 860px; top: 200px; width: 200px; height: 200px; }
#o-h { position: absolute; left: 0; right: 0; top: 460px; text-align: center; font-size: 112px; font-weight: 700; letter-spacing: -.045em; line-height: 1; }
#o-url { position: absolute; left: 610px; width: 700px; top: 650px; text-align: center; background: #0C2D29; color: #7DDCBF; font-size: 48px; font-weight: 700; padding: 18px 0; border-radius: 18px; }
#o-gh { position: absolute; left: 0; right: 0; top: 800px; text-align: center; font-size: 34px; color: #3D5C56; }`);
  sfx('end', 'whoosh', 0.1, 0.35);
  sfx('end', 'impact', 0.45, 0.35, 1.6);
  sfx('end', 'pop', cue('end', 'Layby') + 1.0, 0.35);
}

fs.mkdirSync(path.join(D, 'compositions'), { recursive: true });
for (const f of fs.readdirSync(path.join(D, 'compositions'))) fs.unlinkSync(path.join(D, 'compositions', f));
for (const [id, html] of Object.entries(S)) fs.writeFileSync(path.join(D, 'compositions', id + '.html'), html);

// ---- music bed: 124 bpm source looped on a bar boundary, cut to the film, faded out ----
const BED = path.join(D, 'assets/bgm/bed.mp3');
const bedLen = fs.existsSync(BED) ? dur(BED) : 0;
if (Math.abs(bedLen - TOTAL) > 0.1) {
  const SRC = 'C:/Users/D/repro-fix-video/assets/bgm/source-135s.mp3';
  const DOWN = 7.741565, BAR = 240 / 124; // first downbeat (end of the source's lead-in silence), one bar
  const a0 = DOWN, aLen = 53 * BAR, b0 = DOWN + 12 * BAR, b1 = DOWN + 60 * BAR; // bar 52 crossfades into bar 12 (same phrase position)
  execSync(`ffmpeg -v error -y -i "${SRC}" -filter_complex "[0:a]atrim=${a0}:duration=${aLen},asetpts=PTS-STARTPTS[a];[0:a]atrim=${b0}:${b1},asetpts=PTS-STARTPTS[b];[a][b]acrossfade=d=${BAR}:c1=tri:c2=tri,atrim=0:${TOTAL},afade=t=in:d=0.3,afade=t=out:st=${r(TOTAL - 3.5)}:d=3.5[o]" -map "[o]" -c:a libmp3lame -b:a 192k "${BED}"`);
}

// ---- sound: voice, music bed, effects placed so their peak lands one frame after the picture ----
const FR = 1 / 30;
const PEAK = { pop: 0.12, click: 0.073, whoosh: 0.162, 'whoosh-short': 0.162, impact: 0.073, riser: 3.472, typing: 0.454, key: 0.076, sparkle: 0.027 };
const FILE = { pop: 'pop', click: 'click', whoosh: 'whoosh', 'whoosh-short': 'whoosh-short', impact: 'impact-bass-1', riser: 'riser', typing: 'typing', key: 'key-press', sparkle: 'sparkle' };
const LEN = { pop: 0.72, click: 0.366, whoosh: 0.575, 'whoosh-short': 0.575, impact: 2.116, riser: 10.032, typing: 1.5, key: 0.4, sparkle: 1.802 };
const audio = [];
let ai = 0;
audio.push(`      <audio id="bed" class="clip" src="assets/bgm/bed.mp3" data-start="0" data-duration="${TOTAL}" data-track-index="2" data-volume="0.15"></audio>`);
for (const id of ORDER) audio.push(`      <audio id="vo-${id}" class="clip" src="assets/voice/${id}.wav" data-start="${r(T[id].start + LEAD)}" data-duration="${r(V[id])}" data-track-index="3" data-volume="1"></audio>`);
const seen = new Set();
for (const s of SFX) {
  const key = s.kind + '@' + r(T[s.scene].start + s.t); if (seen.has(key)) continue; seen.add(key);
  const len = Math.min(s.len || LEN[s.kind], LEN[s.kind]);
  let st = r(T[s.scene].start + s.t + FR - PEAK[s.kind]); let ms = 0;
  if (st < 0) { ms = r(-st); st = 0; }
  audio.push(`      <audio id="fx${++ai}-${s.kind}" class="clip" src="assets/sfx/${FILE[s.kind]}.mp3" data-start="${st}"${ms ? ` data-media-start="${ms}"` : ''} data-duration="${r(len - ms)}" data-track-index="${10 + ai}" data-volume="${s.vol}"></audio>`);
}
const hosts = ORDER.map((id) => `      <div id="${id}" data-composition-id="${id}" data-composition-src="compositions/${id}.html" data-start="${T[id].start}" data-duration="${T[id].dur}" data-track-index="1" data-track-kind="graphics" data-width="1920" data-height="1080"></div>`).join('\n');

fs.writeFileSync(path.join(D, 'index.html'), `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=1920, height=1080" />
    <script src="https://cdn.jsdelivr.net/npm/gsap@3.15.0/dist/gsap.min.js"></script>
    <style>
      * { margin: 0; padding: 0; box-sizing: border-box; }
      html, body { margin: 0; width: 1920px; height: 1080px; overflow: hidden; background: #EEF4F1; }
      #bg { position: absolute; inset: 0; background: #EEF4F1; }
    </style>
  </head>
  <body>
    <div id="root" data-composition-id="main" data-start="0" data-duration="${TOTAL}" data-width="1920" data-height="1080">
      <div id="bg"></div>
${hosts}
${audio.join('\n')}
    </div>
    <script>
      window.__timelines = window.__timelines || {};
      const tl = gsap.timeline({ paused: true });
      window.__timelines["main"] = tl;
    </script>
  </body>
</html>
`);
console.log('total', TOTAL, 's');
for (const id of ORDER) console.log(id.padEnd(9), 'start', String(T[id].start).padStart(7), 'dur', T[id].dur);
console.log('sfx', SFX.length);
