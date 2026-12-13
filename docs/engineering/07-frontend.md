# 7. Frontend

**Stack:** Next.js 15 (App Router), TypeScript, Tailwind CSS v4, SWR, lucide-react. **Where:** `web/`.

## Same-origin API proxy
- `next.config.ts` rewrites `/api/*` to the FastAPI service, so the session cookie is first-party (works with SameSite) and the browser never sees the API's address or any secret.

## Typed API client
- `web/lib/api.ts` turns FastAPI errors (string, list or `{code, message}`) into one `ApiError` with a human message and a machine `code` the UI can react to (e.g. `RULE_EXISTS` sends the user to edit the existing rule; `PROVIDER_UNAVAILABLE` shows a typed-name field).

## Data fetching
- SWR caching with revalidate-on-focus, plus **polling only while something is pending** (a split, a transfer, a pay-in).

## Design system from Figma
- Tokens in `web/app/globals.css` (`@theme`): blue `#33a7f5`, ink, line, status green/red, Inter font.
- Shared components in `web/components/ui.tsx`: Button, Field, Card, Panel, TableBlock, Segmented, Badge, Pager, Modal, Progress and more.
- The top-nav shell (`AppShell.tsx`) is shared by the user app and the admin console, with role guards.

## Money in the UI
- Input is parsed to kobo with a strict regex (`toKobo`); display uses integer maths (`naira`). Floats are never used.

## UX for a money app
- Run Now **previews** before confirming; rules have a **review** step; moves have an **amount → confirm** step with a single idempotency key.
- Every screen has **loading, empty and error states**, and there's a clear "waking up the server" message for the free host.

## Accessibility (WCAG 2.1 AA intent)
- Labelled inputs with `aria-describedby` hints and errors, `role="alert"` and `role="status"`, a skip link, visible focus rings, `aria-current` on navigation, table captions, a screen-reader table behind the chart, and reduced-motion support.
- Responsive: tables become lists on mobile, with a slide-in menu.

## Camera KYC
- `getUserMedia` selfie capture with an accessible file-upload fallback, size and type checks, and a square crop.
