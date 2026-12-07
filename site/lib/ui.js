// Small DOM helpers, the schedule rail, and the action log that shows pending → confirmed → error.
(function () {
  const F = window.LaybyFormat;
  const cfg = () => window.LAYBY;

  // Tagged template that escapes every interpolation unless it is raw(...) or an array of those.
  class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
  const raw = (s) => new Raw(String(s));
  const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  function val(v) {
    if (v == null || v === false) return "";
    if (v instanceof Raw) return v.s;
    if (Array.isArray(v)) return v.map(val).join("");
    return esc(v);
  }
  function h(strings, ...vals) {
    let out = strings[0];
    vals.forEach((v, i) => { out += val(v) + strings[i + 1]; });
    return raw(out);
  }

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const tok = (v) => F.units(v, cfg().tokenDecimals) + " tUSD8";
  const txUrl = (hash) => `${cfg().explorer}/tx/${hash}`;
  const addrUrl = (a) => `${cfg().explorer}/address/${a}`;
  const txLink = (hash, text) => h`<a class="ext" href="${txUrl(hash)}" target="_blank" rel="noopener">${text || "View on explorer"}</a>`;
  const addrLink = (a) => h`<a class="ext mono-ish" href="${addrUrl(a)}" target="_blank" rel="noopener">${F.short(a)}</a>`;

  const STATE_TEXT = {
    now: "Due at checkout", paid: "Collected", upcoming: "Upcoming",
    grace: "In grace", missed: "Missed", void: "Not charged",
  };

  // The rail: stations placed by real due time, a filled track up to "now", and the item at the end.
  function rail(rows, nowAt, opts = {}) {
    const last = rows.length - 1;
    const stations = rows.map((r) => {
      const label = r.k === 0 ? "Down payment" : `Payment ${r.k} of ${last}`;
      const when = r.k === 0 ? (r.state === "now" ? "today" : "at checkout") : F.when(r.validAfter);
      let note = STATE_TEXT[r.state];
      if (r.state === "grace") note = `In grace, pay by ${F.when(r.validBefore)}`;
      if (r.state === "missed") note = `Missed, window closed ${F.when(r.validBefore)}`;
      return h`<li class="st st-${r.state}${r.k === 0 ? " st-first" : ""}${r.k === last ? " st-last" : ""}" style="--at:${(r.at * 100).toFixed(2)}%">
        <span class="dot" aria-hidden="true">${raw(DOT[r.state] || "")}</span>
        <span class="st-body">
          <span class="st-amt">${tok(r.amount)}</span>
          <span class="st-when"><span class="st-lbl">${label}<span class="sr">,</span></span> <span class="st-date">${when.charAt(0).toUpperCase() + when.slice(1)}</span></span>
          <span class="st-note">${note}${r.tx ? h`. ${txLink(r.tx, "Receipt")}` : ""}</span>
        </span>
      </li>`;
    });
    const done = opts.released;
    const dense = rows.length > 6;
    const pin = opts.showNow && nowAt > 0 && nowAt < 1;
    return h`<div class="rail-wrap${opts.big ? " big" : ""}${dense ? " dense" : ""}${opts.animate ? " animate" : ""}" style="--now:${(nowAt * 100).toFixed(2)}%">
      <ol class="rail" aria-label="Payment schedule">${stations}${pin ? h`<li class="now-pin" aria-hidden="true"><span>Now</span></li>` : ""}</ol>
      <div class="rail-end${done ? " released" : ""}">
        <span class="tag" aria-hidden="true">${raw(TAG)}</span>
        <span>${done ? "Released to you" : opts.endText || "Yours on the last payment"}</span>
      </div>
    </div>`;
  }
  const DOT = {
    paid: '<svg viewBox="0 0 20 20"><path d="M5 10.5l3.2 3.2L15 7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    missed: '<svg viewBox="0 0 20 20"><path d="M6.5 6.5l7 7M13.5 6.5l-7 7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>',
    now: '<svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="3.4" fill="currentColor"/></svg>',
  };
  const TAG = '<svg viewBox="0 0 24 24"><path d="M3 12.2V4.5A1.5 1.5 0 0 1 4.5 3h7.7l8.8 8.8-9.2 9.2L3 12.2z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><circle cx="8" cy="8" r="1.7" fill="currentColor"/></svg>';

  // Split bar for listings: the down payment and each instalment as proportional segments.
  function split(rows) {
    const total = rows.reduce((a, r) => a + Number(r.amount), 0) || 1;
    return h`<div class="split" aria-hidden="true">${rows.map((r) =>
      h`<span class="seg seg-${r.state}" style="flex-grow:${(Number(r.amount) / total * 100).toFixed(3)}"></span>`)}</div>`;
  }

  // Action log. Each step shows a line that moves through: waiting → sent (tx link) → confirmed, or an error.
  function log(el) {
    el.classList.add("log");
    el.setAttribute("aria-live", "polite");
    function line(text) {
      const li = document.createElement("div");
      li.className = "ln ln-wait";
      li.innerHTML = h`<span class="ln-dot" aria-hidden="true"></span><span class="ln-text">${text}</span><span class="ln-link"></span>`.s;
      el.appendChild(li);
      const set = (state, t, link) => {
        li.className = "ln ln-" + state;
        if (t != null) li.querySelector(".ln-text").textContent = t;
        if (link) li.querySelector(".ln-link").innerHTML = link.s;
      };
      return set;
    }
    return {
      clear() { el.innerHTML = ""; },
      note(text) { const set = line(text); set("ok"); },
      async sign(text, fn) {
        const set = line(text + " Check your wallet.");
        try { const r = await fn(); set("ok", text + " Signed."); return r; }
        catch (e) { set("err", text); throw e; }
      },
      async tx(text, fn) {
        const set = line(text + " Confirm in your wallet.");
        let resp;
        try { resp = await fn(); }
        catch (e) { set("err", text); throw e; }
        set("wait", text + " Sent, waiting for confirmation.", txLink(resp.hash));
        try {
          const rc = await resp.wait();
          if (rc && rc.status === 0) throw Object.assign(new Error("reverted"), { code: "CALL_EXCEPTION", receipt: rc });
          set("ok", text + " Confirmed.", txLink(resp.hash));
          return rc;
        } catch (e) { set("err", text + " Failed.", txLink(resp.hash)); throw e; }
      },
      error(err, ctx) {
        const div = document.createElement("p");
        div.className = "ln-error";
        div.setAttribute("role", "alert");
        div.textContent = window.LaybyErrors.friendly(err, ctx);
        el.appendChild(div);
        if (window.console && !window.LAYBY_DEMO) console.warn("[layby]", err);
      },
    };
  }

  // Runs an action with a button busy state and the log; returns true on success.
  async function act(btn, logEl, fn, ctx) {
    const L = log(logEl);
    L.clear();
    const prev = btn && btn.textContent;
    if (btn) { btn.disabled = true; btn.setAttribute("aria-busy", "true"); }
    try { await fn(L); return true; }
    catch (e) { L.error(e, typeof ctx === "function" ? ctx() : ctx); return false; }
    finally { if (btn) { btn.disabled = false; btn.removeAttribute("aria-busy"); btn.textContent = prev; } }
  }

  // Switch each rail to its vertical form when its stations (about 150px each, plus the end tag) won't fit across.
  function fitRails(root = document) {
    $$(".rail-wrap", root).forEach((w) => {
      const n = w.querySelectorAll(".st").length;
      w.classList.toggle("vertical", w.classList.contains("dense") || w.clientWidth < n * 150 + 250);
    });
  }
  let fitTimer;
  window.addEventListener("resize", () => { clearTimeout(fitTimer); fitTimer = setTimeout(() => fitRails(), 80); });

  // A smart account pays its own gas to the EntryPoint when the collector submits an instalment (no paymaster).
  const MIN_ACCOUNT_GAS = 20_000_000_000_000_000n; // 0.02 tQDAY

  window.LaybyUI = { MIN_ACCOUNT_GAS, h, raw, esc, $, $$, tok, txUrl, txLink, addrLink, addrUrl, rail, split, log, act, fitRails, STATE_TEXT };
})();
