import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

export const swapStateDirectory = resolve(
  process.env.THRUPUT_SWAP_STATE_DIR ||
    join(tmpdir(), "freighter-thruput-swap"),
);
export const swapFixturePointer = join(
  swapStateDirectory,
  "freighter-swap-current.json",
);
