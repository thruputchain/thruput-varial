import { sendMessageToBackground } from "@shared/api/helpers/extensionMessaging";
import { SERVICE_TYPES } from "@shared/constants/services";
import { ThruputUiAction } from "thruput/types";

/** An error from the Thruput background service, with its provider code. */
export class ThruputRequestError extends Error {
  constructor(
    readonly code: number,
    message: string,
  ) {
    super(message);
    this.name = "ThruputRequestError";
  }
}

export const thruputRequest = async <T>(
  action: ThruputUiAction,
  input: Record<string, unknown> = {},
): Promise<T> => {
  const response = await sendMessageToBackground<{
    result?: T;
    error?: { code: number; message: string };
  }>({
    ...input,
    type: SERVICE_TYPES.THRUPUT_UI,
    activePublicKey: null,
    action,
  });
  if (!response) throw new ThruputRequestError(-32603, "Wallet disconnected");
  if (response.error)
    throw new ThruputRequestError(response.error.code, response.error.message);
  return response.result as T;
};
