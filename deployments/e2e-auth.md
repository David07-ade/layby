# Layby e2e run: auth mode

Network aevum (chainId 44005), 2026-12-07T19:54:28.345Z.
Layby [0x37f9Aaf3D24B57b24cfa119BF29e324C668e4bC5](https://explorer-test.qday.info/address/0x37f9Aaf3D24B57b24cfa119BF29e324C668e4bC5), DemoPass [0x9Dc410FA7698cE593837B484f60E295612E269D3](https://explorer-test.qday.info/address/0x9Dc410FA7698cE593837B484f60E295612E269D3), token [0x456569838f1d43009A91ebA4263147Afd7233483](https://explorer-test.qday.info/address/0x456569838f1d43009A91ebA4263147Afd7233483).

1. Mode: auth on aevum (chainId 44005)
2. Merchant / fee recipient: [0x5adCf7d20877cB88dCA3ca031e42e4903a44c50B](https://explorer-test.qday.info/address/0x5adCf7d20877cB88dCA3ca031e42e4903a44c50B); collector: [0xc8Fc6f37c6840e56B31c92Caf8893AC15471E9BB](https://explorer-test.qday.info/address/0xc8Fc6f37c6840e56B31c92Caf8893AC15471E9BB); buyer: [0x4Ab6c8AC0862E7c764F6e2f90aC94244AEB8D47a](https://explorer-test.qday.info/address/0x4Ab6c8AC0862E7c764F6e2f90aC94244AEB8D47a)
3. Mint Demo Pass #1 to merchant: [0xabc5892d…](https://explorer-test.qday.info/tx/0xabc5892d5c7b4872a2bdc941ef1f8e96c203d39ef709d08ee1eecdec2b92c1a9)
4. Merchant approves Layby for Demo Pass: [0x755ed111…](https://explorer-test.qday.info/tx/0x755ed111c640fca17727ecaf977eb32a2325cfb2e874139fcf8fe283b1c1541b)
5. List pass #1: price 0.2 tUSD8, 25% down, 3 instalments, every 120s, 120s grace, 10% restock: [0x7e2f8469…](https://explorer-test.qday.info/tx/0x7e2f8469208f01c7ea9a8e33a04f33b50f312cef890d6e0c0d0b3da5099cde03)
6. Listing / plan id: 1
7. Fund buyer with 0.2 tQDAY for gas: [0x787f7bd1…](https://explorer-test.qday.info/tx/0x787f7bd1247a595973cd900bec44a07f32a80f801e52d19c5f35f9f72dd66ae5)
8. Fund buyer with 0.2 tUSD8 (target 0.2 tUSD8): [0xae119869…](https://explorer-test.qday.info/tx/0xae119869058f6838f1e996c587611fa28956c3bc381e5707b6aa6c2053bd7e4e)
9. Buyer signed 4 authorisations (down payment + 3 instalments)
10. Checkout with authorisations, down payment 0.05 tUSD8: [0x16427a94…](https://explorer-test.qday.info/tx/0x16427a94b5d0a0d6297af6a3dca553be9a7f2986c2667936e702e25757167a35)
11. Collect instalment 1 of 3 (0.05 tUSD8): [0xce1f4c7f…](https://explorer-test.qday.info/tx/0xce1f4c7f33207599d2dc5ae61e396b00702ad57094c58d17fecd564787437eea)
12. Collect instalment 2 of 3 (0.05 tUSD8): [0x222b57d2…](https://explorer-test.qday.info/tx/0x222b57d249b4994a51b93f64003ee338d7d65a2fbe79654ce84ee8fcb4f0196c)
13. Collect instalment 3 of 3 (0.05 tUSD8): [0x544efe76…](https://explorer-test.qday.info/tx/0x544efe76a5ad11cdd5cd4ecf2cb690904fd418ec5c9cb8dc3ea96c2094f56b34)
14. Final status: PaidOff; paid in: 0.2 tUSD8; pass #1 owner: [0x4Ab6c8AC0862E7c764F6e2f90aC94244AEB8D47a](https://explorer-test.qday.info/address/0x4Ab6c8AC0862E7c764F6e2f90aC94244AEB8D47a)
15. PASS: plan paid off and the pass belongs to the buyer
