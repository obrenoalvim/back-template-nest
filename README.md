English | [Português](README.pt.md)

# back-template-nest

<img src=".github/social-preview.png" alt="back-template-nest: NestJS starter, ready to build on." width="860">

[![CI](https://github.com/obrenoalvim/back-template-nest/actions/workflows/ci.yml/badge.svg)](https://github.com/obrenoalvim/back-template-nest/actions/workflows/ci.yml) [![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

Production-ready base template for new backend projects: NestJS, TypeScript (strict), Postgres + Prisma, Passport (local + JWT) auth with email verification/password reset/rate limiting, nodemailer with a console fallback, structured logging via nestjs-pino, a full example CRUD resource (`notes`), and Docker + CI wired end to end.

## Stack

- NestJS with TypeScript in strict mode
- Postgres + Prisma (`schema.prisma`, versioned migrations)
- Passport for auth: `passport-local` for login, `passport-jwt` for route protection, plus `@nestjs/throttler` for rate limiting
- nodemailer, with a console fallback in dev when SMTP env vars aren't set
- nestjs-pino for structured logging: pretty output in dev, JSON in prod, level set via `LOG_LEVEL`
- class-validator/class-transformer for DTO validation on every client-input endpoint
- Jest (unit, mocked dependencies) + Jest/Supertest (e2e, real Postgres, no mocks)
- ESLint + Prettier + Husky/lint-staged, with commitlint enforcing Conventional Commits on every commit message
- Docker (multi-stage, non-root, healthcheck) + docker-compose
- GitHub Actions (build+lint+test, Docker build, e2e against a real Postgres service) + Dependabot

## Getting started (Docker, recommended)

```bash
cp .env.example .env
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
# paste the output into .env as JWT_SECRET

docker compose up -d db      # start Postgres only
npm run db:migrate           # apply schema (first time / after schema changes)
npm run docker:up            # build and start the app too
```

App: http://localhost:3000/api. Postgres is exposed on host port `5456` by default. Change `POSTGRES_PORT` in `.env` if that collides locally.

## Getting started (without Docker)

Requires a reachable Postgres instance.

```bash
cp .env.example .env    # point DATABASE_URL at your own Postgres
npm install
npm run db:migrate
npm run dev
```

## Environment variables

See `.env.example` for the full, commented list. `src/config/env.validation.ts` validates the required ones at startup via Joi. A missing or invalid var fails fast with a readable message.

## Auth

- `POST /api/auth/register`, `POST /api/auth/login` (rate limited to 5 requests/60s per IP, fixed and not configurable via env; see Design notes)
- `GET /api/auth/verify-email?token=...`, `POST /api/auth/forgot-password`, `POST /api/auth/reset-password`
- `POST /api/auth/refresh` (6 requests/60s per IP), `POST /api/auth/logout` (see [Sessions](#sessions) below)
- `PATCH /api/account/password`, `DELETE /api/account` (both require a Bearer JWT)
- All protected routes use `JwtAuthGuard` + `@CurrentUser()` (see `src/auth`)

## Sessions

`login`/`refresh` return `{ accessToken, refreshToken }`. The access token is a short-lived JWT (`JWT_EXPIRES_IN`, default 15m): send it as `Authorization: Bearer <accessToken>`. The refresh token is a long-lived opaque secret (`JWT_REFRESH_EXPIRES_DAYS`, default 30 days), stored **hashed** in the `RefreshToken` table. Unlike the short-lived verification/reset tokens, this one is worth hashing because it's a 30-day bearer credential.

`POST /api/auth/refresh` **rotates**: the old refresh token is deleted the moment a new pair is issued, so a stolen-and-replayed one stops working right after the legitimate client's next refresh. `POST /api/auth/logout` revokes a refresh token outright. Neither endpoint requires the access token. The refresh token in the body *is* the credential, the same trust model as the `verify-email`/`reset-password` links.

## Roles

Every user has a `role` (`'user'` | `'admin'`, default `'user'`) on the Prisma `User` model, carried as a signed claim in the JWT. Never trust a `role` value from a request body. `GET /api/admin/users` (admin-only, list of all users) is the reference for protecting a route: `@UseGuards(JwtAuthGuard, RolesGuard)` + `@Roles('admin')` (`src/auth/guards/roles.guard.ts`, `src/auth/decorators/roles.decorator.ts`). There's no self-serve way to become admin. Flip the column directly (`UPDATE "User" SET role = 'admin' WHERE email = '...'`) for local testing.

## Email

Verification and password-reset emails go through `src/email/email.service.ts`. Without `SMTP_HOST` set, emails are logged to the console instead of sent, so there's no setup required to try the flow locally.

## Example CRUD resource

`src/notes` (Prisma model owned by the authenticated user, DTO-validated, full CRUD) is the reference implementation to copy for your first real feature. Delete it once you don't need the reference (drop the `Note` model from `prisma/schema.prisma` and generate a migration).

## API documentation

OpenAPI docs are generated from `@nestjs/swagger` decorators on controllers and DTOs. With the app running, open `http://localhost:3000/api/docs` for the interactive Swagger UI. Use the "Authorize" button with a JWT from `/api/auth/login` to try protected routes (`notes`, `account`).

## Testing

- **Unit** (`npm test`): most services are instantiated manually with jest-mocked dependencies, no real database. The one exception is `src/prisma/prisma.service.spec.ts`, a real integration check (its own describe title says so) that needs a reachable Postgres; CI's `build` job runs a Postgres service specifically for it.
- **E2E** (`npm run test:e2e`): full `AppModule` + Supertest against a real Postgres, no mocks. Requires `docker compose up -d db && npm run db:migrate` first.

## N+1 query guard

`GET /api/admin/notes` (admin-only, lists every note with its owner's email) is a regression test target, not just an endpoint: `test/admin.e2e-spec.ts` seeds several notes for one owner, subscribes to `PrismaService`'s query log (`src/prisma/prisma.service.ts` enables `log: [{ emit: 'event', level: 'query' }]` for this), and asserts the exact number of SQL statements the request runs. The handler (`src/admin/admin.controller.ts`) uses Prisma's `include: { user: ... }` so the owner lookup is batched into one query total instead of one query per note. If someone later swaps that for a loop that fetches the owner per note, the query count grows with the seeded row count and the test goes red — before it ships, not after it's slow in production. It runs as part of the existing e2e suite, which CI already runs on every push and PR.

## Docker

- `Dockerfile`: multi-stage (`deps` → `builder` → `runner`), runs as a non-root user, healthcheck hits `/api/health` via `127.0.0.1`.
- `docker-compose.yml`: `db` (Postgres 17, healthchecked via `pg_isready`, host port `5456`) and `app` (waits for `db` healthy).

## Scripts

| Script | Purpose |
| --- | --- |
| `npm run dev` | Start dev server (watch mode) |
| `npm run build` | Compile TypeScript |
| `npm start` | Start the compiled server |
| `npm run lint` | ESLint (auto-fix) |
| `npm run format` | Prettier (write) |
| `npm run format:check` | Prettier (check only) |
| `npm test` | Unit tests |
| `npm run test:watch` | Unit tests, watch mode |
| `npm run test:e2e` | E2E tests against a real Postgres |
| `npm run db:generate` | `prisma migrate dev`: create + apply a migration locally |
| `npm run db:migrate` | `prisma migrate deploy`: apply pending migrations (CI/prod) |
| `npm run db:studio` | Open Prisma Studio |
| `npm run docker:up` | `docker compose up --build` |
| `npm run docker:down` | `docker compose down` |

## Using this as a template

1. Clone/degit this repo as your new project's starting point
2. Update `package.json`'s `name` and this README
3. `cp .env.example .env`, set a real `JWT_SECRET`
4. `docker compose up -d db && npm run db:migrate && npm run dev`
5. Delete `src/notes` once you've copied its pattern for your own first feature

## Design notes and gotchas

Things that weren't obvious while building this, kept here so they don't have to be rediscovered:

- **Guards run before Pipes in Nest's request pipeline**: `@UseGuards(LocalAuthGuard)` fires passport-local's `validate()` before the controller's `@Body()` DTO ever reaches the global `ValidationPipe`. `LocalStrategy.validate()` (`src/auth/strategies/local.strategy.ts`) therefore runs `class-validator` against a `LoginDto` itself, before delegating to `AuthService.validateUser`. Otherwise a malformed login body would silently skip schema validation and surface as a generic 401 instead of a 400.
- **`nest build` doesn't need placeholder env vars the way `next build` does**: Next.js's build step statically analyzes every route (including API routes), which imports and executes env-validated modules. `nest build` is plain `tsc`: it never instantiates `AppModule` or runs Joi validation. The *only* reason the Docker `deps`/`runner` stages and the CI `build` job still need a placeholder `DATABASE_URL` is that `npm ci` triggers `postinstall` → `prisma generate`, which needs the env var to be *set* to something (it never connects) but errors if it's simply undefined.
- **`class-validator`/`class-transformer` must be installed before `ValidationPipe` is ever wired, not just before the first DTO exists**: Nest's `ValidationPipe` calls `process.exit(1)` at construction if the packages aren't resolvable. The app couldn't boot for the one commit's window between wiring the pipe and the plan's originally-scheduled dependency install. Fixed by installing them a task early.
- **Docker healthcheck: use `127.0.0.1`, not `localhost`**: inside the Alpine container, `wget`'s `localhost` resolves to `::1` (IPv6) first, but the Nest server binds IPv4, so the healthcheck fails with "connection refused" even though the app is up. Both the `Dockerfile`'s `HEALTHCHECK` and `docker-compose.yml`'s `app.healthcheck` target `127.0.0.1` explicitly.
- **`bcryptjs` over `bcrypt`**: native `bcrypt` needs a `python3`/`make`/`g++` toolchain to compile on Alpine, which would otherwise have to be installed and then stripped back out of the `deps` stage. `bcryptjs` is pure JS: slightly slower per hash, irrelevant at this scale, and it keeps the Dockerfile a single `npm ci` with no build-tool detour.
- **Runtime stage reinstalls with `npm ci --omit=dev`**: rather than copying the `deps` stage's `node_modules` (which includes `typescript`, `eslint`, `jest`, etc.) into the final image, the `runner` stage does its own production-only install. This runs `prisma generate` a second time (needs the same placeholder `DATABASE_URL`), trading a few extra build seconds for a meaningfully smaller runtime image.
- **`"prepare": "husky"` breaks a production-only `npm ci --omit=dev`**: Husky is a devDependency; when the Docker runtime stage installs with `--omit=dev`, the `prepare` lifecycle script still fires but the `husky` binary is gone, failing the whole build with exit 127. Fixed with `"prepare": "husky || true"`, so a missing or failing Husky install never blocks a production install.
- **Host Postgres port `5456`, not `5432`/`5433`/`5455`**: this machine already has other local Postgres instances (and the sibling `next-template` project) bound to those. `POSTGRES_PORT` in `.env` makes it a one-line fix wherever this is deployed.
- **Register/login/refresh rate limits are hardcoded, not env-driven**: `THROTTLE_TTL`/`THROTTLE_LIMIT` configure the *global* fallback throttle (generous default: 100 req/60s, applies to every other route). The `@Throttle(...)` decorators on `register`/`login` (5 req/60s) and `refresh` (6 req/60s) in `src/auth/auth.controller.ts` are fixed literals, deliberately not wired to an env var, so a misconfigured `.env` can't accidentally loosen protection on the endpoints most worth protecting.
- **CORS is wide open by default**: `main.ts` calls `app.enableCors()` with no options, so any origin can call this API in dev. That's convenient for a browser-based frontend (e.g. a sibling Angular/React app) running on a different port locally, but tighten it to an explicit `origin` allowlist via a `CORS_ORIGIN` env var before deploying a fork of this template to production.
- **`Test.createTestingModule` never runs `main.ts`**: the global prefix, `ValidationPipe`, and `AllExceptionsFilter` set in `main.ts`'s `bootstrap()` have to be applied again on every e2e test's app instance. `test/utils/create-test-app.ts` centralizes this so it's set up identically once, not copy-pasted per spec file.
- **E2E specs run with `--runInBand`**: they share one real Postgres and use timestamped unique emails per spec run, but serial execution keeps a failing spec's DB state easy to reason about. It's a safe default for a small suite; revisit if the suite grows large enough that serial execution becomes the bottleneck.
- **`src/prisma/prisma.service.spec.ts` is a real integration test living inside `npm test`, not just e2e**: it needs a reachable Postgres. Locally that's `docker compose up -d db`; in CI, the `build` job runs its own `postgres:17-alpine` service specifically so this one spec can pass. A first attempt without it failed for real in GitHub Actions before this was added.
- **ESLint's Jest-mock/supertest rules are scoped off for test files, not disabled globally**: `unbound-method` (fires on `expect(mock.method).toHaveBeenCalledWith(...)`) and `no-unsafe-assignment`/`no-unsafe-member-access` (fire on untyped `supertest` response bodies) are inherent to these patterns, not real bugs. They're turned off only for `**/*.spec.ts`/`**/*.e2e-spec.ts` in `eslint.config.mjs`, so production code still gets the full type-checked rule set.
