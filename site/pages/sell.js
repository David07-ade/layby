// #/sell — for sellers: mint a demo pass, list it with a plan, and follow listings and earnings.
(function () {
  const { h, $, tok, act, rail, raw } = window.LaybyUI;
  const F = window.LaybyFormat;
  const S = window.LaybySchedule;
  window.LaybyPages = window.LaybyPages || {};

  const PRESETS = [
    { key: "demo4", label: "Demo: 4 payments, 2 min apart", count: 4, interval: 120, grace: 90, downPct: 25 },
    { key: "demo3", label: "Demo: 3 payments, 3 min apart", count: 3, interval: 180, grace: 120, downPct: 20 },
    { key: "weekly", label: "3 weekly payments", count: 3, interval: 604800, grace: 259200, downPct: 25 },
    { key: "monthly", label: "4 monthly payments", count: 4, interval: 2592000, grace: 604800, downPct: 20 },
  ];
  const INTERVALS = [[120, "2 min"], [180, "3 min"], [300, "5 min"], [3600, "1 hour"], [86400, "1 day"], [604800, "1 week"], [2592000, "30 days"]];

  function read(form) {
    const d = new FormData(form);
    const name = String(d.get("name") || "").trim();
    if (!name) throw window.LaybyErrors.plain("Give the item a name.");
    const price = F.parseUnits(d.get("price"), window.LAYBY.tokenDecimals);
    if (price <= 0n) throw window.LaybyErrors.plain("The price must be more than zero.");
    const downBps = Math.round(Number(d.get("down")) * 100);
    const count = Number(d.get("count"));
    const interval = Number(d.get("interval"));
    const grace = Number(d.get("grace"));
    const restockBps = Math.round(Number(d.get("restock")) * 100);
    if (!(count >= 1 && count <= 12)) throw window.LaybyErrors.plain("Choose between 1 and 12 payments.");
    if (!(downBps >= 0 && downBps <= 10000)) throw window.LaybyErrors.plain("The down payment must be between 0% and 100%.");
    if (!(interval >= 120)) throw window.LaybyErrors.plain("Payments must be at least 2 minutes apart.");
    // 60 s gives the collector (10 s tick, ~1 s blocks) several tries at each payment.
    if (!(grace >= 60 && grace <= interval)) throw window.LaybyErrors.plain("The grace period must be at least 60 seconds and no longer than the gap between payments.");
    if (!(restockBps >= 0 && restockBps <= 2000)) throw window.LaybyErrors.plain("The restock fee can be at most 20%.");
    return { name: name.slice(0, 60), kind: String(d.get("kind") || "Digital item").slice(0, 40), price, downBps, count, interval, grace, restockBps };
  }

  function mine(m, now) {
    if (!m.items.length) return h`<div class="empty"><p>You haven't listed anything yet. Your first listing appears here.</p></div>`;
    return h`<ul class="plans">${m.items.map((it) => {
      const rows = S.rows(it.listing, it.status === 1 ? null : it.plan, now);
      const cls = { 1: "chip-quiet", 2: "chip-active", 3: "chip-done", 4: "chip-missed", 5: "chip-quiet", 6: "chip-quiet" }[it.status];
      return h`<li class="plan-row">
        <a class="plan-link" href="${it.status === 1 ? `#/buy/${it.id}` : `#/plan/${it.id}`}">
          <span class="plan-name">${it.meta.name}</span><span class="chip ${cls}">${F.statusLabel(it.status)}</span></a>
        <div class="plan-progress">
          ${window.LaybyUI.split(rows)}
          <p>${tok(it.listing.price)}. ${F.planSummary(it.listing)}.${it.status === 2 ? ` ${tok(it.plan.paid)} paid so far, held by Layby until the plan ends.` : ""}</p>
          ${it.status === 1 ? h`<p><button class="btn btn-small btn-quiet" data-delist="${it.id}">Withdraw listing</button></p>` : ""}
        </div>
      </li>`;
    })}</ul><div id="delist-log"></div>`;
  }

  window.LaybyPages.sell = async (ctx) => {
    const now = await ctx.api.now();
    const m = ctx.me ? await ctx.api.merchant(ctx.me) : null;
    if (ctx.stale()) return;
    const canMint = ctx.demo || !!window.LAYBY.demoPass;
    const p0 = PRESETS[0];

    ctx.view.innerHTML = h`
      <section class="page-head"><h1>Sell</h1>
        <p class="sub">List a digital item with a payment plan. Layby holds it while buyers pay and sends it to them on the last payment. You're paid in full when the plan completes, minus a ${m ? F.pct(m.feeBps) : "1%"} fee.</p></section>

      ${m ? h`<dl class="facts">
        <div><dt>Earned</dt><dd>${tok(m.earned)}</dd></div>
        <div><dt>Held for open plans</dt><dd>${tok(m.escrow)}</dd></div>
        <div><dt>Listings</dt><dd>${m.items.length}</dd></div>
      </dl>` : ""}

      <section class="block sell-grid">
        <form class="form" id="list-form" novalidate>
          <h2>Mint a demo pass and list it</h2>
          ${canMint ? "" : h`<p class="muted">The demo pass contract isn't deployed yet.</p>`}
          <fieldset class="presets"><legend>Plan</legend>
            ${PRESETS.map((p) => h`<label class="preset"><input type="radio" name="preset" value="${p.key}"${p.key === p0.key ? raw(" checked") : ""}><span>${p.label}</span></label>`)}
          </fieldset>
          <div class="fields">
            <label class="f f-wide"><span>Item name</span><input name="name" maxlength="60" value="Demo festival pass" required></label>
            <label class="f"><span>Kind</span><select name="kind"><option>Event pass</option><option>Software licence</option><option>Course seat</option><option>Game item</option></select></label>
            <label class="f"><span>Price in tUSD8</span><input name="price" inputmode="decimal" value="20" required></label>
            <label class="f"><span>Down payment %</span><input name="down" type="number" min="0" max="100" step="1" value="${p0.downPct}"></label>
            <label class="f"><span>Instalments</span><input name="count" type="number" min="1" max="12" value="${p0.count}"></label>
            <label class="f"><span>Time between payments</span><select name="interval">${INTERVALS.map(([v, t]) => h`<option value="${v}"${v === p0.interval ? raw(" selected") : ""}>${t}</option>`)}</select></label>
            <label class="f"><span>Grace period, seconds</span><input name="grace" type="number" min="60" value="${p0.grace}"></label>
            <label class="f"><span>Restock fee %</span><input name="restock" type="number" min="0" max="20" step="1" value="10"></label>
          </div>
          <div id="preview" class="preview"></div>
          <button class="btn" id="list-btn" type="submit"${canMint ? "" : raw(" disabled")}>${ctx.me ? "Mint and list" : "Connect wallet to list"}</button>
          <div id="list-log"></div>
        </form>
      </section>

      <section class="block"><h2>Your listings</h2>
        ${m ? mine(m, now) : h`<div class="empty"><p>Connect your wallet to see your listings and earnings.</p></div>`}
      </section>`.s;

    const form = $("#list-form");
    const preview = () => {
      try {
        const f = read(form);
        $("#preview").innerHTML = h`<p class="sub">Buyers see: ${tok(f.price)}, ${F.planSummary(f)}.</p>${rail(S.rows(f, null, ctx.api.nowSync()), 0)}`.s;
        window.LaybyUI.fitRails($("#preview"));
      } catch (e) {
        $("#preview").innerHTML = h`<p class="ln-error">${e.message}</p>`.s;
      }
    };
    form.addEventListener("input", preview);
    form.querySelectorAll("input[name=preset]").forEach((r) => r.addEventListener("change", () => {
      const p = PRESETS.find((x) => x.key === r.value);
      form.count.value = p.count; form.interval.value = String(p.interval); form.grace.value = p.grace; form.down.value = p.downPct;
      preview();
    }));
    preview();
    form.onsubmit = async (e) => {
      e.preventDefault();
      if (!ctx.me) return ctx.connect();
      const ok = await act($("#list-btn"), $("#list-log"), async (L) => ctx.api.mintAndList(L, read(form)));
      if (ok) setTimeout(() => ctx.refresh(), 1400);
    };
    ctx.view.querySelectorAll("[data-delist]").forEach((b) => {
      b.onclick = async () => {
        const ok = await act(b, $("#delist-log"), (L) => ctx.api.delist(L, Number(b.dataset.delist)));
        if (ok) setTimeout(() => ctx.refresh(), 1400);
      };
    });
  };
})();
