// Creates DEPLOYER_KEY and COLLECTOR_KEY in .env if missing. Prints addresses only.
const fs = require("fs");
const path = require("path");
const { Wallet } = require("ethers");

const envPath = path.join(__dirname, "..", ".env");
let text = fs.existsSync(envPath) ? fs.readFileSync(envPath, "utf8") : "";

function read(name) {
  const m = text.match(new RegExp(`^${name}=(\\S+)\\s*$`, "m"));
  return m ? m[1] : null;
}

for (const name of ["DEPLOYER_KEY", "COLLECTOR_KEY"]) {
  let key = read(name);
  if (!key) {
    key = Wallet.createRandom().privateKey;
    if (text && !text.endsWith("\n")) text += "\n";
    text += `${name}=${key}\n`;
    fs.writeFileSync(envPath, text);
  }
  console.log(`${name.replace("_KEY", "")} address: ${new Wallet(key).address}`);
}
