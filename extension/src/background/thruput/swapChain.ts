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

const value = <T>(result: ContractViewOutcome<T, unknown>): T => {
  if (result.kind !== "return")
    throw new Error("Swap deployment is unavailable or incompatible");
  return result.value;
};

export const readSwapSnapshot = async (
  client: CoreThruputClient,
  deployment: SwapDeployment,
  owner: string,
  inputIndex: 0 | 1,
) => {
  const [token0, token1] = deployment.tokens.map((token) =>
    addressFromBase58(token.address),
  );
  const account = addressFromBase58(owner);
  const args = { tokenA: token0, tokenB: token1 };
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
      const { item } = await client.getStorageAt(
        addressFromBase58(contract),
        fromHex0x(key),
      );
      if (item?.kind !== "bytestring" || toBase58(item.bytes) !== expected)
        throw new Error("Swap deployment changed. Reload its configuration.");
    }),
  );
  const read = await client.readViews({
    calls: [
      SwapFactory.v0_1.getPair.viewRequest({
        contract: addressFromBase58(deployment.factory),
        args,
      }),
      SwapFactory.v0_1.poolAddresses.viewRequest({
        contract: addressFromBase58(deployment.factory),
        args,
      }),
      SwapHandler.v0_1.poolState.viewRequest({
        contract: addressFromBase58(deployment.handler),
      }),
      ERC20.v0_1.getBalanceOf.viewRequest({
        contract: token0,
        args: { addr: account },
      }),
      ERC20.v0_1.getBalanceOf.viewRequest({
        contract: token1,
        args: { addr: account },
      }),
      ERC20.v0_1.allowance.viewRequest({
        contract: inputIndex === 0 ? token0 : token1,
        args: {
          owner: account,
          spender: addressFromBase58(deployment.handler),
        },
      }),
      ERC20Metadata.v0_1.symbol.viewRequest({ contract: token0 }),
      ERC20Metadata.v0_1.decimals.viewRequest({ contract: token0 }),
      ERC20Metadata.v0_1.symbol.viewRequest({ contract: token1 }),
      ERC20Metadata.v0_1.decimals.viewRequest({ contract: token1 }),
    ] as const,
  });
  const pair = value(read.results[0]);
  const pool = value(read.results[1]);
  const state = value(read.results[2]);
  if (
    !pair ||
    toBase58(pair) !== deployment.handler ||
    toBase58(pool.handler) !== deployment.handler ||
    toBase58(pool.driver) !== deployment.driver ||
    toHex0x(pool.liquidity_token) !== toHex0x(state.liquidity_token)
  )
    throw new Error("Swap deployment changed. Reload its configuration.");
  if (
    value(read.results[6]) !== deployment.tokens[0].symbol ||
    value(read.results[7]) !== BigInt(deployment.tokens[0].decimals) ||
    value(read.results[8]) !== deployment.tokens[1].symbol ||
    value(read.results[9]) !== BigInt(deployment.tokens[1].decimals)
  )
    throw new Error("Swap token metadata changed");
  return {
    height: read.height,
    reserves: state.reserves,
    balances: [value(read.results[3]), value(read.results[4])] as const,
    allowance: value(read.results[5]),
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
    { contractAddress: addressFromBase58(deployment.driver) },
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
      contractAddresses: [addressFromBase58(record.quote.deployment.handler)],
    }),
    events[1].filter({
      contractAddresses: [addressFromBase58(record.quote.deployment.driver)],
    }),
  ];
  const seen = new Set<string>();
  let cursor: Uint8Array | undefined;
  for (let pageIndex = 0; pageIndex < 20; pageIndex++) {
    const page = await client.getEvents({
      filters,
      order: "ascending",
      anchor: { height: from },
      limit: 200,
      ...(cursor ? { cursor } : {}),
    });
    if (page.oldestBlock > from)
      throw new Error("Event history no longer covers this swap");
    for (const item of page.events) {
      if (
        toBase58(item.event.contractAddress) === record.quote.deployment.driver
      ) {
        const failed = events[1].decode(item.event);
        if (failed && toBase58(failed.topics.request_id) === record.requestId)
          return {
            phase: SwapPhase.FAILED,
            executionHash: toBase58(item.txHash),
            diagnostic: "The queued swap failed",
          };
      } else if (
        toBase58(item.event.contractAddress) === record.quote.deployment.handler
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
          executionHash: toBase58(item.txHash),
          diagnostic: undefined,
        };
      }
    }
    if (!page.cursor.length) return {};
    const key = toHex0x(page.cursor);
    if (seen.has(key)) throw new Error("Swap history cursor did not advance");
    seen.add(key);
    cursor = page.cursor;
  }
  throw new Error("Swap history is still catching up. Check again.");
};
