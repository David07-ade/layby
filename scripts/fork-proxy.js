// Local JSON-RPC proxy for forking Aevum with Hardhat 2.20.1 (test infrastructure only).
// Aevum block results carry `withdrawalsRoot` (the empty-trie root) but omit `withdrawals`,
// which makes Hardhat's fork code treat them as pre-Shanghai and reject the header.
// For any result object with `withdrawalsRoot` and no `withdrawals`, we add `withdrawals: []`.
const http = require("http");
const https = require("https");

const UPSTREAM = process.env.FORK_UPSTREAM || "https://rpc-test.qday.info";
const PORT = Number(process.env.FORK_PROXY_PORT || 8547);

function patchResponse(msg) {
  if (msg && typeof msg === "object") {
    const r = msg.result;
    if (r && typeof r === "object" && !Array.isArray(r) && "withdrawalsRoot" in r && !("withdrawals" in r)) {
      r.withdrawals = [];
    }
  }
  return msg;
}

function forward(body) {
  return new Promise((resolve, reject) => {
    const u = new URL(UPSTREAM);
    const lib = u.protocol === "https:" ? https : http;
    const req = lib.request(
      u,
      { method: "POST", headers: { "content-type": "application/json", "content-length": Buffer.byteLength(body) } },
      (res) => {
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString("utf8") }));
      }
    );
    req.on("error", reject);
    req.setTimeout(60_000, () => req.destroy(new Error("upstream timeout")));
    req.end(body);
  });
}

function start(port = PORT) {
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", async () => {
      try {
        const up = await forward(Buffer.concat(chunks).toString("utf8"));
        let out = up.body;
        try {
          const parsed = JSON.parse(up.body);
          out = JSON.stringify(Array.isArray(parsed) ? parsed.map(patchResponse) : patchResponse(parsed));
        } catch (_) {
          // not JSON: pass through unchanged
        }
        res.writeHead(up.status || 200, { "content-type": "application/json" });
        res.end(out);
      } catch (e) {
        res.writeHead(502, { "content-type": "application/json" });
        res.end(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32603, message: `proxy: ${e.message}` } }));
      }
    });
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => resolve(server));
  });
}

function stop(server) {
  return new Promise((resolve) => (server ? server.close(() => resolve()) : resolve()));
}

module.exports = { start, stop, patchResponse };

if (require.main === module) {
  start().then(() => console.log(`fork proxy on http://127.0.0.1:${PORT} -> ${UPSTREAM}`));
}
