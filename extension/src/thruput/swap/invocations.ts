import { addressFromHex, defaultWalletAdapter } from "@groundhogchain/client";
import { gasAmount } from "@groundhogchain/protocol";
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
  const tokenIn = addressFromHex(deployment.tokens[inputIndex].address);
  const calls = [
    ...(BigInt(quote.allowanceIncrease) > 0n
      ? [
          ERC20.v0_1.adjustAllowance.invocation(tokenIn, TARGET_GAS, {
            spender: addressFromHex(deployment.handler),
            difference: BigInt(quote.allowanceIncrease),
          }),
        ]
      : []),
    SwapRouter.v0_1.swapExactTokensForTokens.invocation(
      addressFromHex(deployment.router),
      TARGET_GAS,
      {
        tokenIn,
        tokenOut: addressFromHex(deployment.tokens[1 - inputIndex].address),
        amountIn: BigInt(quote.amountIn),
        amountOutMin: BigInt(quote.minimumOut),
        recipient: addressFromHex(quote.account),
      },
    ),
  ];
  return defaultWalletAdapter.createBatchRootInvocation!(
    addressFromHex(quote.account),
    { invocations: calls, gasLimit: gasAmount(SWAP_EXECUTION_BUDGET) },
  );
};

export const processingInvocation = (
  account: string,
  deployment: SwapDeployment,
) =>
  defaultWalletAdapter.createRootInvocation(addressFromHex(account), {
    invocation: SwapDriver.v0_1.processRequests.invocation(
      addressFromHex(deployment.driver),
      gasAmount(13_700_000n),
    ),
    gasLimit: gasAmount(QUEUE_EXECUTION_BUDGET),
  });
