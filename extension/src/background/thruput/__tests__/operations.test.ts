import { Keypair } from "stellar-sdk";
import {
  addressFromBase58,
  addressToStrkey,
  ThruputError,
  toBase58,
} from "@thruputchain/client";
import {
  ContractTypeDefKind,
  ContractTypeKind,
  type ContractSpec,
  type ContractType,
  type ContractTypeDef,
} from "@thruputchain/client/contract";

import { thruputAccount } from "thruput/accounts";
import { HOG_TOKEN } from "thruput/networks";

import { describeThruputOperation } from "../operations";
import type { Snapshot } from "../session";

const mockDescribeRequest = jest.fn();
jest.mock("@thruputchain/client", () => ({
  ...jest.requireActual("@thruputchain/client"),
  describeSignedOperationRequest: (...args: unknown[]) =>
    mockDescribeRequest(...args),
}));

const account = thruputAccount(
  Keypair.fromRawEd25519Seed(
    Buffer.from(new Uint8Array(32).fill(8)),
  ).publicKey(),
  "Fixture",
);
const value = {
  data: { networkHash: toBase58(new Uint8Array(32).fill(4)), tokens: {} },
  vault: { accounts: [account] },
} as unknown as Snapshot;

// A hand-built spec, in the shape that the client's decoder reads.
const id = (declared: string) =>
  ({
    crate_name: "test",
    major: "0.1",
    module_path: "test",
    declared,
  }) as never;
const permit = (name: string): [ContractType, ContractTypeDef] => [
  { v: ContractTypeKind.Named, named: { name: id(name), args: [] } },
  {
    v: ContractTypeDefKind.TypeDefStruct,
    struct_def: {
      name: id(name),
      type_params: [],
      fields: [
        { name: "spender", ty: { v: ContractTypeKind.Address } },
        { name: "amount", ty: { v: ContractTypeKind.U64 } },
      ],
    },
  } as never,
];
const preimage = new Uint8Array(80).fill(5);
const described = (name = "Permit") => {
  const [type, typeDef] = permit(name);
  return {
    spec: { type_defs: [typeDef] } as unknown as ContractSpec,
    type,
    typeDef,
    request: { spender: addressFromBase58(account.address), amount: 5n },
    preimage,
  };
};

const client = (tip = 10n) =>
  ({ getChainTip: async () => ({ blockHeight: tip }) }) as never;
const params = {
  account: account.address,
  networkHash: value.data.networkHash,
  verifyingContract: HOG_TOKEN.address,
  blockExpiryHeight: "20",
  nonce: "7",
  body: "0x01",
};

describe("describeThruputOperation", () => {
  beforeEach(() => mockDescribeRequest.mockReset());

  it("types the request from the chain and names known addresses", async () => {
    mockDescribeRequest.mockResolvedValue(described());
    const result = await describeThruputOperation(client(), params, value);
    expect(result.preimage).toBe(preimage);
    expect(result.review).toEqual({
      verifyingContract: HOG_TOKEN.address,
      verifyingContractName: "Native token",
      requestType: "Permit",
      request: `{ spender: ${addressToStrkey(addressFromBase58(account.address))} (Fixture), amount: 5 }`,
      expiryHeight: "20",
      nonce: "7",
    });
    // The operation is for the wallet's own network.
    const [, request] = mockDescribeRequest.mock.calls[0];
    expect(toBase58(request.network)).toBe(value.data.networkHash);
    expect(request.blockExpiryHeight).toBe(20n);
  });

  it("refuses a request that the contract does not type", async () => {
    mockDescribeRequest.mockRejectedValue(
      new ThruputError("signedOperationUntyped", "No readable spec", {
        context: { reason: "noSpec" },
      }),
    );
    await expect(
      describeThruputOperation(client(), params, value),
    ).rejects.toMatchObject({ code: -32602, message: "No readable spec" });
  });

  it("reports a failed read as a network error", async () => {
    mockDescribeRequest.mockRejectedValue(new Error("connection reset"));
    await expect(
      describeThruputOperation(client(), params, value),
    ).rejects.toMatchObject({ code: 4900 });
  });

  it("refuses an operation that has expired", async () => {
    mockDescribeRequest.mockResolvedValue(described());
    await expect(
      describeThruputOperation(client(20n), params, value),
    ).rejects.toMatchObject({
      code: -32602,
      message: "The operation has expired",
    });
  });

  it("refuses a request that the review cannot show in full", async () => {
    mockDescribeRequest.mockResolvedValue(described("P".repeat(100)));
    await expect(
      describeThruputOperation(client(), params, value),
    ).rejects.toMatchObject({
      code: -32602,
      message: "The wallet cannot show this request in full",
    });
  });
});
