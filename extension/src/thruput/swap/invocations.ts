import { addressFromBase58, defaultWalletAdapter } from "@thruputchain/client";
import { gasAmount } from "@thruputchain/protocol";
import { ERC20 } from "./generated/erc20";
import { SwapRouter } from "./generated/swap-router";
import { SwapDriver } from "./generated/swap-driver";
import {
  SWAP_EXECUTION_BUDGET,
  QUEUE_EXECUTION_BUDGET,
  type SwapDeployment,
  type SwapQuote,
} from "./types";

const TARGET_GAS = gasAmount(10_000_000n);
export const swapInvocation = (quote: SwapQuote) => {
  const { deployment, inputIndex } = quote;
  const tokenIn = addressFromBase58(deployment.tokens[inputIndex].address);
  const calls = [
    ...(BigInt(quote.allowanceIncrease) > 0n
      ? [
          ERC20.v0_1.adjustAllowance.invocation(tokenIn, TARGET_GAS, {
            spender: addressFromBase58(deployment.handler),
            difference: BigInt(quote.allowanceIncrease),
          }),
        ]
      : []),
    SwapRouter.v0_1.swapExactTokensForTokens.invocation(
      addressFromBase58(deployment.router),
      TARGET_GAS,
      {
        tokenIn,
        tokenOut: addressFromBase58(deployment.tokens[1 - inputIndex].address),
        amountIn: BigInt(quote.amountIn),
        amountOutMin: BigInt(quote.minimumOut),
        recipient: addressFromBase58(quote.account),
      },
    ),
  ];
  return defaultWalletAdapter.createBatchRootInvocation!(
    addressFromBase58(quote.account),
    { invocations: calls, gasLimit: gasAmount(SWAP_EXECUTION_BUDGET) },
  );
};

export const processingInvocation = (
  account: string,
  deployment: SwapDeployment,
) =>
  defaultWalletAdapter.createRootInvocation(addressFromBase58(account), {
    invocation: SwapDriver.v0_1.processRequests.invocation(
      addressFromBase58(deployment.driver),
      gasAmount(13_700_000n),
    ),
    gasLimit: gasAmount(QUEUE_EXECUTION_BUDGET),
  });
