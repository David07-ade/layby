// Deployment config for the Layby site. Contract addresses are filled in from deployments/aevum.json
// after deploy. On localhost, an optional git-ignored config.local.js can override any value.
window.LAYBY = {
  chainId: 44005,
  chainName: 'Aevum Testnet',
  rpc: 'https://rpc-test.qday.info',
  explorer: 'https://explorer-test.qday.info',
  faucet: 'https://faucet.qday.info',
  token: '0x456569838f1d43009A91ebA4263147Afd7233483',
  tokenDecimals: 6,
  layby: '0x37f9Aaf3D24B57b24cfa119BF29e324C668e4bC5',
  demoPass: '0x9Dc410FA7698cE593837B484f60E295612E269D3',
  accountFactory: '0x1239cc4382e2Ece1b0e72e91C31917168374Ef5e',
  entryPoint: '0x0000000071727De22E5E9d8BAf0edAc6f37da032',
  // Address the collector agent uses as its session key for smart-account plans (it only pays gas).
  collector: '0xc8Fc6f37c6840e56B31c92Caf8893AC15471E9BB',
  // Block the Layby contract was deployed in; event scans start here.
  deployBlock: 5135744,
};
