# Demo video script (about 4½ minutes)

Before recording, have the following open in two browser windows:
- **User window:** a test user who is verified, has a salary account, and has no rules yet.
- **Admin window:** signed in at `/admin`.

Also keep a fresh, unverified user ready for step 2. Before step 5, check that the Paystack test webhook URL is set.

| Time | Show | Say |
|---|---|---|
| 0:00–0:20 | Landing / login page | "PaySplit splits your salary automatically: savings wallets and transfers to people, run every time salary lands. It's FastAPI and Postgres behind a Next.js app, with real Paystack and Dojah sandboxes." |
| 0:20–1:00 | Register → email code → onboarding: country, phone, salary day | "Email verification uses single-use, hashed 6-digit codes. The expected salary day is only an estimate. The split runs when money actually arrives, not on a date." |
| 1:00–1:40 | KYC: choose BVN, camera selfie, verify → salary account shown with Copy | "Dojah checks the BVN and selfie match plus liveness. We never store the full number or the photo. On approval, Paystack creates a dedicated virtual account the employer pays into. Before approval you can set things up, but the backend blocks anything that moves money." |
| 1:40–2:30 | Create Savings (₦1m target) and Tithe wallets, Mum and Brother beneficiaries (account name resolves), then 4 rules: Tithe 10% P1, Mum ₦100k P2, Brother ₦50k P3, Savings ₦200k P4. Show the review step, then activate. | "One rule per destination, strict priority order, percentages of the original salary, and you review before activating. Active percentages can't add up to more than 100%." |
| 2:30–3:20 | Admin → user → **Test salary pay-in ₦600,000** → Paystack checkout with a test card → admin run page turns CONFIRMED and SUCCESSFUL | "Nothing is credited on the admin's click. Only Paystack's signed charge.success webhook credits the salary, and that triggers the split. Here's the breakdown: ₦60k and ₦200k to wallets, ₦100k and ₦50k paid out, ₦190k stays in the salary account." |
| 3:20–4:00 | User dashboard → split detail → transaction detail → download receipt PDF → statement PDF/CSV | "Every movement is a balanced double-entry ledger transaction, and balances are derived, never stored. The statement's opening balance plus money in minus money out equals the closing balance, checked against the ledger." |
| 4:00–4:30 | Pay in ₦150k → PARTIALLY_COMPLETED with skipped rules; notifications bell | "If the salary is short, rules that can't be fully funded are skipped, never part-paid, and the next ones still run. Webhook replays can't credit twice, a salary can only be split once, and transfers reconcile with Paystack before any retry, so a beneficiary is never paid twice. A failed transfer is refunded with a reversal entry." |
| 4:30–4:45 | Repo: README, `docs/TOOLS.md`, CI green | "Setup, architecture and tool choices are in the README and TOOLS.md, and there are 107 tests including the end-to-end money flow. Thanks!" |
