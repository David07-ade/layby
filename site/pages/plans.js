// #/plans — the plans I'm paying (from my wallet or my smart account).
(function () {
  const { h, tok, split } = window.LaybyUI;
  const F = window.LaybyFormat;
  const S = window.LaybySchedule;
  window.LaybyPages = window.LaybyPages || {};

  function chip(it, rows) {
    const name = F.statusName(it.status);
    if (name === "Active" && it.stopped) return h`<span class="chip chip-missed">Payments stopped</span>`;
    if (name === "Active" && rows.some((r) => r.state === "missed")) return h`<span class="chip chip-missed">Missed payment</span>`;
    if (name === "Active" && rows.some((r) => r.state === "grace")) return h`<span class="chip chip-grace">In grace</span>`;
    const cls = { Active: "chip-active", PaidOff: "chip-done", Foreclosed: "chip-missed", Cancelled: "chip-quiet" }[name] || "chip-quiet";
    return h`<span class="chip ${cls}">${F.statusLabel(it.status)}</span>`;
  }

  function next(rows, now) {
    const r = rows.find((x) => x.state === "grace" || x.state === "missed" || x.state === "upcoming");
    if (!r) return "";
    if (r.state === "upcoming") return `Next: ${tok(r.amount)} ${F.relative(r.validAfter, now)}, on ${F.when(r.validAfter)}`;
    if (r.state === "grace") return `Due now: ${tok(r.amount)}, pay by ${F.when(r.validBefore)}`;
    return `Missed: ${tok(r.amount)}, window closed ${F.when(r.validBefore)}`;
  }

  window.LaybyPages.plans = async (ctx) => {
    if (!ctx.me) {
      ctx.view.innerHTML = h`<section class="empty-state"><h1>My plans</h1>
        <p>Connect your wallet to see the plans you're paying.</p>
        <p><button class="btn" id="c">Connect wallet</button></p></section>`.s;
      ctx.view.querySelector("#c").onclick = () => ctx.connect();
      return;
    }
    const acct = await ctx.api.accountAddress(ctx.me).catch(() => null);
    const [now, plans] = await Promise.all([ctx.api.now(), ctx.api.myPlans([ctx.me, acct])]);
    if (ctx.stale()) return;
    const active = plans.filter((p) => p.status === 2);
    const ended = plans.filter((p) => p.status !== 2);
    const list = (xs) => h`<ul class="plans">${xs.map((it) => {
      const rows = S.rows(it.listing, it.plan, now);
      const paidRows = rows.filter((r) => r.state === "paid");
      const left = rows.filter((r) => r.state !== "paid" && r.state !== "void").reduce((a, r) => a + r.amount, 0n);
      return h`<li class="plan-row">
        <a class="plan-link" href="#/plan/${it.id}">
          <span class="plan-name">${it.meta.name}</span>
          ${chip(it, rows)}
        </a>
        <div class="plan-progress">
          ${split(rows)}
          <p>${it.listing.downBps > 0 ? "Down payment and " : ""}${paidRows.length - 1} of ${it.listing.count} instalments paid: ${tok(it.plan.paid)} so far${it.status === 2 ? `, ${tok(left)} to go` : ""}.</p>
          ${it.status === 2 ? h`<p class="next">${next(rows, now)}</p>` : ""}
          ${it.plan.mode === 1 ? h`<p class="muted">Paid from your smart account</p>` : ""}
        </div>
      </li>`;
    })}</ul>`;
    ctx.view.innerHTML = h`
      <section class="page-head"><h1>My plans</h1>
        <p class="sub">Plans paid from ${F.short(ctx.me)}${acct ? ` or your smart account ${F.short(acct)}` : ""}.</p></section>
      ${plans.length ? "" : h`<div class="empty"><p>You aren't paying for anything yet.</p><p><a class="btn" href="#/">Browse the shop</a></p></div>`}
      ${active.length ? h`<section class="block"><h2>Paying now</h2>${list(active)}</section>` : ""}
      ${ended.length ? h`<section class="block"><h2>Finished</h2>${list(ended)}</section>` : ""}`.s;
    ctx.every(20000, () => ctx.refresh());
  };
})();
