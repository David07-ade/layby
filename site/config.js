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
  layby: null,
  demoPass: null,
  accountFactory: null,
  entryPoint: '0x0000000071727De22E5E9d8BAf0edAc6f37da032',
  // Address the collector agent uses as its session key for smart-account plans (it only pays gas).
  collector: null,
  // Block the Layby contract was deployed in; event scans start here.
  deployBlock: 0,
};
