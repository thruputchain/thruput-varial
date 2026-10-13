const fs = require("fs");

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
  if (
    !value ||
    Object.keys(value).some((key) => !keys.includes(key)) ||
    value.version !== 1 ||
    value.network !== "localnet" ||
    !/^[0-9a-f]{64}$/.test(value.networkHash) ||
    ![value.factory, value.router, value.handler, value.driver].every(
      (address) => /^0x[0-9a-f]{64}$/.test(address),
    ) ||
    !Array.isArray(value.tokens) ||
    value.tokens.length !== 2 ||
    !value.tokens.every(
      (token) =>
        token &&
        Object.keys(token).every((key) =>
          ["address", "symbol", "decimals"].includes(key),
        ) &&
        /^0x[0-9a-f]{64}$/.test(token.address) &&
        typeof token.symbol === "string" &&
        token.symbol.length > 0 &&
        token.symbol.length <= 32 &&
        Number.isInteger(token.decimals) &&
        token.decimals >= 0 &&
        token.decimals <= 18,
    )
  )
    throw new Error("Invalid public local swap deployment");
  return value;
};
