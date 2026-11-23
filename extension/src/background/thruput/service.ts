import { WalletProviderError } from "@thruputchain/client/provider";

import { SERVICE_TYPES } from "@shared/constants/services";

import { requestRecord, type ThruputSender } from "./policy";
import { handleThruputProviderMessage } from "./provider";
import { handleThruputUiMessage } from "./ui";

export { initThruputLifecycle } from "./lifecycle";

const MAX_ERROR_MESSAGE_LENGTH = 1024;

/**
 * The entry point for every Thruput message: actions from the wallet's own
 * pages, and provider requests from web pages through the content script.
 * Always returns `{ result }` or `{ error: { code, message } }`.
 */
export const handleThruputMessage = async (
  input: unknown,
  sender: ThruputSender,
) => {
  try {
    const message = requestRecord(input);
    const result =
      message.type === SERVICE_TYPES.THRUPUT_UI
        ? await handleThruputUiMessage(message, sender)
        : await handleThruputProviderMessage(message, sender);
    return { result };
  } catch (error) {
    return {
      error: {
        code: error instanceof WalletProviderError ? error.code : -32603,
        message:
          error instanceof Error
            ? error.message.slice(0, MAX_ERROR_MESSAGE_LENGTH)
            : "Wallet request failed",
      },
    };
  }
};
