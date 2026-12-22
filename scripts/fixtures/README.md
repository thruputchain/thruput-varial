# Test contracts

`test-thruput-extension.mjs` deploys these contracts on the local node.

## Permit wallet

`permit_wallet.rv32a` is a `SignedOp` verifier. Its `execute_signed_op` returns
a grant that the native token's `transferFromSigned` accepts. The test uses it
to send a batch in which a later call gets a token that an earlier call
returned. The test reads the contract's interface from its embedded spec.

It is a copy of `tests/integration/fixtures/permit_wallet.rv32a` in
thruput-sdk-ts at commit `24d9c4b`. That folder's README tells how to build it.

- SHA-256: `778759fdd08657aba63c3b39dc862eacff584909eef9094b2860cbb1989a48d5`.
- Source: thruput-sdk-rs at `7d72bf41ee3e0b5e9120f852323440c405950d37` (SDK
  0.68.0-rc.3), with the patch in the thruput-sdk-ts fixtures folder.
- Built with CLI 0.50.0-rc.1 and rustc 1.98.0-nightly (f46ec5218 2026-06-30).
