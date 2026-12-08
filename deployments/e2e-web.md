# Layby web app, live e2e on Aevum testnet (chain 44005)

Every transaction sent while Playwright drove the real app (`web/e2e/live`). Written by `web/e2e/live/chain.mjs`.

Run 2026-12-07/08. Roles: merchant `0x5adC…c50B` (DEPLOYER), buyer `0x4Ab6…D47a`, buyer smart account `0x13b3…5A4D`, collector `0xc8Fc…E9BB` (the already-running collector process; no second one was started). Plans: 4 = S2 (wallet, paid off), 5 = S3 (pay now + cancel), 6 = S4 (stop future payments, foreclosed), 7 = S5 D (smart account, collector UserOps, paid off), 8 = S5 E (key revoked, foreclosed), 9 = S1 rerun (delisted by cleanup). The first S5 attempt (07T23:28) stopped when the RPC host stopped resolving (DNS); listings 7 and 8 from it were reused by the rerun.

'UI' rows were sent by the injected test wallet when Playwright clicked the app; 'test harness' rows were sent from Node (buyer top-ups, cleanup); 'collector' rows came from the running collector.

| When (UTC) | Scenario | Step | Tx |
|---|---|---|---|
| 2026-12-07T23:14:13 | S1 | merchant: mint() (UI) | [0x25b9eec3…](https://explorer-test.qday.info/tx/0x25b9eec3346109a37e295bd068cc9b99e6ae2247ff700fa9396104cf229bc700) |
| 2026-12-07T23:14:21 | S1 | merchant: approve() (UI) | [0x1053aefd…](https://explorer-test.qday.info/tx/0x1053aefd810f4d3cc940e81b7d4b3e72a049751f595d65fcd976065b01b6c307) |
| 2026-12-07T23:14:24 | S1 | merchant: list() (UI) | [0x329e23a9…](https://explorer-test.qday.info/tx/0x329e23a999aee408ea67055631a938b43cbd671d4b99350f3c9e06269066452c) |
| 2026-12-07T23:15:04 | S2 | fund buyer 0.2 tUSD8 (test harness) | [0x25631374…](https://explorer-test.qday.info/tx/0x25631374827f00b9ecf5e8f91df2ee8deb5772ecbbc4cd7c89749333811b070e) |
| 2026-12-07T23:15:15 | S2 | buyer: checkoutWithAuths(4, 1796685242, [4]) (UI) | [0x96326f64…](https://explorer-test.qday.info/tx/0x96326f64ad0e0f16b1f7781bdca29458217f73f1d658dab4c31cfa119e4b8608) |
| 2026-12-07T23:21:22 | S2 | collector: Paid k=1 on plan 4 | [0xa48e0288…](https://explorer-test.qday.info/tx/0xa48e0288795da29d71ccebabb79f79a794be91992163caec5c36a8a54050fe44) |
| 2026-12-07T23:21:22 | S2 | collector: Paid k=2 on plan 4 | [0xfe80cf61…](https://explorer-test.qday.info/tx/0xfe80cf61ef87d0eb1b9e881cef2d2b931bfc7ad7ca1a3aa161d9ee936a3a29a3) |
| 2026-12-07T23:21:22 | S2 | collector: Paid k=3 on plan 4 | [0x78d1c14a…](https://explorer-test.qday.info/tx/0x78d1c14a18c0bacb7145696e103f1403825ac80f9ecdb90cd3cd8cce5cb06cb3) |
| 2026-12-07T23:21:22 | S2 | collector: PaidOff on plan 4 | [0x78d1c14a…](https://explorer-test.qday.info/tx/0x78d1c14a18c0bacb7145696e103f1403825ac80f9ecdb90cd3cd8cce5cb06cb3) |
| 2026-12-07T23:21:53 | S3 | merchant: mint(0x5adCf7..., ...) (UI) | [0x7057f4e8…](https://explorer-test.qday.info/tx/0x7057f4e8ebb9faafaa175fd5f2278be03dc93f703e164bd097e35430883e99ec) |
| 2026-12-07T23:21:56 | S3 | merchant: approve(0x37f9Aa..., 5) (UI) | [0x3b6869c9…](https://explorer-test.qday.info/tx/0x3b6869c9ed782026ed9ee0b74ed3dff8e7b617ef79f3e516c88f600a4b95cf33) |
| 2026-12-07T23:21:59 | S3 | merchant: list(0x9Dc410..., 5, 200000) (UI) | [0xf73836de…](https://explorer-test.qday.info/tx/0xf73836de57df1e99874a00ffb1279ed3435d41ce6a9530d7627bf4c5af2b2bb5) |
| 2026-12-07T23:22:14 | S3 | fund buyer 0.1 tUSD8 (test harness) | [0x8798a448…](https://explorer-test.qday.info/tx/0x8798a448326968b1a711f91782be9ed64ef52257e83460d287863530d0a06355) |
| 2026-12-07T23:22:22 | S3 | buyer: checkoutWithAuths(5, 1796685669, [4]) (UI) | [0xab5392c7…](https://explorer-test.qday.info/tx/0xab5392c7f78f61baa8f6c8ea8fa1738eb857734d9554e9fed0b9c02e9f066974) |
| 2026-12-07T23:22:28 | S3 | buyer: approve(0x37f9Aa..., 50000) (UI) | [0xdeed07bc…](https://explorer-test.qday.info/tx/0xdeed07bc3275e7e1061f31e8154858e2c378a194228372d42add2560d7f41d1f) |
| 2026-12-07T23:22:31 | S3 | buyer: payNext(5) (UI) | [0xe0a37dce…](https://explorer-test.qday.info/tx/0xe0a37dce203541404c60dd2f6317b6a18c0f770c3d1ad889982d7c02987d5bbf) |
| 2026-12-07T23:22:38 | S3 | buyer: cancel(5) (UI) | [0xe5919c91…](https://explorer-test.qday.info/tx/0xe5919c9196ad2b936e1dc3d0dd88ded47d7643df3496cc91de8a79eaf0f93fe6) |
| 2026-12-07T23:22:54 | S4 | merchant: mint(0x5adCf7..., ...) (UI) | [0x2e77fe13…](https://explorer-test.qday.info/tx/0x2e77fe1314558d1857e70961b4a1dd94442f8faeb88d47d2297150e455d10cb9) |
| 2026-12-07T23:23:02 | S4 | merchant: approve(0x37f9Aa..., 6) (UI) | [0x74982259…](https://explorer-test.qday.info/tx/0x74982259c088e30ae2a0651b35507d6cf8e20d8d75e6482a908e5705724d2cfa) |
| 2026-12-07T23:23:04 | S4 | merchant: list(0x9Dc410..., 6, 200000) (UI) | [0xed241546…](https://explorer-test.qday.info/tx/0xed24154682f011a14a576ad7058bd3d8cb108bfe4f4cd9359d44893d36784714) |
| 2026-12-07T23:23:20 | S4 | buyer: checkoutWithAuths(6, 1796685728, [4]) (UI) | [0x69837900…](https://explorer-test.qday.info/tx/0x69837900321efd63a54d6c6c1d953af3f7243c645486cb4c4bd364e06231ac56) |
| 2026-12-07T23:23:31 | S4 | buyer: cancelAuthorization(0x4Ab6c8..., ..., 28) (UI) | [0xae503b71…](https://explorer-test.qday.info/tx/0xae503b715ab04c0d2ad3fcb1303ad813cf443c5fb40e76fe3911bbce7fa648ef) |
| 2026-12-07T23:23:34 | S4 | buyer: cancelAuthorization(0x4Ab6c8..., ..., 28) (UI) | [0x96306829…](https://explorer-test.qday.info/tx/0x96306829bf1e2f399a09dff48d57231a795207cffa016f6bc3af29665d45d67d) |
| 2026-12-07T23:23:37 | S4 | buyer: cancelAuthorization(0x4Ab6c8..., ..., 28) (UI) | [0x189d5bb9…](https://explorer-test.qday.info/tx/0x189d5bb9c6d20d8409aedb1f7bf959ba18cb588b76559d1b8cec090bffa5d282) |
| 2026-12-07T23:27:30 | S4 | collector: Foreclosed on plan 6 | [0x27f0b22f…](https://explorer-test.qday.info/tx/0x27f0b22fed3cfd842a382c8f4af8cec6315fdf0beb36a59ff66155fd67d720d8) |
| 2026-12-07T23:27:58 | S5 | merchant: mint(0x5adCf7..., ...) (UI) | [0xc16ce4d0…](https://explorer-test.qday.info/tx/0xc16ce4d00cc51c4701934d1b08ef1ef79a31f50dbf9f31be24226bb0c5be3cf9) |
| 2026-12-07T23:28:01 | S5 | merchant: approve(0x37f9Aa..., 7) (UI) | [0xc1518fd9…](https://explorer-test.qday.info/tx/0xc1518fd94171acf40d9f1dc4ec12b4223d27994a48fc6870511dc3ae5c87f39b) |
| 2026-12-07T23:28:04 | S5 | merchant: list(0x9Dc410..., 7, 200000) (UI) | [0x7725b286…](https://explorer-test.qday.info/tx/0x7725b28651d949617df9383191154b3bbfaf88060804022f1b7aab568c0d3a28) |
| 2026-12-07T23:28:10 | S5 | merchant: mint(0x5adCf7..., ...) (UI) | [0x095f9249…](https://explorer-test.qday.info/tx/0x095f92495777dcb0d43533ff455c96d39040cc4ba5598a8b552281fdededbfd2) |
| 2026-12-07T23:28:14 | S5 | merchant: approve(0x37f9Aa..., 8) (UI) | [0x9a6a7563…](https://explorer-test.qday.info/tx/0x9a6a75632ab8ff114c7fe9ab9f4ea59785a217e21d958546afc5932f58c38642) |
| 2026-12-07T23:28:21 | S5 | merchant: list(0x9Dc410..., 8, 50000) (UI) | [0xaeaedc2d…](https://explorer-test.qday.info/tx/0xaeaedc2d1852029438ce36bbfdd640f8327aeb9fe8777614ed380fed7f5e307f) |
| 2026-12-07T23:28:35 | S5 | fund buyer 0.19 tUSD8 (test harness) | [0xd8e4146c…](https://explorer-test.qday.info/tx/0xd8e4146c571692fdfcbf14aa53c151f6ec89a20ff4647dd08c42708f5d88a1cb) |
| 2026-12-08T07:01:21 | S5 | buyer: createAccount(0x4Ab6c8..., 0) (UI) | [0x18027c98…](https://explorer-test.qday.info/tx/0x18027c9864e3133b45fa1daaa5347f98916df8d89ce1b2b582ff2662649c51e2) |
| 2026-12-08T07:01:32 | S5 | buyer: transfer(0x13b3Df..., 250000) (UI) | [0x843f5672…](https://explorer-test.qday.info/tx/0x843f56728d7320734bd884f4b8bc1699d66f13af1de9c2917c6c98311bc9fa88) |
| 2026-12-08T07:01:37 | S5 | buyer: send 0.05 tQDAY (UI) | [0x5777285b…](https://explorer-test.qday.info/tx/0x5777285b55df67fdfdac2189064bc377a12f1de3081fb1431460f5710f21e8d2) |
| 2026-12-08T07:01:44 | S5 | buyer: executeBatch([approve, checkout(7), 0x61f77cc9]) (UI) | [0x825b9a2d…](https://explorer-test.qday.info/tx/0x825b9a2de0d637dfc226110541436f7173fc7ae5222d51f571f51ab809f2e7ca) |
| 2026-12-08T07:01:54 | S5 | buyer: executeBatch([approve, checkout(8), 0x61f77cc9]) (UI) | [0x33fb7f8a…](https://explorer-test.qday.info/tx/0x33fb7f8af3cbe5576a048f11358a2072d9c3fc92993225341ac1c9889c5513f2) |
| 2026-12-08T07:02:09 | S5 | buyer: revokeSession(0xc8Fc6f..., 8) (UI) | [0xa09a13fc…](https://explorer-test.qday.info/tx/0xa09a13fcaf5b17af9c214dd9a99c23b0fe9186ee0ec22f884419008634b0dfec) |
| 2026-12-08T07:07:52 | S5 | collector: Paid k=1 on plan 7 (UserOp via EntryPoint.handleOps) | [0xb651da93…](https://explorer-test.qday.info/tx/0xb651da938f9565e2c03d6e94cb95abc093d892d8196b902b7b6d6057776c9c70) |
| 2026-12-08T07:07:52 | S5 | collector: Paid k=2 on plan 7 (UserOp via EntryPoint.handleOps) | [0xf9575b06…](https://explorer-test.qday.info/tx/0xf9575b064d270bd61fb3738f50c54bf5841378362ca291cfa0dfe109f92600ef) |
| 2026-12-08T07:07:53 | S5 | collector: Paid k=3 on plan 7 (UserOp via EntryPoint.handleOps) | [0x8bf7da98…](https://explorer-test.qday.info/tx/0x8bf7da98e4312a410e79d46cf2e47d753d0336238aadf9b2d87ac6e78a1fd79a) |
| 2026-12-08T07:07:53 | S5 | collector: PaidOff on plan 7 (UserOp via EntryPoint.handleOps) | [0x8bf7da98…](https://explorer-test.qday.info/tx/0x8bf7da98e4312a410e79d46cf2e47d753d0336238aadf9b2d87ac6e78a1fd79a) |
| 2026-12-08T07:07:57 | S5 | collector: Foreclosed on plan 8 | [0x03c75c10…](https://explorer-test.qday.info/tx/0x03c75c10442a8239d685fac3be084c98d27cac76c6a7d381e82ed307f29d4313) |
| 2026-12-08T07:09:08 | S1 | merchant: mint(0x5adCf7..., ...) (UI) | [0xd3aced14…](https://explorer-test.qday.info/tx/0xd3aced1498249e2e7d71b6487f52fbd2b420421929e19e157cdf756fb896e333) |
| 2026-12-08T07:09:11 | S1 | merchant: approve(0x37f9Aa..., 9) (UI) | [0x8edef4d1…](https://explorer-test.qday.info/tx/0x8edef4d1d2728888bed4d862e88e5e6cb831ef6ff1fc81dfaf0c5223f77bde70) |
| 2026-12-08T07:09:14 | S1 | merchant: list(0x9Dc410..., 9, 200000) (UI) | [0xc6542ffc…](https://explorer-test.qday.info/tx/0xc6542ffcbc6475885474184c557f5ee8081594534db118dae4e3de3436370dae) |
| 2026-12-08T07:09:37 | cleanup | merchant: delist(9) (harness cleanup) | [0xfc52c400…](https://explorer-test.qday.info/tx/0xfc52c4006bb45267bf73bfc0906909aa10f2cbd466f809904a47522a843e31e4) |
