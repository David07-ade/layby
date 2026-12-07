require("dotenv").config();
require("@nomicfoundation/hardhat-ethers");
require("@nomicfoundation/hardhat-chai-matchers");
require("@nomicfoundation/hardhat-verify");

const accounts = process.env.DEPLOYER_KEY ? [process.env.DEPLOYER_KEY] : [];

const networks = {
  aevum: { url: "https://rpc-test.qday.info", chainId: 44005, accounts },
};
if (process.env.FORK === "1") {
  // Hardhat 2.20.1 can't read Aevum block headers directly (withdrawalsRoot without withdrawals),
  // so forks go through scripts/fork-proxy.js by default. `npm run test:fork` starts it.
  networks.hardhat = {
    chainId: 44005,
    hardfork: "shanghai",
    forking: { url: process.env.FORK_URL || "http://127.0.0.1:8547" },
    chains: { 44005: { hardforkHistory: { shanghai: 0 } } },
  };
}

/** @type import('hardhat/config').HardhatUserConfig */
module.exports = {
  solidity: {
    version: "0.8.24",
    settings: { optimizer: { enabled: true, runs: 200 }, evmVersion: "shanghai" },
  },
  networks,
  etherscan: {
    apiKey: { aevum: "layby" },
    customChains: [
      {
        network: "aevum",
        chainId: 44005,
        urls: {
          apiURL: "https://explorer-test.qday.info/api",
          browserURL: "https://explorer-test.qday.info",
        },
      },
    ],
  },
  sourcify: { enabled: false },
};
