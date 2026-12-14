import React, { useEffect, useRef, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { useLocation, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  Button,
  Icon,
  Input,
  Loader,
  Notification,
} from "@stellar/design-system";
import { formatUnits, parseUnits } from "@thruputchain/client";

import type { AppDispatch } from "popup/App";
import { View } from "popup/basics/layout/View";
import { FormRows } from "popup/basics/Forms";
import { SubviewHeader } from "popup/components/SubviewHeader";
import { SelectionTile } from "popup/components/SelectionTile";
import { SlideupModal } from "popup/components/SlideupModal";
import { IdenticonImg } from "popup/components/identicons/IdenticonImg";
import { PercentageButtons } from "popup/components/amount/PercentageButtons";
import { getAvailableBalanceFontSizePx } from "popup/components/amount/fontScale";
import { ROUTES } from "popup/constants/routes";
import {
  loadThruputBalances,
  loadThruputWallet,
  thruputBalancesSelector,
} from "popup/ducks/thruput";
import {
  cleanAmount,
  formatAmountPreserveCursor,
  NO_FIAT_VALUE,
} from "popup/helpers/formatters";
import { navigateTo, openTab } from "popup/helpers/navigate";
import { ThruputRequestError, thruputRequest } from "popup/helpers/thruput";
import { useRunAfterUpdate } from "popup/helpers/useRunAfterUpdate";
import type { ThruputAccount } from "thruput/accounts";
import { HOG_TOKEN } from "thruput/networks";
import {
  ThruputUiAction,
  type ThruputBalance,
  type ThruputPreparedTransfer,
  type ThruputState,
} from "thruput/types";

import {
  chainNetworkLabel,
  displayAddress,
  errorText,
  explorerLink,
  formatBalance,
  parseUserAddress,
  shortAddress,
  tokenAmount,
  tokenBadge,
  tokenLabel,
  activateOnKey,
} from "./helpers";
import {
  reviewedTransfer,
  ThruputReviewSend,
  ThruputSendFailed,
  ThruputSending,
} from "./SendReview";

import "popup/views/Send/styles.scss";
import "popup/components/send/styles.scss";
import "popup/components/send/SendDestinationAsset/styles.scss";
import "popup/components/send/AddressTile/styles.scss";
import "popup/components/InternalTransaction/TokenList/styles.scss";
import "popup/components/amount/AmountCard/styles.scss";

enum Step {
  ASSET = "asset",
  DESTINATION = "destination",
  AMOUNT = "amount",
  SUBMIT = "submit",
}
type Animation = "from-bottom" | "from-right" | "from-left";

/** The provider code for a broadcast whose outcome is not known. */
const UNKNOWN_OUTCOME_CODE = 4900;
// After the node accepts a transfer, Send waits this long for its receipt.
const OBSERVE_INTERVAL_MS = 1500;
const OBSERVE_LIMIT_MS = 60_000;
// Chrome stops an idle service worker after 30 seconds, and the prepared
// transfer is kept only in its memory. A message resets that timer.
const KEEP_PREPARED_MS = 20_000;
const wait = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

const TokenBadge = ({ token }: { token: ThruputBalance }) => (
  <span
    className={`ThruputTokenRow__badge${
      token.address === HOG_TOKEN.address
        ? " ThruputTokenRow__badge--native"
        : ""
    }`}
    aria-hidden="true"
  >
    {tokenBadge(token)}
  </span>
);

/** Varial's sizes for the amount: the more digits, the smaller. */
const amountFontSize = (amount: string) => {
  const digits = amount.replace(/[^0-9]/g, "").length;
  if (digits <= 6) return "lg";
  if (digits <= 10) return "med";
  if (digits <= 13) return "small";
  return "xsmall";
};

/** A positive amount in base units, or null. */
const rawAmount = (amount: string, decimals: number) => {
  try {
    const value = parseUnits(cleanAmount(amount), decimals);
    return value > 0n ? value : null;
  } catch {
    return null;
  }
};

/**
 * Thruput Send, in the steps of Varial's Send: choose a token, choose the
 * recipient, enter the amount, then confirm in the "Review send" sheet. The
 * background prepares the transfer, and signs only that transfer, once.
 */
export const ThruputSend = ({
  wallet,
  account,
}: {
  wallet: ThruputState;
  account: ThruputAccount;
}) => {
  const { t } = useTranslation();
  const dispatch = useDispatch<AppDispatch>();
  const navigate = useNavigate();
  const runAfterUpdate = useRunAfterUpdate();
  const { balances, error: balancesError } = useSelector(
    thruputBalancesSelector,
  );

  const location = useLocation();
  // Token details open Send with their token, as Varial's asset details do,
  // and Send returns to them when the user closes it.
  const [{ startToken, returnTo }] = useState(() => {
    const params = new URLSearchParams(location.search);
    return {
      startToken: params.get("asset") ?? "",
      returnTo: params.get("return_to") ?? "",
    };
  });
  const firstStep = startToken ? Step.DESTINATION : Step.ASSET;
  const [activeStep, setActiveStep] = useState(firstStep);
  const [visitedSteps, setVisitedSteps] = useState<Set<Step>>(
    () => new Set([firstStep]),
  );
  const [enterAnimation, setEnterAnimation] =
    useState<Animation>("from-bottom");
  // Set once the amount step is open: the other steps then return to it.
  const [hasAmountStep, setHasAmountStep] = useState(false);

  const [tokenAddress, setTokenAddress] = useState(
    startToken || HOG_TOKEN.address,
  );
  const [destinationInput, setDestinationInput] = useState("");
  const [recipient, setRecipient] = useState("");
  const [amount, setAmount] = useState("");
  const [prepared, setPrepared] = useState<ThruputPreparedTransfer>();
  const [isReviewing, setIsReviewing] = useState(false);
  const [isPreparing, setIsPreparing] = useState(false);
  const [prepareError, setPrepareError] = useState("");
  // What the review showed, kept for the Sending screen.
  const [sent, setSent] = useState({ label: "", recipient: "" });
  // Each change to the transfer starts a new review. The answer to an older
  // one is dropped, so the review never shows a transfer the user changed.
  const reviewAttempt = useRef(0);
  const isOpen = useRef(true);
  useEffect(
    () => () => {
      isOpen.current = false;
    },
    [],
  );
  const [result, setResult] = useState<{
    status: "sending" | "sent" | "failed";
    hash?: string;
    error?: string;
  }>();
  const inputRef = useRef<HTMLInputElement>(null);
  const mirrorRef = useRef<HTMLSpanElement>(null);
  const [inputWidth, setInputWidth] = useState(0);

  useEffect(() => {
    if (!balances) dispatch(loadThruputBalances(account.address));
  }, [dispatch, balances, account.address]);

  // A token that the wallet does not track: the user chooses one.
  useEffect(() => {
    if (
      balances &&
      !balances.some((item) => item.address === tokenAddress) &&
      activeStep === Step.DESTINATION &&
      !hasAmountStep
    ) {
      setTokenAddress(HOG_TOKEN.address);
      goToStep(Step.ASSET, "from-left");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [balances]);

  useEffect(() => {
    if (mirrorRef.current) setInputWidth(mirrorRef.current.offsetWidth + 2);
  }, [amount, activeStep]);

  // While the user reads the review, keep the background awake, so that the
  // transfer it prepared is still there when the user confirms.
  useEffect(() => {
    if (!isReviewing) return undefined;
    const timer = setInterval(() => {
      thruputRequest(ThruputUiAction.MODE).catch(() => {});
    }, KEEP_PREPARED_MS);
    return () => clearInterval(timer);
  }, [isReviewing]);

  const goToStep = (next: Step, animation: Animation) => {
    setEnterAnimation(animation);
    setVisitedSteps((steps) => new Set(steps).add(next));
    setActiveStep(next);
  };
  const close = () =>
    returnTo === "token_detail" && startToken
      ? navigateTo(
          ROUTES.account,
          navigate,
          `?token_detail=${encodeURIComponent(startToken)}`,
        )
      : navigateTo(ROUTES.account, navigate);
  const openAmount = (animation: Animation) => {
    setHasAmountStep(true);
    goToStep(Step.AMOUNT, animation);
  };

  const token: ThruputBalance =
    balances?.find((item) => item.address === tokenAddress) ?? HOG_TOKEN;
  const balance = token.error ? undefined : token.balance;
  const amountRaw = rawAmount(amount, token.decimals);
  const isAmountTooHigh =
    amountRaw !== null && balance !== undefined && amountRaw > BigInt(balance);

  const ownAccounts = wallet.accounts.filter(
    (item) => item.address !== account.address,
  );
  const partyFor = (address: string) => {
    const own = wallet.accounts.find((item) => item.address === address);
    return {
      // Own accounts keep the identicon that they have everywhere else.
      recipientIcon: (
        <IdenticonImg
          publicKey={
            own?.stellarPublicKey ?? (address ? displayAddress(address) : "")
          }
        />
      ),
      recipientLabel: own ? own.name : address ? shortAddress(address) : "",
    };
  };
  const { recipientIcon, recipientLabel } = partyFor(recipient);
  const isOwnRecipient = wallet.accounts.some(
    (item) => item.address === recipient,
  );
  /** The recipient that the background decoded from the prepared transfer. */
  const reviewedRecipient = (transfer: ThruputPreparedTransfer) =>
    transfer.review.calls[0]?.transfer?.recipient ?? "";
  const typedRecipient = parseUserAddress(destinationInput);

  const clearReview = () => {
    reviewAttempt.current += 1;
    setPrepared(undefined);
    setPrepareError("");
    setIsReviewing(false);
    setIsPreparing(false);
  };

  const chooseRecipient = (address: string) => {
    setRecipient(address);
    clearReview();
    openAmount(hasAmountStep ? "from-bottom" : "from-right");
  };

  const changeAmount = (next: string) => {
    setAmount(next);
    clearReview();
  };

  const chooseToken = (address: string) => {
    if (address !== tokenAddress) changeAmount("");
    setTokenAddress(address);
    if (hasAmountStep) openAmount("from-bottom");
    else goToStep(Step.DESTINATION, "from-right");
  };

  const selectPercentage = (percentage: number) => {
    if (balance === undefined) return;
    const value = formatUnits(
      (BigInt(balance) * BigInt(percentage)) / 100n,
      token.decimals,
    );
    changeAmount(
      formatAmountPreserveCursor(value, "", token.decimals, value.length)
        .amount,
    );
  };

  const review = async () => {
    if (!recipient || amountRaw === null) return;
    reviewAttempt.current += 1;
    const attempt = reviewAttempt.current;
    const isCurrent = () => reviewAttempt.current === attempt;
    setIsPreparing(true);
    setPrepareError("");
    try {
      const next = await thruputRequest(ThruputUiAction.PREPARE_TRANSFER, {
        account: account.address,
        token: token.address,
        recipient,
        amount: cleanAmount(amount),
      });
      if (!isCurrent()) return;
      setPrepared(next);
      setIsReviewing(true);
    } catch (cause) {
      if (isCurrent()) setPrepareError(errorText(t, cause));
    } finally {
      if (isCurrent()) setIsPreparing(false);
    }
  };

  /**
   * Waits for the receipt of a transfer that the node accepted. Returns
   * whether it succeeded, or undefined when no receipt came in time.
   */
  const observeOutcome = async (hash: string, networkHash: string) => {
    const deadline = Date.now() + OBSERVE_LIMIT_MS;
    while (isOpen.current && Date.now() < deadline) {
      try {
        const observed = await thruputRequest(ThruputUiAction.OBSERVE, {
          hash,
          networkHash,
        });
        if (typeof observed?.success === "boolean") return observed.success;
      } catch {
        // The receipt may not be ready. Activity keeps the transfer anyway.
      }
      await wait(OBSERVE_INTERVAL_MS);
    }
    return undefined;
  };
  const openActivity = async () => {
    await dispatch(loadThruputWallet());
    navigateTo(ROUTES.thruputActivity, navigate);
  };

  const confirm = async () => {
    if (!prepared) return;
    setIsReviewing(false);
    setSent({
      label: reviewedTransfer(t, prepared),
      recipient: reviewedRecipient(prepared),
    });
    setResult({ status: "sending" });
    goToStep(Step.SUBMIT, "from-bottom");
    try {
      // The background signs only the transfer that it prepared and showed.
      const { hash } = await thruputRequest(ThruputUiAction.SEND, {
        account: account.address,
        id: prepared.id,
      });
      // The node accepted the transfer. It is sent only when its receipt
      // says so: an accepted transfer can still fail.
      const succeeded = await observeOutcome(hash, prepared.networkHash);
      if (!isOpen.current) return;
      if (succeeded === undefined) {
        await openActivity();
        return;
      }
      setResult(
        succeeded
          ? { status: "sent", hash }
          : {
              status: "failed",
              hash,
              error: t("The transfer failed on the network."),
            },
      );
    } catch (cause) {
      if (
        cause instanceof ThruputRequestError &&
        cause.code === UNKNOWN_OUTCOME_CODE
      ) {
        // The transfer may be on the network. Activity observes it; nothing
        // here sends it again.
        await openActivity();
        return;
      }
      setResult({ status: "failed", error: errorText(t, cause) });
    } finally {
      setPrepared(undefined);
    }
  };

  const finish = async () => {
    await dispatch(loadThruputWallet());
    dispatch(loadThruputBalances(account.address));
    // Done goes Home, as in Varial.
    navigateTo(ROUTES.account, navigate);
  };

  const renderAsset = () => (
    <>
      <SubviewHeader
        title={<span>{t("Send")}</span>}
        hasBackButton
        customBackAction={() =>
          hasAmountStep ? openAmount("from-bottom") : close()
        }
      />
      <View.Content hasNoTopPadding>
        {!balances && !balancesError ? (
          <div className="SendDestinationAsset__loader">
            <Loader size="2rem" />
          </div>
        ) : !balances ? (
          <div className="SendDestinationAsset__fetch-fail">
            <Notification variant="error" title={t("Failed to fetch assets.")}>
              {errorText(t, balancesError)}
            </Notification>
          </div>
        ) : (
          <div className="SendDestinationAsset">
            <div className="TokenList__Assets" data-testid="token-list">
              <div className="TokenList__Assets__Header">
                <Icon.Coins03 />
                {t("Tokens")}
              </div>
              {balances.map((item) => (
                <div
                  key={item.address}
                  className="TokenList__AssetRow"
                  data-testid="thruput-send-token"
                  role="button"
                  tabIndex={0}
                  onClick={() => chooseToken(item.address)}
                  onKeyDown={activateOnKey(() => chooseToken(item.address))}
                >
                  <div className="TokenList__AssetRow__Body">
                    <TokenBadge token={item} />
                    <div className="TokenList__AssetRow__Title">
                      <div className="TokenList__AssetRow__Title__Heading">
                        {tokenLabel(t, item)}
                      </div>
                      <div className="TokenList__AssetRow__Title__Total">
                        {item.error
                          ? t("Unavailable")
                          : tokenAmount(t, item, item.balance ?? "0", true)}
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </View.Content>
    </>
  );

  const renderDestination = () => (
    <>
      <SubviewHeader
        title={t("Send to")}
        customBackAction={() =>
          hasAmountStep
            ? openAmount("from-bottom")
            : startToken
              ? close()
              : goToStep(Step.ASSET, "from-left")
        }
      />
      <View.Content hasTopInput>
        <FormRows>
          <Input
            fieldSize="md"
            autoComplete="off"
            spellCheck={false}
            id="thruput-destination-input"
            name="destination"
            placeholder={t("Enter address")}
            value={destinationInput}
            onChange={(event) => setDestinationInput(event.target.value)}
            leftElement={<Icon.UserCircle />}
            data-testid="thruput-send-to-input"
          />
        </FormRows>
        <div className="SendTo__address-wrapper">
          {destinationInput.trim() !== "" ? (
            typedRecipient ? (
              <div>
                <div className="SendTo__subheading">
                  <Icon.SearchLg />
                  {t("Suggestions")}
                </div>
                <button
                  type="button"
                  className="SendTo__subheading-identicon"
                  data-testid="thruput-send-to-suggestion"
                  onClick={() => chooseRecipient(typedRecipient)}
                >
                  <div className="SendTo__subheading-identicon__identicon">
                    <IdenticonImg publicKey={displayAddress(typedRecipient)} />
                  </div>
                  <span>{shortAddress(typedRecipient)}</span>
                </button>
              </div>
            ) : (
              <div className="SendTo__info-block">
                <Notification
                  variant="warning"
                  icon={<Icon.InfoOctagon />}
                  title={t("Enter a valid Thruput address.")}
                />
              </div>
            )
          ) : null}
          {ownAccounts.length > 0 ? (
            <>
              <div className="SendTo__subheading">
                <Icon.UserCircle />
                {t("My Accounts")}
              </div>
              <div className="SendTo__simplebar">
                <ul className="SendTo__recent-accts-ul">
                  {ownAccounts.map((item) => (
                    <li key={item.address}>
                      <button
                        type="button"
                        className="SendTo__subheading-identicon"
                        data-testid="thruput-send-to-account"
                        onClick={() => chooseRecipient(item.address)}
                      >
                        <div className="SendTo__subheading-identicon__identicon">
                          <IdenticonImg publicKey={item.stellarPublicKey} />
                        </div>
                        <span>
                          {`${item.name} (${shortAddress(item.address)})`}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            </>
          ) : null}
        </div>
      </View.Content>
      <View.Footer>
        {typedRecipient ? (
          <Button
            size="lg"
            isFullWidth
            isRounded
            variant="secondary"
            data-testid="thruput-send-to-continue"
            onClick={() => chooseRecipient(typedRecipient)}
          >
            {t("Continue")}
          </Button>
        ) : null}
      </View.Footer>
    </>
  );

  const availableText = `${formatBalance(balance, token.decimals)} ${tokenLabel(
    t,
    token,
  )} ${t("available")}`;
  const fontClass = `AmountCard__input-amount AmountCard__${amountFontSize(amount)}`;

  const renderAmount = () => (
    <>
      <SubviewHeader
        title={<span>{t("Send")}</span>}
        hasBackButton
        customBackAction={close}
        customBackIcon={<Icon.X />}
      />
      <View.Content
        contentFooter={
          <div className="SendAmount__btn-continue">
            <div className="SendAmount__settings-row">
              <div className="SendAmount__settings-fee-display">
                <span className="SendAmount__settings-fee-display__label">
                  {t("Fee")}:
                </span>
                <span data-testid="thruput-send-fee">{t("None")}</span>
              </div>
            </div>
            {prepareError ? (
              <Notification
                variant="error"
                icon={<Icon.AlertCircle />}
                title={prepareError}
              />
            ) : null}
            <Button
              size="lg"
              disabled={!recipient || amountRaw === null || isAmountTooHigh}
              isLoading={isPreparing}
              data-testid="thruput-send-review-button"
              isFullWidth
              isRounded
              variant="secondary"
              onClick={(event) => {
                event.preventDefault();
                review();
              }}
            >
              {amountRaw === null ? t("Enter an amount") : t("Review Send")}
            </Button>
          </div>
        }
      >
        <div className="SendAmount">
          <div className="SendAmount__content">
            <form onSubmit={(event) => event.preventDefault()}>
              <div className="SendAmount__simplebar__content">
                <SelectionTile
                  icon={recipientIcon}
                  hasIconFrame={false}
                  primaryText={recipientLabel}
                  secondaryText={
                    isOwnRecipient ? shortAddress(recipient) : undefined
                  }
                  title={recipient ? displayAddress(recipient) : undefined}
                  onClick={() => goToStep(Step.DESTINATION, "from-left")}
                  testId="thruput-send-recipient"
                />
                <div className="AmountCard">
                  <div className="AmountCard__sending-label">
                    <span>{t("Sending")}</span>
                    <span
                      className="AmountCard__available-balance"
                      data-testid="thruput-send-available"
                      style={{
                        fontSize: `${getAvailableBalanceFontSizePx(availableText)}px`,
                      }}
                    >
                      {availableText}
                    </span>
                  </div>
                  <div className="AmountCard__amount-row">
                    <div
                      className="AmountCard__amount-input-container"
                      onClick={() => inputRef.current?.focus()}
                      style={{ cursor: "text" }}
                    >
                      <span
                        ref={mirrorRef}
                        className={`${fontClass} AmountCard__hidden-mirror`}
                      >
                        {amount || "0"}
                      </span>
                      <input
                        ref={inputRef}
                        className={fontClass}
                        style={{ width: `${inputWidth || 25}px` }}
                        data-testid="thruput-send-amount"
                        aria-label={t("Amount")}
                        name="amount"
                        type="text"
                        inputMode="decimal"
                        placeholder="0"
                        value={amount}
                        autoComplete="off"
                        onChange={(event) => {
                          const input = event.target;
                          const next = formatAmountPreserveCursor(
                            input.value,
                            amount,
                            token.decimals,
                            input.selectionStart || 1,
                          );
                          changeAmount(next.amount);
                          runAfterUpdate(() => {
                            input.selectionStart = next.newCursor;
                            input.selectionEnd = next.newCursor;
                          });
                        }}
                      />
                    </div>
                    <button
                      type="button"
                      className="AmountCard__asset-selector-inline"
                      data-testid="thruput-send-change-token"
                      aria-label={t("Change asset")}
                      onClick={() => goToStep(Step.ASSET, "from-bottom")}
                    >
                      <TokenBadge token={token} />
                      <span className="AmountCard__asset-code">
                        {tokenLabel(t, token)}
                      </span>
                      <Icon.ChevronDown />
                    </button>
                  </div>
                  {/* As on Varial's test networks: these tokens have no price. */}
                  <div className="AmountCard__balance-row">
                    <div className="AmountCard__amount-price">
                      {NO_FIAT_VALUE}
                    </div>
                  </div>
                  {isAmountTooHigh ? (
                    <div className="AmountCard__invalid-state">
                      <Icon.AlertCircle />
                      <span>
                        {t(
                          "Insufficient balance. Maximum spendable: {{amount}} {{symbol}}",
                          {
                            amount: formatBalance(balance, token.decimals),
                            symbol: tokenLabel(t, token),
                          },
                        )}
                      </span>
                    </div>
                  ) : null}
                </div>
                <PercentageButtons onSelect={selectPercentage} />
              </div>
            </form>
          </div>
        </div>
      </View.Content>
      <SlideupModal
        isModalOpen={isReviewing}
        setIsModalOpen={() => setIsReviewing(false)}
        ariaLabel={t("Review send")}
      >
        {isReviewing && prepared ? (
          <ThruputReviewSend
            prepared={prepared}
            networkName={
              prepared.networkHash === wallet.networkHash
                ? chainNetworkLabel(t, wallet)
                : t("Thruput")
            }
            tokenIcon={<TokenBadge token={token} />}
            {...partyFor(reviewedRecipient(prepared))}
            onCancel={() => setIsReviewing(false)}
            onConfirm={confirm}
          />
        ) : (
          <></>
        )}
      </SlideupModal>
    </>
  );

  const renderSubmit = () => {
    if (!result) return null;
    if (result.status === "failed")
      return <ThruputSendFailed error={result.error ?? ""} onDone={finish} />;
    const explorer = result.hash
      ? explorerLink(wallet.network, "tx", result.hash)
      : null;
    return (
      <ThruputSending
        amountLabel={sent.label}
        tokenIcon={<TokenBadge token={token} />}
        {...partyFor(sent.recipient)}
        isSent={result.status === "sent"}
        explorer={explorer}
        onViewTransaction={() => explorer && openTab(explorer)}
        onDone={finish}
      />
    );
  };

  const renderStep = (step: Step) => {
    switch (step) {
      case Step.ASSET:
        return renderAsset();
      case Step.DESTINATION:
        return renderDestination();
      case Step.AMOUNT:
        return renderAmount();
      case Step.SUBMIT:
      default:
        return renderSubmit();
    }
  };

  return (
    <div className="Send">
      {Object.values(Step).map((step) => {
        if (!visitedSteps.has(step)) return null;
        const isActive = activeStep === step;
        return (
          <div
            key={step}
            className={`Send__step ${
              isActive ? `Send__step--${enterAnimation}` : "Send__step--hidden"
            }`}
            aria-hidden={!isActive}
          >
            {renderStep(step)}
          </div>
        );
      })}
    </div>
  );
};
