import {
  addressFromBase58,
  toBase58,
  fromHex0x,
  toHex0x,
  prepareTransaction,
  type CoreThruputClient,
  type ContractViewOutcome,
  type TransactionReceipt,
} from "@thruputchain/client";
import { ERC20, ERC20Metadata } from "thruput/swap/generated/erc20";
import type { WalletAccount } from "@thruputchain/client/provider";
import { SwapFactory } from "thruput/swap/generated/swap-factory";
import { SwapHandler, swap_if } from "thruput/swap/generated/swap-handler";
import { batch_driver } from "thruput/swap/generated/swap-driver";
import { swapInvocation, processingInvocation } from "thruput/swap/invocations";
import {
  SwapPhase,
  type SwapDeployment,
  type SwapQuote,
  type SwapRecord,
} from "thruput/swap/types";
import { publicThruputAccount } from "./portfolio";
import { waitForThruputRead } from "./network";

export const swapViewValue = <T>(
  result: ContractViewOutcome<T, unknown>,
): T => {
  if (result.kind !== "return")
    throw new Error("Swap deployment is unavailable or incompatible");
  return result.value;
};

export const verifySwapFactory = async (
  client: CoreThruputClient,
  deployment: Pick<SwapDeployment, "factory" | "router">,
) => {
  // Pinned sdk storage layout, from the example seeder's seedStorageKey:
  // Factory.router (field 2), Router.cfg.factory (field 0). There are no ABI getters.
  const relationships = [
    [
      deployment.factory,
      "0xd6b776b91d4abcd96d165059d6001a6d51161844e7b9f2e422615dfe86d24af9",
      deployment.router,
    ],
    [
      deployment.router,
      "0x5c2d0d5ecbd635b453c3a6f395812eb71dc0990bdd32f1b704d45cef1bc2a461",
      deployment.factory,
    ],
  ];
  await Promise.all(
    relationships.map(async ([contract, key, expected]) => {
      const { item } = await client.getStorage({
        address: addressFromBase58(contract),
        key: fromHex0x(key),
      });
      if (
        !item ||
        !("kind" in item) ||
        item.kind !== "bytestring" ||
        toBase58(item.bytes) !== expected
      )
        throw new Error("Swap deployment changed. Reload its configuration.");
    }),
  );
};

export const readSwapSnapshot = async (
  client: CoreThruputClient,
  deployment: SwapDeployment,
  owner: string,
  inputIndex: 0 | 1,
  minStateBlockHeight?: bigint,
) => {
  const [token0, token1] = deployment.tokens.map((token) =>
    addressFromBase58(token.address),
  );
  const account = addressFromBase58(owner);
  const args = { tokenA: token0, tokenB: token1 };
  await verifySwapFactory(client, deployment);
  const read = await waitForThruputRead(() =>
    client.readViews({
      minStateBlockHeight,
      calls: [
        SwapFactory.v0_1.getPair.viewRequest({
          address: addressFromBase58(deployment.factory),
          args,
        }),
        SwapFactory.v0_1.poolAddresses.viewRequest({
          address: addressFromBase58(deployment.factory),
          args,
        }),
        SwapHandler.v0_1.poolState.viewRequest({
          address: addressFromBase58(deployment.handler),
        }),
        ERC20.v0_1.getBalanceOf.viewRequest({
          address: token0,
          args: { addr: account },
        }),
        ERC20.v0_1.getBalanceOf.viewRequest({
          address: token1,
          args: { addr: account },
        }),
        ERC20.v0_1.allowance.viewRequest({
          address: inputIndex === 0 ? token0 : token1,
          args: {
            owner: account,
            spender: addressFromBase58(deployment.handler),
          },
        }),
        ERC20Metadata.v0_1.symbol.viewRequest({ address: token0 }),
        ERC20Metadata.v0_1.decimals.viewRequest({ address: token0 }),
        ERC20Metadata.v0_1.symbol.viewRequest({ address: token1 }),
        ERC20Metadata.v0_1.decimals.viewRequest({ address: token1 }),
      ] as const,
    }),
  );
  const pair = swapViewValue(read.results[0]);
  const pool = swapViewValue(read.results[1]);
  const state = swapViewValue(read.results[2]);
  if (
    !pair ||
    toBase58(pair) !== deployment.handler ||
    toBase58(pool.handler) !== deployment.handler ||
    toBase58(pool.driver) !== deployment.driver ||
    toHex0x(pool.liquidity_token) !== toHex0x(state.liquidity_token)
  )
    throw new Error("Swap deployment changed. Reload its configuration.");
  if (
    swapViewValue(read.results[6]) !== deployment.tokens[0].symbol ||
    swapViewValue(read.results[7]) !== BigInt(deployment.tokens[0].decimals) ||
    swapViewValue(read.results[8]) !== deployment.tokens[1].symbol ||
    swapViewValue(read.results[9]) !== BigInt(deployment.tokens[1].decimals)
  )
    throw new Error("Swap token metadata changed");
  return {
    height: read.stateBlockHeight,
    reserves: state.reserves,
    balances: [
      swapViewValue(read.results[3]),
      swapViewValue(read.results[4]),
    ] as const,
    allowance: swapViewValue(read.results[5]),
  };
};

