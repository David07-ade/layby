// Deploys Layby + DemoPass (allowed for listing) + LaybyAccountFactory. Prints addresses only.
//   npx hardhat run scripts/deploy.js --network aevum    (uses the real tUSD8)
//   npx hardhat run scripts/deploy.js --network hardhat  (deploys MockUSD8 and mints test balances)
// Writes deployments/<network>.json, including accountFactory, deployBlock (the block of the first
// deploy tx) and collector (the COLLECTOR_KEY address). On aevum it also fills in site/config.js.
// The factory is skipped when the chain has no EntryPoint v0.7 (plain local Hardhat).
const fs = require("fs");
const path = require("path");

const TUSD8 = "0x456569838f1d43009A91ebA4263147Afd7233483";
const ENTRY_POINT = "0x0000000071727De22E5E9d8BAf0edAc6f37da032";
const FEE_BPS = 100;
const LOCAL_CHAIN_ID = 31337n;
const SITE_CONFIG = path.join(__dirname, "..", "site", "config.js");

async function deploy(hre, { write = true, log = console.log } = {}) {
  const { ethers, network } = hre;
  const [deployer] = await ethers.getSigners();
  const { chainId } = await ethers.provider.getNetwork();
  const local = chainId === LOCAL_CHAIN_ID;

  // deployBlock = the block of our first deploy tx, so event scans start exactly there.
  let deployBlock = null;
  async function deployed(contract) {
    await contract.waitForDeployment();
    if (deployBlock === null) deployBlock = (await contract.deploymentTransaction().wait()).blockNumber;
    return contract;
  }

  let token = TUSD8;
  if (local) {
    const mock = await deployed(await (await ethers.getContractFactory("MockUSD8")).deploy());
    token = await mock.getAddress();
    await (await mock.mint(deployer.address, 1_000_000n * 10n ** 6n)).wait(); // 1M test tUSD8
  } else if (chainId !== 44005n) {
    throw new Error(`Unexpected chainId ${chainId}; expected Aevum (44005) or local (31337)`);
  }

  const feeRecipient = process.env.FEE_RECIPIENT || deployer.address;

  const layby = await deployed(await (await ethers.getContractFactory("Layby")).deploy(token, feeRecipient, FEE_BPS));
  const demoPass = await deployed(await (await ethers.getContractFactory("DemoPass")).deploy());
  await (await layby.setNftAllowed(await demoPass.getAddress(), true)).wait();

  let accountFactory = null;
  if ((await ethers.provider.getCode(ENTRY_POINT)) !== "0x") {
    const f = await deployed(await (await ethers.getContractFactory("LaybyAccountFactory")).deploy(ENTRY_POINT));
    accountFactory = await f.getAddress();
  } else if (!local) {
    throw new Error("EntryPoint v0.7 not found on this chain; cannot deploy LaybyAccountFactory");
  }
  const collector = process.env.COLLECTOR_KEY ? new ethers.Wallet(process.env.COLLECTOR_KEY).address : null;

  const out = {
    chainId: Number(chainId),
    layby: await layby.getAddress(),
    demoPass: await demoPass.getAddress(),
    token,
    feeRecipient,
    feeBps: FEE_BPS,
    entryPoint: ENTRY_POINT,
    accountFactory,
    collector,
    deployBlock,
  };
  if (write) {
    const dir = path.join(__dirname, "..", "deployments");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${network.name}.json`), JSON.stringify(out, null, 2) + "\n");
    if (network.name === "aevum") {
      writeSiteConfig(out);
      log("site/config.js updated");
    }
  }
  log(`network:      ${network.name} (${chainId})`);
  log(`Layby:        ${out.layby}`);
  log(`DemoPass:     ${out.demoPass}`);
  log(`token:        ${out.token}${local ? " (MockUSD8)" : " (tUSD8)"}`);
  log(`feeRecipient: ${out.feeRecipient}`);
  log(`factory:      ${out.accountFactory ?? "(skipped: no EntryPoint on this chain)"}`);
  log(`collector:    ${out.collector ?? "(no COLLECTOR_KEY)"}`);
  log(`deployBlock:  ${out.deployBlock}`);
  return out;
}

/** Fill the deployment values into site/config.js text, keeping everything else as it is. */
function siteConfigText(text, d) {
  const values = {
    chainId: d.chainId,
    token: d.token,
    layby: d.layby,
    demoPass: d.demoPass,
    accountFactory: d.accountFactory,
    entryPoint: d.entryPoint,
    collector: d.collector,
    deployBlock: d.deployBlock,
  };
  for (const [k, v] of Object.entries(values)) {
    const lit = v === null || v === undefined ? "null" : typeof v === "number" ? String(v) : `'${v}'`;
    const re = new RegExp(`^(\\s*${k}:\\s*)[^,\\n]*,`, "m");
    if (!re.test(text)) throw new Error(`site/config.js has no "${k}" entry`);
    text = text.replace(re, (_, pre) => `${pre}${lit},`);
  }
  return text;
}

function writeSiteConfig(d, file = SITE_CONFIG) {
  fs.writeFileSync(file, siteConfigText(fs.readFileSync(file, "utf8"), d));
}

module.exports = { deploy, siteConfigText, writeSiteConfig, TUSD8, ENTRY_POINT, FEE_BPS };

if (require.main === module) {
  deploy(require("hardhat")).catch((e) => {
    console.error(e.shortMessage || e.message);
    process.exitCode = 1;
  });
}
