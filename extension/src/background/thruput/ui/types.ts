import type { ThruputAccount } from "thruput/accounts";
import type { ThruputToken } from "thruput/networks";

import type { connectThruput } from "../network";
import type { ThruputSender } from "../policy";
import type { Snapshot } from "../session";

export type ThruputClient = Awaited<ReturnType<typeof connectThruput>>;

/** A popup action. The background checks every field at run time. */
export interface UiRequest {
  message: Record<string, unknown>;
  sender: ThruputSender;
}

/** A popup action after the wallet session was read. */
export interface SessionRequest extends UiRequest {
  value: Snapshot;
}

/** A popup action for one unlocked account on the current network. */
export interface AccountRequest extends SessionRequest {
  account: ThruputAccount;
  client: ThruputClient;
  tokens: ThruputToken[];
}