export const prepareSwapEnqueue = async (
  client: CoreThruputClient,
  account: WalletAccount,
  quote: SwapQuote,
) => {
  return prepareTransaction(client, publicThruputAccount(account), {
    invocation: swapInvocation(quote),
    expiryBlocks: 100n,
  });
};

export const prepareSwapCrank = (
  client: CoreThruputClient,
  account: WalletAccount,
  deployment: SwapDeployment,
) =>
  prepareTransaction(client, publicThruputAccount(account), {
    invocation: processingInvocation(account.address, deployment),
    expiryBlocks: 100n,
  });

export const queuedRequestId = (
  receipt: TransactionReceipt,
  deployment: SwapDeployment,
) => {
  const events = batch_driver.v0_1.events.RequestAccepted.allFromReceipt(
    receipt,
    { address: addressFromBase58(deployment.driver) },
  );
  if (events.length !== 1)
    throw new Error("Swap receipt did not identify one queued request");
  return toBase58(events[0].topics.request_id);
};

// Scan retained history by request ID. An empty/partial scan never proves success.
export const observeSwapExecution = async (
  client: CoreThruputClient,
  record: SwapRecord,
): Promise<Partial<SwapRecord>> => {
  if (!record.requestId || record.receiptHeight === undefined) return {};
  const from = BigInt(record.receiptHeight);
  const events = [
    swap_if.v0_1.events.SwapEvent,
    batch_driver.v0_1.events.RequestFailed,
  ] as const;
  const filters = [
    events[0].filter({
      addresses: [addressFromBase58(record.quote.deployment.handler)],
    }),
    events[1].filter({
      addresses: [addressFromBase58(record.quote.deployment.driver)],
    }),
  ];
  let pages = 0;
  for await (const page of client.iterateEventPages({
    filters,
    start: {
      order: "ascending",
      anchor: { kind: "atHeight", blockHeight: from },
    },
    limit: 200,
  })) {
    for (const item of page.events) {
      if (toBase58(item.event.address) === record.quote.deployment.driver) {
        const failed = events[1].decode(item.event);
        if (failed && toBase58(failed.topics.request_id) === record.requestId)
          return {
            phase: SwapPhase.FAILED,
            executionHash: toBase58(item.transactionHash),
            diagnostic: "The queued swap failed",
          };
      } else if (
        toBase58(item.event.address) === record.quote.deployment.handler
      ) {
        const success = events[0].decode(item.event);
        if (
          !success?.fields.request_id ||
          toBase58(success.fields.request_id) !== record.requestId
        )
          continue;
        const { inputIndex, amountIn, minimumOut, account } = record.quote;
        if (
          item.blockHeight < from ||
          toBase58(success.topics.recipient) !== account ||
          toBase58(success.topics.sender) !== account ||
          success.fields.amounts_in[inputIndex] !== BigInt(amountIn) ||
          success.fields.amounts_in[1 - inputIndex] !== 0n ||
          success.fields.amounts_out[inputIndex] !== 0n ||
          success.fields.amounts_out[1 - inputIndex] < BigInt(minimumOut)
        )
          throw new Error("Swap event does not match the reviewed intent");
        return {
          phase: SwapPhase.COMPLETED,
          outputAmount: success.fields.amounts_out[1 - inputIndex].toString(),
          executionHash: toBase58(item.transactionHash),
          diagnostic: undefined,
        };
      }
    }
    if (++pages >= 20 && page.nextCursor !== null)
      throw new Error("Swap history is still catching up. Check again.");
  }
  return {};
};
