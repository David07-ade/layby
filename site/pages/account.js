// #/account — the buyer's smart account: create it, fund it, and see or revoke collector keys.
(function () {
  const { h, $, tok, act, addrLink } = window.LaybyUI;
  const F = window.LaybyFormat;
  window.LaybyPages = window.LaybyPages || {};

  window.LaybyPages.account = async (ctx) => {
    const intro = h`<section class="page-head"><h1>Smart account</h1>
      <p class="sub">An optional way to pay. Your smart account holds tUSD8 for your plans. For each plan, it gives the collector's key a separate permission that can only pay that plan's instalments, one per use, only inside the plan's dates, and only as many times as there are payments. You can revoke each plan's permission at any time.</p></section>`;
    if (!ctx.demo && !window.LAYBY.accountFactory) {
      ctx.view.innerHTML = h`${intro}<div class="empty"><p>Smart accounts aren't set up on this deployment yet. You can still pay any plan with your wallet.</p></div>`.s;
      return;
    }
    if (!ctx.me) {
      ctx.view.innerHTML = h`${intro}<div class="empty"><p>Connect your wallet to see your smart account.</p><p><button class="btn" id="c">Connect wallet</button></p></div>`.s;
      $("#c").onclick = () => ctx.connect();
      return;
    }
    const [now, a, bal] = await Promise.all([ctx.api.now(), ctx.api.account(ctx.me), ctx.api.balance(ctx.me)]);
    if (ctx.stale()) return;
    const lowGas = BigInt(a.gas || 0n) < window.LaybyUI.MIN_ACCOUNT_GAS;
    const active = a.sessions.filter((s) => s.active);
    const past = a.sessions.filter((s) => !s.active);
    const sessionRow = (s) => h`<li class="key-row">
      <div>
        <p class="plan-name">Plan ${s.session.planId}: pays this plan's instalments only</p>
        <p class="sub">Key ${addrLink(s.key)}. ${s.active
          ? `${s.session.usesLeft} payment${s.session.usesLeft === 1 ? "" : "s"} left, ${s.session.validUntil === 0 ? "no end date" : `valid until ${F.when(s.session.validUntil)}`}.`
          : s.session.usesLeft === 0 ? "Used up or revoked." : `Expired ${F.when(s.session.validUntil)}.`}</p>
      </div>
      ${s.active ? h`<button class="btn btn-small btn-danger-quiet" data-revoke="${s.key}" data-plan="${s.session.planId}" aria-label="Revoke the collector's key for plan ${s.session.planId}">Revoke</button>` : h`<a class="btn btn-small btn-quiet" href="#/plan/${s.session.planId}">See plan</a>`}
    </li>`;

    ctx.view.innerHTML = h`${intro}
      <dl class="facts">
        <div><dt>Smart account</dt><dd>${addrLink(a.address)}</dd></div>
        <div><dt>tUSD8 in the account</dt><dd>${a.deployed ? tok(a.balance) : "Not created yet"}</dd></div>
        <div><dt>tQDAY for fees</dt><dd class="${a.deployed && lowGas ? "warn" : ""}">${a.deployed ? `${F.units(a.gas, 18)} tQDAY` : "None yet"}</dd></div>
        <div><dt>In your wallet</dt><dd>${tok(bal.token)}</dd></div>
      </dl>
      <section class="block account-grid">
        ${a.deployed ? h`<div class="stack">
          <form class="form" id="fund-form" novalidate>
            <h2>Add tUSD8</h2>
            <p class="sub">Move tUSD8 from your wallet into the account. Plans paid from it need the full plan price there at checkout.</p>
            <label class="f"><span>Amount in tUSD8</span><input name="amount" inputmode="decimal" value="50"></label>
            <button class="btn" id="fund-btn" type="submit">Add tUSD8</button>
            <div id="fund-log"></div>
          </form>
          <form class="form" id="gas-form" novalidate>
            <h2>Add tQDAY for fees</h2>
            <p class="sub">${lowGas
              ? "Your account needs a little tQDAY so the collector can pay for each instalment. "
              : ""}When the collector pays an instalment from this account, the account pays that transaction's network fee itself. About 0.05 tQDAY covers many payments.</p>
            <label class="f"><span>Amount in tQDAY</span><input name="amount" inputmode="decimal" value="0.05"></label>
            <button class="btn${lowGas ? "" : " btn-quiet"}" id="gas-btn" type="submit">Add tQDAY</button>
            <div id="gas-log"></div>
          </form>
        </div>`
        : h`<div class="form">
            <h2>Create your smart account</h2>
            <p class="sub">One transaction. The address above is fixed for your wallet, so you can see it before it exists.</p>
            <button class="btn" id="create-btn">Create smart account</button>
            <div id="create-log"></div>
          </div>`}
        <div class="keys">
          <h2>Collector keys</h2>
          ${active.length ? h`<ul class="key-list">${active.map(sessionRow)}</ul>` : h`<p class="muted">No active keys. The collector gets one for each plan you start with your smart account.</p>`}
          ${past.length ? h`<h3>Ended</h3><ul class="key-list">${past.map(sessionRow)}</ul>` : ""}
          <div id="key-log"></div>
        </div>
      </section>`.s;

    const create = $("#create-btn");
    if (create) create.onclick = async () => { if (await act(create, $("#create-log"), (L) => ctx.api.createAccount(L))) setTimeout(() => ctx.refresh(), 1400); };
    const fund = $("#fund-form");
    if (fund) fund.onsubmit = async (e) => {
      e.preventDefault();
      const ok = await act($("#fund-btn"), $("#fund-log"), (L) => ctx.api.fundAccount(L, a.address, F.parseUnits(fund.amount.value, window.LAYBY.tokenDecimals)));
      if (ok) setTimeout(() => ctx.refresh(), 1400);
    };
    const gas = $("#gas-form");
    if (gas) gas.onsubmit = async (e) => {
      e.preventDefault();
      const ok = await act($("#gas-btn"), $("#gas-log"), (L) => ctx.api.fundGas(L, a.address, F.parseUnits(gas.amount.value, 18)));
      if (ok) setTimeout(() => ctx.refresh(), 1400);
    };
    ctx.view.querySelectorAll("[data-revoke]").forEach((b) => {
      b.onclick = async () => { if (await act(b, $("#key-log"), (L) => ctx.api.revokeSession(L, a.address, b.dataset.revoke, Number(b.dataset.plan)))) setTimeout(() => ctx.refresh(), 1400); };
    });
    void now;
  };
})();
