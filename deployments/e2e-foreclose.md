# Layby e2e run: foreclose mode

Network aevum (chainId 44005), 2026-12-07T20:02:45.862Z.
Layby [0x37f9Aaf3D24B57b24cfa119BF29e324C668e4bC5](https://explorer-test.qday.info/address/0x37f9Aaf3D24B57b24cfa119BF29e324C668e4bC5), DemoPass [0x9Dc410FA7698cE593837B484f60E295612E269D3](https://explorer-test.qday.info/address/0x9Dc410FA7698cE593837B484f60E295612E269D3), token [0x456569838f1d43009A91ebA4263147Afd7233483](https://explorer-test.qday.info/address/0x456569838f1d43009A91ebA4263147Afd7233483).

1. Mode: foreclose on aevum (chainId 44005)
2. Merchant / fee recipient: [0x5adCf7d20877cB88dCA3ca031e42e4903a44c50B](https://explorer-test.qday.info/address/0x5adCf7d20877cB88dCA3ca031e42e4903a44c50B); collector: [0xc8Fc6f37c6840e56B31c92Caf8893AC15471E9BB](https://explorer-test.qday.info/address/0xc8Fc6f37c6840e56B31c92Caf8893AC15471E9BB); buyer: [0x4Ab6c8AC0862E7c764F6e2f90aC94244AEB8D47a](https://explorer-test.qday.info/address/0x4Ab6c8AC0862E7c764F6e2f90aC94244AEB8D47a)
3. Mint Demo Pass #2 to merchant: [0xf8efce58…](https://explorer-test.qday.info/tx/0xf8efce58ecba28594a0412e99d17c5b480e746ad93756c9632e3c84ec4b029ef)
4. List pass #2: price 0.2 tUSD8, 25% down, 3 instalments, every 120s, 120s grace, 10% restock: [0x6f022f17…](https://explorer-test.qday.info/tx/0x6f022f17786f0ee094e6b3aa0e78489fd57453cee753249acd42372c27337ddb)
5. Listing / plan id: 2
6. Fund buyer with 0.0004522584 tQDAY for gas: [0xcd9ad3da…](https://explorer-test.qday.info/tx/0xcd9ad3daafdc5e6d24b2a7d3af5225cd639acf9d0be58b09db4ad120f421f6ae)
7. Fund buyer with 0.1 tUSD8 (target 0.1 tUSD8): [0x6510e1c7…](https://explorer-test.qday.info/tx/0x6510e1c7d2ef7c72e053701bfd4b6e0c320a69b8b8a427ef7b3b67229d6bbfc3)
8. Buyer signed 4 authorisations (down payment + 3 instalments)
9. Checkout with authorisations, down payment 0.05 tUSD8: [0x0b540056…](https://explorer-test.qday.info/tx/0x0b54005626c9506d108e6e636249f8f80804c3939084572d8e6da024ff414abe)
10. Collect instalment 1 of 3 (0.05 tUSD8): [0xb004e0f0…](https://explorer-test.qday.info/tx/0xb004e0f0d5136bd05cf74c5d3bd181828aa18f17c6a05318c60a652d6ca8169f)
11. Collect instalment 2 not sent: its window is about to close
12. Foreclose plan 2 (instalment 2 unpaid after grace): [0x07286d0e…](https://explorer-test.qday.info/tx/0x07286d0eb71cf50f80d3307ec69a381284eeca19b0c5ed22878ebdb00209501c)
13. Refund to buyer: 0.08 tUSD8; restock fee to merchant: 0.02 tUSD8
14. Final status: Foreclosed; paid in: 0.1 tUSD8; pass #2 owner: [0x5adCf7d20877cB88dCA3ca031e42e4903a44c50B](https://explorer-test.qday.info/address/0x5adCf7d20877cB88dCA3ca031e42e4903a44c50B)
15. PASS: plan foreclosed, buyer refunded minus restock, pass back with the merchant
