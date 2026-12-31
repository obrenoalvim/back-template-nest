# TODO Improvements

Sensitive/behavior-changing items found during review passes, queued here instead of applied directly.

### Login does not gate on email verification
- **Category:** Feature
- **What:** `POST /api/auth/login` (`src/auth/auth.service.ts` `validateUser`) issues a token pair for any user with correct credentials, regardless of `emailVerified`. The verify-email flow exists (`verifyEmail`, `GET /api/auth/verify-email`) but nothing currently checks its result — a user can register and log in immediately without ever clicking the link.
- **Where:** `src/auth/auth.service.ts` (`validateUser`, `login`), `src/auth/strategies/local.strategy.ts`
- **Why:** Not necessarily a bug (some products intentionally allow unverified login with restricted access), but it means `emailVerified` is currently decorative. Worth a deliberate decision: either gate login on it (throw `ForbiddenException` for unverified users) or document that verification is informational-only.
- **Risk:** Changes login behavior for existing/template users; would need `test/auth.e2e-spec.ts` updated to verify before asserting login succeeds.
- **Effort:** Low

### Changing the password keeps the other sessions alive
- **Category:** Bug
- **Flagged by:** Dev Sr, QA
- **What:** revoke the account's other refresh tokens when the password is changed from inside the account. The Laravel template already does it and keeps only the session that made the request.
- **Where:** `src/account/account.service.ts`
- **Why:** someone who changes the password because of a suspicious login expects the other devices to be signed out. The reset by email already does it.
- **Risk:** the access token does not say which refresh token it came from. Revoking all of them signs out the current device too when its access token expires; keeping it needs a session id in the token.
- **Effort:** Low (revoke all) / Medium (keep the current one)

### Rate limit on the password reset request
- **Category:** Feature
- **Flagged by:** Dev Sr
- **What:** apply the same limit used by login and register to `POST /auth/forgot-password`.
- **Where:** `src/auth/auth.controller.ts`
- **Why:** each call sends an email, so anyone can flood a user's inbox up to the global limit of 100 requests per minute.
- **Risk:** low; a new 429 answer on that route.
- **Effort:** Low
