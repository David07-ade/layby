// #/buy/:id — checkout: the schedule, the terms, and two ways to pay.
(function () {
  const { h, $, tok, rail, act, addrLink } = window.LaybyUI;
  const F = window.LaybyFormat;
  const S = window.LaybySchedule;
  window.LaybyPages = window.LaybyPages || {};

  function table(rows) {
    const n = rows.length - 1;
    return h`<div class="table-scroll"><table class="sched">
      <caption class="sr">Payment schedule</caption>
      <thead><tr><th scope="col">Payment</th><th scope="col" class="num">Amount</th><th scope="col">Can be taken from</th><th scope="col">Must be paid by</th></tr></thead>
      <tbody>${rows.map((r) => h`<tr>
        <th scope="row">${r.k === 0 ? "Down payment" : `${r.k} of ${n}`}</th>
        <td class="num">${tok(r.amount)}</td>
        <td>${r.k === 0 ? "Checkout" : F.when(r.validAfter)}</td>
        <td>${r.k === 0 ? "Checkout" : F.when(r.validBefore)}</td>
      </tr>`)}</tbody>
    </table></div>`;
  }

  window.LaybyPages.buy = async (ctx) => {
    const id = Number(ctx.args[0]);
    const [now, it] = await Promise.all([ctx.api.now(), ctx.api.item(id)]);
    if (ctx.stale()) return;
    if (!it) {
      ctx.view.innerHTML = h`<section class="empty-state"><h1>This item doesn't exist</h1><p><a class="btn" href="#/">Back to the shop</a></p></section>`.s;
      return;
    }
    const l = it.listing;
    if (it.status !== 1) {
      const mine = ctx.me && it.plan && it.plan.buyer && it.plan.buyer.toLowerCase() === ctx.me.toLowerCase();
      ctx.view.innerHTML = h`<section class="empty-state"><h1>${it.meta.name} isn't for sale any more</h1>
        <p>It's ${F.statusLabel(it.status).toLowerCase()}.</p>
        <p>${mine || it.status > 1 ? h`<a class="btn" href="#/plan/${id}">See the plan</a> ` : ""}<a class="btn btn-quiet" href="#/">Back to the shop</a></p></section>`.s;
      return;
    }
    const rows = S.rows(l, null, now);
    const restock = (BigInt(l.price) * BigInt(l.restockBps)) / 10000n;
    const sigCount = rows.length;
    let bal = null;
    const smartOk = ctx.demo || !!window.LAYBY.accountFactory;
    let acct = null;
    if (ctx.me) {
      try { bal = await ctx.api.balance(ctx.me); } catch (_) { bal = null; }
      if (smartOk) { try { acct = await ctx.api.account(ctx.me); } catch (_) { acct = null; } }
    }
    if (ctx.stale()) return;
    const short = bal && bal.token < rows[0].amount;
    const acctLowGas = !!(acct && acct.deployed && BigInt(acct.gas || 0n) < window.LaybyUI.MIN_ACCOUNT_GAS);
    const budget = S.maxSigning(l.interval);
    const budgetText = budget >= 120 ? `${Math.floor(budget / 60)} minutes` : `${budget} seconds`;

    ctx.view.innerHTML = h`
      <nav class="crumbs" aria-label="Breadcrumb"><a href="#/">Shop</a></nav>
      <section class="buy-head">
        <div>
          <h1>${it.meta.name}</h1>
          <p class="sub">${it.meta.kind}, sold by ${addrLink(l.merchant)}</p>
        </div>
        <div class="buy-price">
          <p class="price big">${tok(l.price)}</p>
          <p class="sub">${F.planSummary(l)}</p>
        </div>
      </section>

      <section class="block">
        <h2>Your payments if you start now</h2>
        ${rail(rows, 0, { big: true })}
        ${table(rows)}
      </section>

      <section class="block terms">
        <h2>Before you start</h2>
        <ul>
          <li>Layby holds the item until the last payment, then sends it to you automatically.</li>
          <li>Each payment window stays open for ${F.duration(l.grace)}. If a payment can't be taken by then, the plan ends: you get back what you paid minus a ${F.pct(l.restockBps)} restock fee (up to ${tok(restock)}), and the item goes back to the seller.</li>
          <li>You can cancel at any time on the same terms.</li>
          <li>Keep at least each payment's amount of tUSD8 in your wallet when it's due. You'll also need a little tQDAY for network fees at checkout.</li>
        </ul>
      </section>

      <section class="block pay" aria-labelledby="payhead">
        <h2 id="payhead">Pay</h2>
        ${bal ? h`<p class="balance${short ? " warn" : ""}">You have ${tok(bal.token)}.${short ? ` That's less than the ${tok(rows[0].amount)} down payment. Top up first.` : ""}</p>` : ""}
        <div class="ways">
          <article class="way">
            <h3>Pay with wallet</h3>
            <p>Your wallet asks you to sign ${sigCount} times, once per payment, each for its exact amount and time window. Then one transaction starts the plan. No allowance is granted. Sign them all within ${budgetText}, or the schedule moves and you'll be asked again.</p>
            <button class="btn" id="pay-wallet">${ctx.me ? `Sign ${sigCount} payments and start` : "Connect wallet to pay"}</button>
          </article>
          <article class="way">
            <h3>Pay with smart account</h3>
            <p>One transaction from your Layby smart account approves this plan's total, starts it, and gives the collector a key that can only pay this plan's next instalment.</p>
            ${acctLowGas ? h`<p class="balance warn">Your account needs a little tQDAY so the collector can pay for each instalment. <a href="#/account">Add tQDAY on the Account page</a>.</p>` : ""}
            ${smartOk
              ? h`<button class="btn btn-quiet" id="pay-account">${ctx.me ? "Start with smart account" : "Connect wallet to pay"}</button>`
              : h`<p class="muted">Smart accounts aren't set up on this deployment yet.</p>`}
          </article>
        </div>
        <div class="sigstrip" id="sigstrip" hidden>
          <ol>${rows.map((r, i) => h`<li data-i="${i + 1}"><span class="sr">Signature ${i + 1}</span></li>`)}</ol>
          <p id="sigtext" aria-live="polite"></p>
        </div>
        <div id="log"></div>
        <div id="done" hidden></div>
      </section>`.s;

    const strip = $("#sigstrip");
    const progress = (i, n, text) => {
      strip.hidden = false;
      strip.querySelectorAll("li").forEach((li) => {
        const k = Number(li.dataset.i);
        li.className = k < i ? "done" : k === i ? "active" : "";
      });
      $("#sigtext").textContent = text;
    };
    const finish = (how) => {
      strip.querySelectorAll("li").forEach((li) => { li.className = "done"; });
      $("#done").hidden = false;
      $("#done").innerHTML = h`<div class="success"><h3>Your plan has started</h3>
        <p>${how} The next payment is collected from ${F.when(rows[1] ? S.windowOf(l, 1, ctx.api.nowSync())[0] : now)}.</p>
        <p><a class="btn" href="#/plan/${id}">Follow your plan</a></p></div>`.s;
      ["#pay-wallet", "#pay-account"].forEach((s) => { const b = $(s); if (b) b.disabled = true; });
    };

    $("#pay-wallet").onclick = async (e) => {
      if (!ctx.me) return ctx.connect();
      if (pa) pa.disabled = true;
      const ok = await act(e.currentTarget, $("#log"), (L) => ctx.api.checkoutWallet(L, id, progress));
      if (pa && !ok) pa.disabled = false;
      if (ok) finish("The down payment is in.");
    };
    const pa = $("#pay-account");
    if (pa) pa.onclick = async (e) => {
      if (!ctx.me) return ctx.connect();
      strip.hidden = true;
      $("#pay-wallet").disabled = true;
      const ok = await act(e.currentTarget, $("#log"), async (L) => {
        const a = await ctx.api.account(ctx.me);
        if (!a || !a.deployed) throw window.LaybyErrors.plain("Create your smart account on the Account page first.");
        const free = a.balance - BigInt(a.committed || 0n); // what other running plans still need stays put
        if (free < BigInt(l.price)) {
          throw window.LaybyErrors.plain(a.committed
            ? `Your smart account needs ${tok(l.price)} on top of the ${tok(a.committed)} your other plans still need. Fund it on the Account page.`
            : `Your smart account needs ${tok(l.price)}. Fund it on the Account page.`);
        }
        if (BigInt(a.gas || 0n) < window.LaybyUI.MIN_ACCOUNT_GAS) {
          throw window.LaybyErrors.plain("Your account needs a little tQDAY so the collector can pay for each instalment. Add at least 0.02 tQDAY on the Account page. Nothing was paid.");
        }
        await ctx.api.checkoutAccount(L, id);
      });
      if (!ok) $("#pay-wallet").disabled = false;
      if (ok) finish("The down payment is in, and the collector can now pay each instalment from your smart account when it's due.");
    };
  };
})();
