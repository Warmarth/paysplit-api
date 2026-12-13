# 5. Security and privacy

## Authentication
- **argon2** password hashing (`app/security.py`).
- **Constant-time login:** a dummy hash is verified when the email doesn't exist, so response timing doesn't reveal which emails are registered. Errors are generic (no account enumeration).
- **6-digit codes** for email verification and password reset are stored as an HMAC-SHA256 keyed hash; they're single-use and expire in 15 minutes.
- **Session:** a JWT in an **HTTP-only, Secure, SameSite** cookie, so JavaScript can't read it.
- **Security alerts:** a notification and email on sign-in from a new network and on password change.

## Authorisation
- Every query is scoped to the signed-in user (`WHERE user_id = %s`); another user's IDs return **404**, not 403, so they don't leak.
- Admin routes need `require_role("ADMIN")`. **Admins can't self-register**; they're created by a script.
- **KYC enforced on the backend:** activating rules, running splits and moving money require `require_kyc_approved`. Unverified users can still save drafts.

## Input validation and SQL injection
- **Pydantic** models validate every body and query: lengths, regexes (10-digit NUBAN, 11-digit BVN/NIN), enums, money ranges.
- **Parameterised SQL everywhere:** values go as `%s` parameters, so the driver keeps data and SQL apart. Column names that come from code use fixed allow-lists (e.g. `LINK_COLUMNS` in the ledger).
- Validation errors **never echo input**, so a submitted password can't come back in an error.

## Rate limiting (slowapi)
- Auth endpoints: 3–10 per minute. KYC: 5 per minute and 5 per hour. Bank lookup and beneficiary creation: 20 per minute. Run Now: 10 per minute. Statements: 20 per minute. Data export: 5 per hour. Admin pay-ins: 10 per minute.

## PII handling
- The **full BVN/NIN and the selfie are never stored**; only a masked tail.
- Beneficiary account numbers are **masked in every response**.
- Logs are structured JSON with **no bodies or PII**.
- **Data export** endpoint for data portability.

## Transport and browser hardening
- The web app proxies `/api/*` to the API, so the cookie is first-party and **no API URL or secret reaches the browser**.
- Security headers: `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Cache-Control: no-store` on API responses, and a camera-only `Permissions-Policy`.
- Strict CORS to the frontend origin.

## Audit log
- Logins, KYC, rule changes, money movement, statement downloads, admin views and pay-ins, and script-based admin and email-verification actions are all recorded in `audit_log`.
