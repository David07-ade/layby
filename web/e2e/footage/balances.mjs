// Prints merchant / buyer / buyer smart-account balances and the chain-vs-local clock offset.
import { ethers } from "ethers";
import { wallets, token, provider, accountOf, chainNow, layby, fmt, STATUS } from "./lib.mjs";
const sa = await accountOf(wallets.buyer.address);
for (const [k, a] of Object.entries({ merchant: wallets.merchant.address, buyer: wallets.buyer.address, buyerAccount: sa }))
  console.log(k, a, fmt(await token.balanceOf(a)), "tUSD8", ethers.formatEther(await provider.getBalance(a)), "tQDAY");
const n = Number(await layby.listingCount());
console.log("listings", n, "local-chain s", Math.round(Date.now() / 1000) - (await chainNow()));
for (let i = Math.max(1, n - 4); i <= n; i++) console.log(i, STATUS[Number(await layby.status(i))]);
