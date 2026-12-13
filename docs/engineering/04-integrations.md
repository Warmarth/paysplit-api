# 4. Integrations: Paystack, Dojah, Brevo

## Paystack (payments, test mode)
- **Used for:** dedicated virtual (salary) accounts, bank list, account-name lookup, transfer recipients, transfers, transfer webhooks, and hosted checkout for admin test pay-ins.
- **Where:** `app/providers/paystack.py`.
- **Error model:** `PaymentError(status)`. A 4xx response is **definitive** (it didn't happen), while a timeout or 5xx is an **unknown outcome**. The two are handled differently.

## Webhooks done right
- **HMAC-SHA512 signature** verified over the **raw body** with a constant-time compare; refused outright if no secret is configured.
- **Stored once** per event (`provider_events`), then processed inside the same transaction.
- **Missed-run recovery:** if processing fails, the transaction rolls back, Paystack retries, and the retry re-runs it idempotently.
- **Where:** `app/routers/webhooks.py`, `app/services/payins.py`, `app/services/transfers.py`.

## Reconcile before retry (transfers)
- The attempt is **recorded before** calling Paystack.
- If the outcome is unknown, the next attempt first asks Paystack (`GET /transfer/verify/{ref}`) what happened, and never blindly resends.
- It gives up after 5 attempts and refunds with a reversal.
- **Interview answer:** "Unknown is not failed. I check the provider's record before retrying, so a timeout can't cause a double payment."

## Pay-in reconciliation (no stranded payments)
- An admin can click **Check payment status with Paystack**, and the scheduler checks every 30 s. Both use `GET /transaction/verify/{ref}` and the **same handler** as the webhook, so crediting stays idempotent whichever arrives first.
- **Where:** `app/routers/admin.py` (`reconcile_payin`), `app/jobs.py`.

## Dojah (KYC sandbox)
- BVN/NIN lookup with selfie match, plus liveness, behind the `VerificationProvider` port.
- The two checks run **in parallel** (`ThreadPoolExecutor`), so the user waits for the slower one, not both.
- A provider-independent **KYC state machine** (NOT_STARTED → … → APPROVED / ACTION_REQUIRED / REJECTED) with clear reason codes the UI turns into advice.
- Thresholds are configurable: `KYC_SELFIE_THRESHOLD`, `KYC_MIN_LIVENESS`, `KYC_NAME_MATCH`.
- **Where:** `app/services/dojah.py`, `app/services/kyc.py`, `app/services/kyc_flow.py`.

## Graceful degradation
- A KYC approval **stands even if salary-account creation fails**; the user gets an idempotent "Set up salary account" retry.
- **Sandbox-only fallbacks** (enabled only with an `sk_test_` key, and tested to stay off in live mode):
  - a labelled "PaySplit Test Account" if Paystack can't open a virtual account;
  - a typed, unverified beneficiary name if lookups are rate-limited;
  - saving a beneficiary even if Paystack refuses the payout recipient.
- Successful name lookups are **cached for 15 minutes**, which saves rate-limited calls.

## Brevo / Resend (email)
- First configured key wins; the error log says *why* an email failed (bad key, blocked IP, unverified sender).
- Accepts Brevo's newer key format (base64 JSON wrapping an `xkeysib-` key).
- **Where:** `app/services/email.py`.
