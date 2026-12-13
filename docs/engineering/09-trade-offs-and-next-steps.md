# 9. Trade-offs and next steps

| Decision | Why | Cost / when to change |
|---|---|---|
| Raw SQL, no ORM | Full control over transactions, locks and constraints for money | More hand-written queries; add SQLAlchemy Core or repositories as the schema grows |
| Module-level app (no factory) | One configuration; simpler | A factory helps for multi-config tests and workers |
| In-process scheduler + advisory lock | No paid queue needed on free hosting | A real queue (e.g. Celery/RQ, SQS) for volume and visibility |
| Split on confirmed salary, not by date | PRD FR-08; money must exist first | "Automatic monthly" relies on the provider's webhooks and retries |
| Commit, then call the provider | Never send money without a durable record | Needs reconciliation for unknown outcomes (built) |
| Sandbox fallbacks | Demo works within Paystack test-mode limits | Must stay off in live mode (enforced by key prefix and tested) |
| Admin pay-in via Paystack checkout | Test mode can't fund a virtual account via API | Not how real employers pay; live mode uses bank transfers to the virtual account |
| Cookie JWT + same-origin proxy | No tokens in JS; no CORS complexity | Tied to the Vercel proxy setup |

## What to build next
- **Account deletion** (NDPR) and data-retention rules.
- **MFA** for users and admins.
- **Encryption at rest** for beneficiary account numbers.
- **Transfer fees** policy (who pays), shown in previews and statements.
- **Analytics** screen from the Figma file; setup wizard and rule pop-ups as designed.
- **More KYC regions** through new `VerificationProvider` adapters.
- **Queue-based workers** and metrics/alerting dashboards.
