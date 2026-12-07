# Layby e2e run: account mode

Network aevum (chainId 44005), 2026-12-07T20:11:14.576Z.
Layby [0x37f9Aaf3D24B57b24cfa119BF29e324C668e4bC5](https://explorer-test.qday.info/address/0x37f9Aaf3D24B57b24cfa119BF29e324C668e4bC5), DemoPass [0x9Dc410FA7698cE593837B484f60E295612E269D3](https://explorer-test.qday.info/address/0x9Dc410FA7698cE593837B484f60E295612E269D3), token [0x456569838f1d43009A91ebA4263147Afd7233483](https://explorer-test.qday.info/address/0x456569838f1d43009A91ebA4263147Afd7233483).

1. Mode: account on aevum (chainId 44005)
2. Merchant / fee recipient: [0x5adCf7d20877cB88dCA3ca031e42e4903a44c50B](https://explorer-test.qday.info/address/0x5adCf7d20877cB88dCA3ca031e42e4903a44c50B); collector: [0xc8Fc6f37c6840e56B31c92Caf8893AC15471E9BB](https://explorer-test.qday.info/address/0xc8Fc6f37c6840e56B31c92Caf8893AC15471E9BB); buyer: [0x4Ab6c8AC0862E7c764F6e2f90aC94244AEB8D47a](https://explorer-test.qday.info/address/0x4Ab6c8AC0862E7c764F6e2f90aC94244AEB8D47a)
3. Mint Demo Pass #3 to merchant: [0xda4d542f…](https://explorer-test.qday.info/tx/0xda4d542f8be410079b1460ef03d84e6f5e7ad5cac73a8c0996934b420f692216)
4. List pass #3: price 0.2 tUSD8, 25% down, 3 instalments, every 120s, 120s grace, 10% restock: [0x9c778a9e…](https://explorer-test.qday.info/tx/0x9c778a9ebc8381069208a9a0d0de4450be45da8c9188380042046a07c0b9698f)
5. Listing / plan id: 3
6. Fund buyer with 0.0004522584 tQDAY for gas: [0x8d646af0…](https://explorer-test.qday.info/tx/0x8d646af04bdf4448bcd3f99e7dfe83a6ff98cff629fff82ba5c9117e617596da)
7. Return buyer's leftover 0.08 tUSD8 to merchant: [0x958e7905…](https://explorer-test.qday.info/tx/0x958e79059131683896aaae23f077eb636cc6952423a1a18e652794d895f5668d)
8. Create LaybyAccount 0xAa600a849d2f28FB761376BbB758fdd41dB9fA52 for the buyer: [0x17b60e45…](https://explorer-test.qday.info/tx/0x17b60e4534f5d3a08bba7d3081b732bc0a7c7de59e1ccbf2c32e0b5ac7f2ea38)
9. Buyer smart account: [0xAa600a849d2f28FB761376BbB758fdd41dB9fA52](https://explorer-test.qday.info/address/0xAa600a849d2f28FB761376BbB758fdd41dB9fA52) (owner [0x4Ab6c8AC0862E7c764F6e2f90aC94244AEB8D47a](https://explorer-test.qday.info/address/0x4Ab6c8AC0862E7c764F6e2f90aC94244AEB8D47a))
10. Fund account with 0.5 tQDAY for UserOp gas: [0x6c91eac3…](https://explorer-test.qday.info/tx/0x6c91eac30b158a29649913999b58020677414ec08cd986f26f480b73a4f86261)
11. Fund account with 0.2 tUSD8: [0xb0c87ace…](https://explorer-test.qday.info/tx/0xb0c87aceedcbed95c36374e656c5951e9e30649a3ab3b134bd0ad511430c481b)
12. Account batch: approve Layby for 0.2 tUSD8 more, checkout (down payment 0.05 tUSD8), session key for the collector (payNext on plan 3, 3 uses): [0x9ae93039…](https://explorer-test.qday.info/tx/0x9ae93039be8cd6f55b60aee641a80b143406c19138ffbab368d6dd3678880fb1)
13. Collector session-key UserOp pays instalment (handleOps): [0xa8ef8484…](https://explorer-test.qday.info/tx/0xa8ef8484cb9f4da97b0388e16ea98bca0e9d41aaf9f167762da689b267bb476c)
14. Collector session-key UserOp pays instalment (handleOps): [0xa338b13e…](https://explorer-test.qday.info/tx/0xa338b13e10fc6b9daca8ad0eb0c4fe1ab6aadd2baadd4a7c407e495c259231aa)
15. Collector session-key UserOp pays instalment (handleOps): [0x20c685e2…](https://explorer-test.qday.info/tx/0x20c685e2d4b328ab54443a30ee300424e28ab35c58453bb3d802c1abb7b9e0d1)
16. Final status: PaidOff; paid in: 0.2 tUSD8; pass #3 owner: [0xAa600a849d2f28FB761376BbB758fdd41dB9fA52](https://explorer-test.qday.info/address/0xAa600a849d2f28FB761376BbB758fdd41dB9fA52)
17. PASS: smart-account plan paid off by session-key UserOps; the pass belongs to the account
