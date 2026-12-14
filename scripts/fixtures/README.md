# Test contracts

`test-thruput-extension.mjs` deploys these contracts on the local node.

## Permit wallet

`permit_wallet.rv32a` is a `SignedOp` verifier. Its `execute_signed_op` returns
a grant that the native token's `transferFromSigned` accepts. The test uses it
to send a batch in which a later call gets a token that an earlier call
returned. The test reads the contract's interface from its embedded spec.

It is a copy of `tests/integration/fixtures/permit_wallet.rv32a` in
thruput-sdk-ts at commit `ad4f4cb`. That folder's README tells how to build it.

- SHA-256: `2f20963b5ac0e8f61874234680a893e5e9aef908cc2a5de0f90d629e8f608208`.
- Source: thruput-sdk-rs at `0edde76a5ee296d7db68336a6d85e0b2c5dd3c12` (SDK
  0.67.0), with the patch in the thruput-sdk-ts fixtures folder.
- Built with CLI 0.49.1 and rustc 1.98.0-nightly (f46ec5218 2026-06-30).
