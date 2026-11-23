import { sendMessageToBackground } from "@shared/api/helpers/extensionMessaging";
import { SERVICE_TYPES } from "@shared/constants/services";
import {
  ThruputUiAction,
  type ThruputUiInput,
  type ThruputUiResult,
} from "thruput/types";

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

type InputArgs<A extends ThruputUiAction> =
  ThruputUiInput<A> extends Record<string, never> ? [] : [ThruputUiInput<A>];

/** Sends one typed Thruput action to the background service. */
export const thruputRequest = async <A extends ThruputUiAction>(
  action: A,
  ...[input]: InputArgs<A>
): Promise<ThruputUiResult<A>> => {
  const response = await sendMessageToBackground<{
    result?: ThruputUiResult<A>;
    error?: { code: number; message: string };
  }>({
    ...(input ?? {}),
    type: SERVICE_TYPES.THRUPUT_UI,
    activePublicKey: null,
    action,
  });
  if (!response) throw new ThruputRequestError(-32603, "Wallet disconnected");
  if (response.error)
    throw new ThruputRequestError(response.error.code, response.error.message);
  return response.result as ThruputUiResult<A>;
};
