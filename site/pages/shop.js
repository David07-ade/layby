// #/ — the shop: what Layby is, an example schedule, and everything for sale.
(function () {
  const { h, tok, rail, split } = window.LaybyUI;
  const F = window.LaybyFormat;
  const S = window.LaybySchedule;
  window.LaybyPages = window.LaybyPages || {};

  // A fixed example for the opening rail: 120 tUSD8, 25% now, then 3 weekly payments, one paid.
  function exampleRail(now) {
    const l = { price: 120_000_000n, downBps: 2500, count: 3, interval: 604800, grace: 259200 };
    const plan = { start: now - 604800 - 172800, status: 2, paidCount: 1 };
    return rail(S.rows(l, plan, now), S.nowAt(l, plan, now), { big: true, animate: true, showNow: true });
  }

  function row(it, now) {
    const l = it.listing;
    const rows = S.rows(l, null, now);
    const down = rows[0].amount;
    const each = rows[1] ? rows[1].amount : 0n;
    return h`<li class="lot">
      <div class="lot-main">
        <h3><a href="#/buy/${it.id}">${it.meta.name}</a></h3>
        <p class="lot-kind">${it.meta.kind}</p>
      </div>
      <div class="lot-plan">
        ${split(rows)}
        <p>${down > 0n ? h`${tok(down)} today, then ` : ""}${l.count} × ${tok(each)}, one every ${F.duration(l.interval)}</p>
      </div>
      <div class="lot-price">
        <p class="price">${tok(l.price)}</p>
        <a class="btn btn-quiet" href="#/buy/${it.id}" aria-label="See the plan for ${it.meta.name}">See the plan</a>
      </div>
    </li>`;
  }

  window.LaybyPages.shop = async (ctx) => {
    const [now, items] = await Promise.all([ctx.api.now(), ctx.api.listings()]);
    if (ctx.stale()) return;
    ctx.view.innerHTML = h`
      <section class="hero">
        <h1>Pay for it in parts. It's yours on the last one.</h1>
        <p class="lede">Pick a plan and sign each payment once. Layby holds the item while you pay, collects each payment when it's due, and hands the item over on the last one.</p>
        <figure class="hero-rail">
          ${exampleRail(now)}
          <figcaption>An event pass for 120.00 tUSD8: 25% today, then three weekly payments. One is collected; the next opens in 5 days.</figcaption>
        </figure>
        <ul class="promises">
          <li><strong>No open allowance.</strong> Each signature covers one exact amount, paid to the plan only.</li>
          <li><strong>Only when it's due.</strong> A payment can't be taken before its window opens or after it closes.</li>
          <li><strong>Stop any time.</strong> Cancel and get back what you paid, minus the seller's restock fee.</li>
        </ul>
      </section>
      <section class="block" aria-labelledby="forsale">
        <div class="block-head">
          <h2 id="forsale">For sale</h2>
          <p>${items.length === 1 ? "1 item" : `${items.length} items`}</p>
        </div>
        ${items.length
          ? h`<ul class="lots">${items.map((it) => row(it, now))}</ul>`
          : h`<div class="empty"><p>Nothing is for sale right now.</p><p><a class="btn" href="#/sell">List an item</a></p></div>`}
      </section>`.s;
  };
})();
