// Same checked exact-input arithmetic as groundhog-examples/apps/swap/src/swap/quote.ts.
const U256_MAX = (1n << 256n) - 1n;
const bounded = (value: bigint) => {
  if (value < 0n || value > U256_MAX)
    throw new Error("Swap amount exceeds the supported range");
  return value;
};

export const quoteExactInput = (
  amountIn: bigint,
  reserveIn: bigint,
  reserveOut: bigint,
  slippageBps: number,
) => {
  if (amountIn <= 0n || reserveIn <= 0n || reserveOut <= 0n)
    throw new Error("Enter a positive amount in a funded pool");
  if (!Number.isInteger(slippageBps) || slippageBps < 1 || slippageBps > 500)
    throw new Error("Slippage must be between 0.01% and 5%");
  bounded(amountIn);
  bounded(reserveIn);
  bounded(reserveOut);
  const withFee = bounded(amountIn * 997n);
  const output =
    bounded(withFee * reserveOut) /
    bounded(bounded(reserveIn * 1000n) + withFee);
  const minimum = (output * (10000n - BigInt(slippageBps))) / 10000n;
  const spot = bounded(amountIn * reserveOut) / reserveIn;
  if (minimum === 0n) throw new Error("Swap amount is too small");
  return {
    amountOut: output,
    minimumOut: minimum,
    priceImpactBps: spot ? ((spot - output) * 10000n) / spot : 0n,
  };
};
