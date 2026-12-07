// Deploys Layby + DemoPass and allows DemoPass for listing. Prints addresses only.
//   npx hardhat run scripts/deploy.js --network aevum    (uses the real tUSD8)
//   npx hardhat run scripts/deploy.js --network hardhat  (deploys MockUSD8 and mints test balances)
// Writes deployments/<network>.json.
const fs = require("fs");
const path = require("path");

const TUSD8 = "0x456569838f1d43009A91ebA4263147Afd7233483";
const ENTRY_POINT = "0x0000000071727De22E5E9d8BAf0edAc6f37da032";
const FEE_BPS = 100;
const LOCAL_CHAIN_ID = 31337n;

async function deploy(hre, { write = true, log = console.log } = {}) {
  const { ethers, network } = hre;
  const [deployer] = await ethers.getSigners();
  const { chainId } = await ethers.provider.getNetwork();
  const local = chainId === LOCAL_CHAIN_ID;

  let token = TUSD8;
  if (local) {
    const mock = await (await ethers.getContractFactory("MockUSD8")).deploy();
    await mock.waitForDeployment();
    token = await mock.getAddress();
    await (await mock.mint(deployer.address, 1_000_000n * 10n ** 6n)).wait(); // 1M test tUSD8
  } else if (chainId !== 44005n) {
    throw new Error(`Unexpected chainId ${chainId}; expected Aevum (44005) or local (31337)`);
  }

  const feeRecipient = process.env.FEE_RECIPIENT || deployer.address;
  const deployBlock = await ethers.provider.getBlockNumber();

  const layby = await (await ethers.getContractFactory("Layby")).deploy(token, feeRecipient, FEE_BPS);
  await layby.waitForDeployment();
  const demoPass = await (await ethers.getContractFactory("DemoPass")).deploy();
  await demoPass.waitForDeployment();
  await (await layby.setNftAllowed(await demoPass.getAddress(), true)).wait();

  const out = {
    chainId: Number(chainId),
    layby: await layby.getAddress(),
    demoPass: await demoPass.getAddress(),
    token,
    feeRecipient,
    feeBps: FEE_BPS,
    entryPoint: ENTRY_POINT,
    deployBlock,
  };
  if (write) {
    const dir = path.join(__dirname, "..", "deployments");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${network.name}.json`), JSON.stringify(out, null, 2) + "\n");
  }
  log(`network:      ${network.name} (${chainId})`);
  log(`Layby:        ${out.layby}`);
  log(`DemoPass:     ${out.demoPass}`);
  log(`token:        ${out.token}${local ? " (MockUSD8)" : " (tUSD8)"}`);
  log(`feeRecipient: ${out.feeRecipient}`);
  log(`deployBlock:  ${out.deployBlock}`);
  return out;
}

module.exports = { deploy, TUSD8, ENTRY_POINT, FEE_BPS };

if (require.main === module) {
  deploy(require("hardhat")).catch((e) => {
    console.error(e.shortMessage || e.message);
    process.exitCode = 1;
  });
}
