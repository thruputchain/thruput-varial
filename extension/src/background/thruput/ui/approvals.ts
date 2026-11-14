import { toBase58, toHex0x } from "@thruputchain/client";
import {
  parseWalletIdentifier,
  WalletProviderError,
} from "@thruputchain/client/provider";

import { inspectThruputTransaction } from "thruput/transactions";

import { approvalFor, decide, reviewApproval } from "../approvals";
import { simulateThruput } from "../network";
import { requestText } from "../policy";
import { assertCurrent } from "../session";
import type { AccountRequest, SessionRequest } from "./types";

export const getApproval = ({ message, sender }: SessionRequest) =>
  reviewApproval(requestText(message.id), sender);

export const decideApproval = ({ message, sender }: SessionRequest) => {
  if (typeof message.accepted !== "boolean" || !Array.isArray(message.accounts))
    throw new WalletProviderError(-32602, "Invalid approval decision");
  return decide(
    requestText(message.id),
    message.accepted,
    message.accounts.map(parseWalletIdentifier),
    sender,
  );
};

/** JSON for the popup: bigints as decimal text, bytes as hex. */
const toJson = (value: unknown) =>
  JSON.parse(
    JSON.stringify(value, (_, entry: unknown) =>
      typeof entry === "bigint"
        ? entry.toString()
        : entry instanceof Uint8Array
          ? toHex0x(entry)
          : entry,
    ),
  );

export const simulate = async ({
  message,
  sender,
  account,
  value,
}: AccountRequest) => {
  const item = approvalFor(requestText(message.id), sender);
  if (item.request.method !== "signTransaction")
    throw new WalletProviderError(-32602, "No transaction to simulate");
  const { transaction } = inspectThruputTransaction(
    item.request.params.transaction,
    account,
  );
  if (transaction.contracts_to_deploy.length)
    throw new WalletProviderError(
      4200,
      "Attached contract code is not supported by invocation simulation",
    );
  const result = await simulateThruput(value.data, transaction);
  await assertCurrent(item.epoch);
  return toJson({
    ...result,
    events: result.events.map((event) => ({
      ...event,
      address: toBase58(event.address),
    })),
  });
};
