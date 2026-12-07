// #/plan/:id — one plan: the timeline, what you can do now, and its full onchain history.
(function () {
  const { h, $, tok, rail, act, txLink, addrLink } = window.LaybyUI;
  const F = window.LaybyFormat;
  const S = window.LaybySchedule;
  window.LaybyPages = window.LaybyPages || {};

  const same = (a, b) => !!a && !!b && a.toLowerCase() === b.toLowerCase();

  function describe(e, it) {
    const n = it.listing.count;
    const buyer = same(e.by, it.plan.buyer);
    switch (e.name) {
      case "PlanStarted": return h`Plan started by ${addrLink(e.by)}, paying ${e.mode === 1 ? "from a smart account" : "with signed payments"}.`;
      case "Paid": return e.k === 0
        ? h`Down payment of ${tok(e.amount)} taken.`
        : h`Payment ${e.k} of ${n}: ${tok(e.amount)} ${buyer ? "paid by the buyer" : h`collected by ${addrLink(e.by)}`}.`;
      case "PaidOff": return h`Paid off. The item was released to the buyer.`;
      case "Foreclosed": return h`Ended after a missed payment. ${tok(e.refund)} refunded to the buyer, ${tok(e.restock)} restock fee to the seller.`;
      case "Cancelled": return h`Cancelled by the buyer. ${tok(e.refund)} refunded, ${tok(e.restock)} restock fee to the seller.`;
      default: return e.name;
    }
  }

  function refundOf(it) {
    const full = (BigInt(it.listing.price) * BigInt(it.listing.restockBps)) / 10000n;
    const paid = BigInt(it.plan.paid);
    const restock = full < paid ? full : paid;
    return { refund: paid - restock, restock, paid };
  }

  window.LaybyPages.plan = async (ctx) => {
    const id = Number(ctx.args[0]);
    const [now, it, evs, txs, acct] = await Promise.all([
      ctx.api.now(), ctx.api.item(id), ctx.api.events(id), ctx.api.paidTx(id),
      ctx.me ? ctx.api.accountAddress(ctx.me).catch(() => null) : null,
    ]);
    if (ctx.stale()) return;
    if (!it || !it.plan || !it.plan.start) {
      ctx.view.innerHTML = h`<section class="empty-state"><h1>No plan here yet</h1>
        <p>${it && it.status === 1 ? "This item is for sale, and nobody has started paying for it." : "There's no plan with this number."}</p>
        <p>${it && it.status === 1 ? h`<a class="btn" href="#/buy/${id}">See the plan</a>` : h`<a class="btn" href="#/">Back to the shop</a>`}</p></section>`.s;
      return;
    }
    const l = it.listing, p = it.plan;
    const rows = S.rows(l, p, now, txs);
    const status = F.statusName(it.status);
    const active = status === "Active";
    const isBuyer = same(ctx.me, p.buyer) || same(acct, p.buyer);
    const nextRow = rows.find((r) => ["upcoming", "grace", "missed"].includes(r.state));
    const missed = rows.some((r) => r.state === "missed");
    const left = rows.filter((r) => r.state !== "paid" && r.state !== "void").reduce((a, r) => a + r.amount, 0n);
    const remainingAuths = active && p.mode === 0 ? l.count - p.paidCount : 0;
    const { refund, restock } = refundOf(it);
    const settleEv = evs.find((e) => e.name === "Foreclosed" || e.name === "Cancelled");
    const stopped = active && !!it.stopped;
    // Smart-account plans: the collector's key for this plan, if it's still live.
    let key = null;
    if (active && p.mode === 1 && same(acct, p.buyer)) {
      const info = await ctx.api.account(ctx.me).catch(() => null);
      if (ctx.stale()) return;
      key = info && info.sessions.find((s) => s.active && s.session.planId === id);
    }

    let nextText = "None";
    if (nextRow && active) {
      if (nextRow.state === "upcoming") nextText = h`${tok(nextRow.amount)} on ${F.when(nextRow.validAfter)}`;
      else if (nextRow.state === "grace") nextText = h`${tok(nextRow.amount)}, due now. Pay by ${F.when(nextRow.validBefore)}`;
      else nextText = h`${tok(nextRow.amount)}, missed`;
    }

    const actions = [];
    if (active && isBuyer && nextRow && nextRow.state !== "missed") {
      actions.push(h`<div class="action">
        <button class="btn" id="a-pay">Pay instalment ${nextRow.k} now</button>
        <p>Pays ${tok(nextRow.amount)} from ${p.mode === 1 ? "your smart account" : "your wallet"} straight away, so it doesn't wait for the collector.</p></div>`);
    }
    if (active && p.mode === 0 && !stopped && nextRow && nextRow.state === "grace") {
      actions.push(h`<div class="action">
        <button class="btn btn-quiet" id="a-collect">Collect payment ${nextRow.k}</button>
        <p>Anyone can submit the buyer's signed payment while its window is open. You only pay the network fee.</p></div>`);
    }
    if (active && missed) {
      actions.push(h`<div class="action">
        <button class="btn" id="a-foreclose">Settle this plan</button>
        <p>Payment ${nextRow.k}'s window has closed. Settling refunds ${tok(refund)} to the buyer and returns the item to the seller. Anyone can do this.</p></div>`);
    }
    if (active && isBuyer) {
      actions.push(h`<div class="action">
        <button class="btn btn-danger-quiet" data-confirm="c-cancel">Cancel plan</button>
        <div class="confirm" id="c-cancel" hidden>
          <p>You'll get back ${tok(refund)}: the ${tok(p.paid)} you've paid minus the ${tok(restock)} restock fee. The item goes back to the seller. This can't be undone.</p>
          <button class="btn btn-danger" id="a-cancel">Cancel plan and refund ${tok(refund)}</button>
          <button class="btn btn-quiet" data-close="c-cancel">Keep paying</button>
        </div></div>`);
    }
    if (key) {
      actions.push(h`<div class="action">
        <button class="btn btn-danger-quiet" data-confirm="c-revoke">Revoke collector key</button>
        <div class="confirm" id="c-revoke" hidden>
          <p>The collector can then no longer pay this plan from your smart account. Pay each instalment yourself from this page, or the plan ends when payment ${nextRow ? nextRow.k : ""}'s window closes, with the same refund as cancelling: ${tok(refund)}.</p>
          <button class="btn btn-danger" id="a-revoke">Revoke the key</button>
          <button class="btn btn-quiet" data-close="c-revoke">Keep it</button>
        </div></div>`);
    }
    if (active && isBuyer && p.mode === 0 && remainingAuths > 0 && !stopped) {
      actions.push(h`<div class="action">
        <button class="btn btn-danger-quiet" data-confirm="c-stop">Stop future payments</button>
        <div class="confirm" id="c-stop" hidden>
          <p>This cancels your ${remainingAuths} remaining signed payment${remainingAuths > 1 ? "s" : ""} in the tUSD8 contract itself, so nobody can collect them. Each takes one signature and one transaction.</p>
          <p>The plan then ends when payment ${p.paidCount + 1}'s window closes, ${F.when(rows[p.paidCount + 1].validBefore)}, with the same refund as cancelling: ${tok(refund)}.</p>
          <button class="btn btn-danger" id="a-stop">Cancel ${remainingAuths} signed payment${remainingAuths > 1 ? "s" : ""}</button>
          <button class="btn btn-quiet" data-close="c-stop">Keep paying</button>
        </div></div>`);
    }

    let outcome = "";
    if (status === "PaidOff") outcome = h`<div class="outcome done"><h2>Paid off</h2><p>All ${l.count + 1} payments are in. The item now belongs to ${addrLink(p.buyer)}.</p></div>`;
    if (settleEv) outcome = h`<div class="outcome ended"><h2>${status === "Cancelled" ? "Cancelled" : "Ended after a missed payment"}</h2>
      <p>${tok(settleEv.refund)} went back to the buyer and ${tok(settleEv.restock)} to the seller as the restock fee. The item went back to the seller.</p></div>`;

    ctx.view.innerHTML = h`
      <nav class="crumbs" aria-label="Breadcrumb"><a href="#/plans">My plans</a></nav>
      <section class="buy-head">
        <div>
          <h1>${it.meta.name}</h1>
          <p class="sub">Plan ${id}. ${F.planSummary(l)}. Bought by ${addrLink(p.buyer)}${isBuyer ? " (you)" : ""} from ${addrLink(l.merchant)}.</p>
        </div>
        <div class="buy-price"><p class="price big">${tok(l.price)}</p><p class="sub">${F.statusLabel(it.status)}</p></div>
      </section>

      <dl class="facts">
        <div><dt>Paid so far</dt><dd>${tok(p.paid)}</dd></div>
        <div><dt>Left to pay</dt><dd>${active ? tok(left) : tok(0n)}</dd></div>
        <div><dt>Next payment</dt><dd>${nextText}</dd></div>
      </dl>

      <section class="block">
        <h2 class="sr">Timeline</h2>
        ${rail(rows, active ? S.nowAt(l, p, now) : rows[Math.min(p.paidCount, l.count)].at, { big: true, showNow: active, released: status === "PaidOff",
          endText: settleEv ? "Returned to the seller" : undefined })}
      </section>

      ${outcome}
      ${stopped ? h`<div class="outcome ended"><h2>Future payments stopped</h2>
        <p>The remaining signed payments are cancelled in the tUSD8 contract, so nobody can collect them. Unless payment ${nextRow ? nextRow.k : ""} is paid by hand, the plan ends when its window closes${nextRow ? `, ${F.when(nextRow.validBefore)}` : ""}, and ${tok(refund)} comes back to the buyer.</p></div>` : ""}
      ${actions.length ? h`<section class="block"><h2>What you can do</h2><div class="actions">${actions}</div><div id="log"></div></section>` : ""}

      <section class="block">
        <h2>History</h2>
        <p class="sub">Every change to this plan, read from the chain.</p>
        <div class="table-scroll"><table class="events">
          <thead><tr><th scope="col">When</th><th scope="col">What happened</th><th scope="col">Transaction</th></tr></thead>
          <tbody>${evs.slice().reverse().map((e) => h`<tr><td class="nowrap">${F.when(e.time)}</td><td>${describe(e, it)}</td><td>${txLink(e.tx, F.short(e.tx))}</td></tr>`)}</tbody>
        </table></div>
      </section>`.s;

    const view = ctx.view;
    view.querySelectorAll("[data-confirm]").forEach((b) => { b.onclick = () => { $("#" + b.dataset.confirm).hidden = false; b.hidden = true; }; });
    view.querySelectorAll("[data-close]").forEach((b) => {
      b.onclick = () => { $("#" + b.dataset.close).hidden = true; view.querySelector(`[data-confirm="${b.dataset.close}"]`).hidden = false; };
    });
    let busy = false;
    const deadline = () => ({ deadline: nextRow ? F.when(nextRow.validBefore) : undefined });
    const run = (sel, fn) => {
      const b = $(sel);
      if (!b) return;
      b.onclick = async (e) => {
        if (!ctx.me) return ctx.connect();
        busy = true;
        const ok = await act(e.currentTarget, $("#log"), (L) => fn(L, it), deadline);
        busy = false;
        if (ok) setTimeout(() => ctx.refresh(), 1400);
      };
    };
    run("#a-pay", ctx.api.payNow);
    if (key) run("#a-revoke", (L) => ctx.api.revokeSession(L, p.buyer, key.key, id));
    run("#a-collect", ctx.api.collect);
    run("#a-foreclose", ctx.api.foreclose);
    run("#a-cancel", ctx.api.cancel);
    run("#a-stop", ctx.api.stopFuture);
    // Keep the timeline current while a plan is running, unless an action is in progress.
    if (active) ctx.every(ctx.demo ? 30000 : 15000, () => { const log = $("#log"); if (!busy && !(log && log.children.length)) ctx.refresh(); });
  };
})();
