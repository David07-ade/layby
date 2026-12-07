// Test wrapper around site/lib/sign.js with hardhat's ethers bound.
const { ethers } = require("hardhat");
const lib = require("../../site/lib/sign.js");

/// signAuths(token, buyerSigner, layby, id, start) -> Sig[]
async function signAuths(token, buyer, layby, id, start) {
  return lib.signAuths(ethers, { token, buyer, layby, id, start });
}

async function authTypedData(token, buyer, layby, id, start) {
  return lib.authTypedData(ethers, { token, buyer, layby, id, start });
}

module.exports = { signAuths, authTypedData, TYPES: lib.TYPES };
