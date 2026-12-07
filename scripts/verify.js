// Verifies the contracts in deployments/<network>.json on Blockscout.
//   npx hardhat run scripts/verify.js --network aevum
const fs = require("fs");
const path = require("path");
const hre = require("hardhat");

async function main() {
  const file = path.join(__dirname, "..", "deployments", `${hre.network.name}.json`);
  if (!fs.existsSync(file)) throw new Error(`No deployment file for ${hre.network.name}; run scripts/deploy.js first`);
  const d = JSON.parse(fs.readFileSync(file, "utf8"));
  const jobs = [
    { name: "Layby", address: d.layby, constructorArguments: [d.token, d.feeRecipient, d.feeBps ?? 100], contract: "contracts/Layby.sol:Layby" },
    { name: "DemoPass", address: d.demoPass, constructorArguments: [], contract: "contracts/DemoPass.sol:DemoPass" },
  ];
  if (d.accountFactory) {
    jobs.push({
      name: "LaybyAccountFactory",
      address: d.accountFactory,
      constructorArguments: [d.entryPoint],
      contract: "contracts/aa/LaybyAccountFactory.sol:LaybyAccountFactory",
    });
  }
  let failed = 0;
  for (const j of jobs) {
    try {
      await hre.run("verify:verify", { address: j.address, constructorArguments: j.constructorArguments, contract: j.contract });
      console.log(`${j.name}: verified ${j.address}`);
    } catch (e) {
      if (/already verified/i.test(e.message)) console.log(`${j.name}: already verified ${j.address}`);
      else { failed++; console.error(`${j.name}: verification failed: ${e.message}`); }
    }
  }
  if (failed) process.exitCode = 1;
}

main().catch((e) => { console.error(e.message); process.exitCode = 1; });
