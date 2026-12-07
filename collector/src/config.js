// Collector config from .env. COLLECTOR_KEY is required and never logged.
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..", "..");

function loadConfig(env = process.env) {
  try {
    require("dotenv").config({ path: path.join(ROOT, ".env"), quiet: true });
  } catch {
    // dotenv is optional at runtime; plain env vars still work
  }
  const network = env.NETWORK || "aevum";
  const deploymentsPath = path.join(ROOT, "deployments", `${network}.json`);
  if (!fs.existsSync(deploymentsPath)) {
    throw new Error(`No deployments/${network}.json; deploy first (npx hardhat run scripts/deploy.js --network ${network})`);
  }
  const d = JSON.parse(fs.readFileSync(deploymentsPath, "utf8"));
  const key = env.COLLECTOR_KEY;
  if (!key) throw new Error("COLLECTOR_KEY missing in .env; run node scripts/keys.js");
  return {
    key,
    rpc: env.RPC || "https://rpc-test.qday.info",
    network,
    tickMs: Number(env.TICK_MS || 10000),
    // Stop cleanly after this many ms (0 = run forever). GitHub Actions runs use it to end before the 6 h job limit.
    runForMs: Number(env.RUN_FOR_MS || 0),
    verificationGas: env.VERIFICATION_GAS ? BigInt(env.VERIFICATION_GAS) : undefined,
    deployments: d,
    layby: d.layby,
    entryPoint: d.entryPoint || "0x0000000071727De22E5E9d8BAf0edAc6f37da032",
    deployBlock: Number(d.deployBlock || 0),
    chainId: Number(d.chainId),
  };
}

module.exports = { loadConfig, ROOT };
