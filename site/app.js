// Layby site: hash router, header and wallet state. Pages live in pages/*.js and register on window.LaybyPages.
(function () {
  const { h, $, $$ } = window.LaybyUI;
  const F = window.LaybyFormat;
  const params = new URLSearchParams(location.search);
  const DEMO = params.get("demo") === "1";
  window.LAYBY_DEMO = DEMO;
  const isLocal = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);

  const ROUTES = [
    [/^\/?$/, "shop", "shop"],
    [/^\/buy\/(\d+)$/, "buy", "shop"],
    [/^\/plans$/, "plans", "plans"],
    [/^\/plan\/(\d+)$/, "plan", "plans"],
    [/^\/sell$/, "sell", "sell"],
    [/^\/account$/, "account", "account"],
  ];

  let timers = [];
  let renderSeq = 0;

  function loadScript(src) {
    return new Promise((resolve) => {
      const s = document.createElement("script");
      s.src = src;
      s.onload = resolve;
      s.onerror = resolve; // optional file
      document.head.appendChild(s);
    });
  }

  const deployed = () => DEMO || !!window.LAYBY.layby;
  const api = () => (DEMO ? window.LaybyDemo : window.LaybyLive);

  function me() {
    if (DEMO) return window.LaybyDemo.me;
    const w = window.LaybyChain.current();
    return w && w.signer ? w.address : null;
  }

  function renderWallet() {
    const slot = $("#wallet");
    if (DEMO) {
      slot.innerHTML = h`<span class="wallet-pill" title="${me()}"><span class="wdot" aria-hidden="true"></span>Demo wallet ${F.short(me())}</span>`.s;
      return;
    }
    const w = window.LaybyChain.current();
    if (w && w.signer) {
      slot.innerHTML = h`<button class="wallet-pill" id="wallet-btn" title="Disconnect"><span class="wdot" aria-hidden="true"></span>${F.short(w.address)}</button>`.s;
      $("#wallet-btn").onclick = () => window.LaybyChain.disconnect();
    } else if (w && w.wrongChain) {
      slot.innerHTML = h`<button class="btn btn-small" id="wallet-btn">Switch to Aevum</button>`.s;
      $("#wallet-btn").onclick = () => connect();
    } else {
      slot.innerHTML = h`<button class="btn btn-small" id="wallet-btn">Connect wallet</button>`.s;
      $("#wallet-btn").onclick = () => connect();
    }
  }

  async function connect() {
    try { await window.LaybyChain.connect(); }
    catch (e) { flash(window.LaybyErrors.friendly(e)); }
  }

  function flash(text) {
    const el = $("#flash");
    el.textContent = text;
    el.hidden = false;
    clearTimeout(flash.t);
    flash.t = setTimeout(() => { el.hidden = true; }, 6000);
  }

  function match() {
    const path = location.hash.replace(/^#/, "") || "/";
    for (const [re, page, nav] of ROUTES) {
      const m = path.match(re);
      if (m) return { page, nav, args: m.slice(1) };
    }
    return { page: "notfound", nav: "", args: [] };
  }

  function notDeployed(view) {
    view.innerHTML = h`<section class="empty-state">
      <h1>Contracts not deployed yet</h1>
      <p>Layby's contracts aren't on Aevum testnet yet, so there's nothing to buy or sell here today.</p>
      <p>You can look around with sample data instead. Nothing in the sample touches the chain.</p>
      <p><a class="btn" href="?demo=1#/">Open the sample</a></p>
    </section>`.s;
  }

  async function render() {
    timers.forEach(clearInterval);
    timers = [];
    const seq = ++renderSeq;
    const { page, nav, args } = match();
    $$(".nav a").forEach((a) => {
      if (a.dataset.nav === nav) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    });
    renderWallet();
    const view = $("#view");
    if (!deployed() && page !== "notfound") { notDeployed(view); return; }
    const fn = window.LaybyPages[page];
    const ctx = {
      api: api(), demo: DEMO, me: me(), view, args, flash,
      stale: () => seq !== renderSeq,
      connect, refresh: render,
      go: (hash) => { if (location.hash === hash) render(); else location.hash = hash; },
      every: (ms, f) => timers.push(setInterval(() => { if (seq === renderSeq) f(); }, ms)),
    };
    view.setAttribute("aria-busy", "true");
    // Reads come straight from Aevum and can take a few seconds; say so instead of showing a blank page.
    if (!DEMO) view.innerHTML = h`<section class="empty-state loading"><p>Reading from Aevum…</p></section>`.s;
    try {
      await fn(ctx);
    } catch (e) {
      if (seq !== renderSeq) return;
      view.innerHTML = h`<section class="empty-state"><h1>This page couldn't load</h1>
        <p>${window.LaybyErrors.friendly(e)}</p><p><button class="btn" id="retry">Try again</button></p></section>`.s;
      $("#retry").onclick = render;
      console.warn("[layby]", e);
    } finally {
      view.removeAttribute("aria-busy");
      window.LaybyUI.fitRails(view);
    }
    if (seq === renderSeq && document.activeElement === document.body) {
      const h1 = view.querySelector("h1");
      if (h1 && renderSeq > 1) { h1.setAttribute("tabindex", "-1"); h1.focus({ preventScroll: true }); }
    }
  }

  window.LaybyPages = window.LaybyPages || {};
  window.LaybyPages.notfound = async ({ view }) => {
    view.innerHTML = h`<section class="empty-state"><h1>There's nothing at this address</h1>
      <p><a class="btn" href="#/">Go to the shop</a></p></section>`.s;
  };

  async function boot() {
    if (isLocal && !DEMO) await loadScript("config.local.js");
    if (DEMO) {
      document.body.classList.add("is-demo");
      $("#demo-band").hidden = false;
      $("#demo-band").innerHTML = h`Sample data. Nothing here touches the chain. <a href="${location.pathname}#/">Leave the sample</a>`.s;
    } else {
      window.LaybyChain.onChange(() => render());
      if (localStorage.getItem("layby.connected")) await window.LaybyChain.reconnectQuietly();
    }
    $("#footer-net").innerHTML = h`${window.LAYBY.chainName}, chain ${window.LAYBY.chainId}. Payments in tUSD8 at <a class="ext" href="${window.LaybyUI.addrUrl(window.LAYBY.token)}" target="_blank" rel="noopener">${F.short(window.LAYBY.token)}</a>.`.s;
    window.addEventListener("hashchange", render);
    render();
  }

  boot();
})();
