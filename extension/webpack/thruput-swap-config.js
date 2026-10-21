const fs = require("fs");
const { parseWalletIdentifier } = require("@thruputchain/client/provider");

const isIdentifier = (value) => {
  try {
    parseWalletIdentifier(value);
    return true;
  } catch {
    return false;
  }
};

// Only public, explicitly selected local fixtures may enter a development build.
module.exports = (env) => {
  if (
    env.PRODUCTION ||
    (env.BUILD_TYPE || "development") !== "development" ||
    !process.env.THRUPUT_LOCAL_SWAP_CONFIG
  )
    return null;
  const value = JSON.parse(
    fs.readFileSync(process.env.THRUPUT_LOCAL_SWAP_CONFIG, "utf8"),
  );
  const keys = [
    "version",
    "network",
    "networkHash",
    "factory",
    "router",
    "handler",
    "driver",
    "tokens",
  ];
  const validPool = (pool) =>
    pool &&
    !Array.isArray(pool) &&
    Object.keys(pool).every((key) => keys.includes(key)) &&
    pool.version === 1 &&
    pool.network === "localnet" &&
    isIdentifier(pool.networkHash) &&
    [pool.factory, pool.router, pool.handler, pool.driver].every((address) =>
      isIdentifier(address),
    ) &&
    Array.isArray(pool.tokens) &&
    pool.tokens.length === 2 &&
    pool.tokens.every(
      (token) =>
        token &&
        Object.keys(token).every((key) =>
          ["address", "symbol", "decimals"].includes(key),
        ) &&
        isIdentifier(token.address) &&
        typeof token.symbol === "string" &&
        token.symbol.length > 0 &&
        token.symbol.length <= 32 &&
        Number.isInteger(token.decimals) &&
        token.decimals >= 0 &&
        token.decimals <= 18,
    );
  const valid =
    value?.version === 2
      ? Object.keys(value).every((key) => ["version", "pools"].includes(key)) &&
        Array.isArray(value.pools) &&
        value.pools.length > 0 &&
        value.pools.length <= 16 &&
        value.pools.every(validPool)
      : validPool(value);
  if (!valid) throw new Error("Invalid public local swap deployment");
  return value;
};
