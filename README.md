## Orders API Exercise

This repository contains a small **Orders API** implemented with **NestJS** and **TypeORM** to demonstrate production-grade patterns:

- **Idempotent create** via `Idempotency-Key`
- **Optimistic locking** on update via `If-Match: <version>`
- **Keyset (cursor) pagination** for listing
- **Transactional outbox** when closing an order
- **Tenant scoping** via `X-Tenant-Id`

The implementation targets **PostgreSQL** in normal runs and uses TypeORM schema synchronization in tests.

---

## Features & Endpoints

- **Tenant scoping**
  - Every request must include `X-Tenant-Id`.
  - All queries are filtered by `tenant_id`.

- **1. POST `/orders`** — Create draft (idempotent)
  - Headers (required):
    - `X-Tenant-Id: <tenant>`
    - `Idempotency-Key: <string>`
  - Body: free-form JSON (stored for idempotency comparison).
  - Behavior:
    - Creates a `draft` order, `version = 1`, `totalCents = null`.
    - Same `Idempotency-Key` + same body within 1 hour → replays the original response (same `id`, `version`).
    - Same key + different body → `409` with `{ code: "conflict", message: "..." }`.

- **2. PATCH `/orders/{id}/confirm`** — Confirm with optimistic locking
  - Headers (required):
    - `X-Tenant-Id: <tenant>`
    - `If-Match: "<version>"`
  - Body:

    ```json
    { "totalCents": 1234 }
    ```

  - Behavior:
    - Allowed transition: `draft → confirmed` only.
    - Compares `If-Match` version to the current `version` column.
    - On match → updates status, sets `totalCents`, and **bumps version**.
    - On stale version → `409` `{ code: "conflict", message: "stale version" }`.

- **3. POST `/orders/{id}/close`** — Close order + transactional outbox
  - Headers (required):
    - `X-Tenant-Id: <tenant>`
  - Preconditions: `status = confirmed`.
  - In a single DB transaction:
    - Updates order to `closed` and bumps `version`.
    - Inserts one row into `outbox` with:
      - `event_type = "orders.closed"`
      - `payload = { orderId, tenantId, totalCents, closedAt }`.

- **4. GET `/orders?limit=10&cursor=<opaque>`** — Keyset pagination
  - Headers (required):
    - `X-Tenant-Id: <tenant>`
  - Query parameters:
    - `limit` (optional, default `10`)
    - `cursor` (optional, Base64 JSON)
  - Ordering: `created_at DESC, id DESC`.
  - Cursor format (Base64-encoded JSON):

    ```json
    { "ts": "<ISO timestamp>", "id": "<UUID>" }
    ```

  - Response:

    ```json
    {
      "items": [
        { "id": "...", "tenantId": "...", "status": "...", "version": 1, "createdAt": "...", "totalCents": null }
      ],
      "nextCursor": "eyJ0cyI6ICIxMjM0IiwgImlkIjogIi0uLi0ifQ=="
    }
    ```

---

## Tech Stack

- **Language:** TypeScript
- **Framework:** NestJS
- **ORM:** TypeORM
- **Database (dev):** PostgreSQL
- **Testing:** Jest + Supertest (e2e tests)
- **API Docs:** Swagger at `/docs`

---

## Data Model & Schema

See `schema.sql` for DDL targeting PostgreSQL.

- **orders**
  - `id UUID PRIMARY KEY`
  - `tenant_id TEXT`
  - `status TEXT` — `draft | confirmed | closed`
  - `version INT` — optimistic locking (`@VersionColumn`)
  - `total_cents INT NULL`
  - `created_at TIMESTAMPTZ`
  - `updated_at TIMESTAMPTZ`
  - Index: `(tenant_id, created_at DESC, id DESC)` for pagination

- **outbox**
  - `id UUID PRIMARY KEY`
  - `event_type TEXT`
  - `order_id UUID`
  - `tenant_id TEXT`
  - `payload JSONB`
  - `published_at TIMESTAMPTZ NULL`
  - `created_at TIMESTAMPTZ`

- **idempotency_keys**
  - `id UUID PRIMARY KEY`
  - `tenant_id TEXT`
  - `key TEXT`
  - `response_json JSONB`
  - `created_at TIMESTAMPTZ`
  - Unique constraint: `(tenant_id, key)`

---

## Running the API

### 1. Install dependencies

```bash
npm install
```

### 2. Configure database

By default, the app expects PostgreSQL:

- Host: `localhost`
- Port: `5432`
- Database: `orders`
- User: `orders`
- Password: `orders`

You can override these via environment variables:

- `DB_TYPE` (default: `postgres`)
- `DB_HOST`
- `DB_PORT`
- `DB_USERNAME`
- `DB_PASSWORD`
- `DB_DATABASE`

For local development you can either:

- Create the database and user manually, or
- Use `schema.sql` as a reference for migrations. TypeORM is configured with `synchronize: true` for convenience in this exercise.

### 3. Start the server

```bash
# development
npm run start

# watch mode
npm run start:dev

# production build
npm run build
npm run start:prod
```

The server listens on `http://localhost:3000` by default.

### 4. API documentation

Swagger is available at:

- `http://localhost:3000/docs`

---

## Testing

This project uses Jest and Supertest for **integration (e2e) tests**.

- Global TypeORM config uses:
  - `dropSchema: true` when `NODE_ENV = 'test'`
  - `synchronize: true`

This means tests run against a **fresh schema** for each run, using the configured database. For a real project you would likely:

- Run Postgres via Testcontainers, or
- Use an explicit SQLite in-memory configuration.

### Run tests

```bash
# all tests (currently mostly e2e)
npm test

# e2e tests only
npm run test:e2e

# coverage
npm run test:cov
```

The e2e tests in `test/app.e2e-spec.ts` cover:

- Idempotent create
- Optimistic locking
- Close + outbox transaction
- Pagination (no duplicates, stable cursors)

---

## Example cURL Walkthrough

Assuming the API is running at `http://localhost:3000` and you have a tenant `tenant-a`.

### 1. Create a draft order (idempotent)

```bash
curl -X POST http://localhost:3000/orders \
  -H 'X-Tenant-Id: tenant-a' \
  -H 'Idempotency-Key: idem-1' \
  -H 'Content-Type: application/json' \
  -d '{"foo": "bar"}'
```

Repeat the same command: you should receive the **same** `id` and `version`.

Change the body (e.g. `{ "foo": "baz" }`) with the same `Idempotency-Key` and you should see:

- `409 Conflict` with body `{ "code": "conflict", "message": "..." }`.

### 2. Confirm the order with optimistic locking

Take the `id` and `version` from the create response and run:

```bash
curl -X PATCH http://localhost:3000/orders/<ORDER_ID>/confirm \
  -H 'X-Tenant-Id: tenant-a' \
  -H 'If-Match: "<VERSION>"' \
  -H 'Content-Type: application/json' \
  -d '{"totalCents": 1234}'
```

Response will contain `status: "confirmed"` and a **higher** `version`.

Repeating the same call with the old `If-Match` version should return:

- `409 Conflict` with `{ "code": "conflict", "message": "stale version" }`.

### 3. Close the order (transactional outbox)

```bash
curl -X POST http://localhost:3000/orders/<ORDER_ID>/close \
  -H 'X-Tenant-Id: tenant-a'
```

Response will contain `status: "closed"`. In the database, exactly **one** `outbox` row will exist for that `order_id` + `tenant_id` with `event_type = 'orders.closed'`.

### 4. Paginate orders

```bash
curl -X GET 'http://localhost:3000/orders?limit=10' \
  -H 'X-Tenant-Id: tenant-a'
```

Note the `nextCursor` in the response. Fetch the next page:

```bash
curl -X GET 'http://localhost:3000/orders?limit=10&cursor=<NEXT_CURSOR>' \
  -H 'X-Tenant-Id: tenant-a'
```

Between the first and second responses, you should see **no duplicate** order IDs.

---

## Notes & Extensions

- Error responses are normalized via a global exception filter and have the shape:

  ```json
  { "code": "bad_request | conflict | not_found | internal_error", "message": "...", "details": { /* optional */ } }
  ```

- Implemented extensions:
  - Outbox publisher interface with a no-op implementation (logs `orders.closed` outbox events).
  - Request correlation IDs and structured JSON logging via middleware and interceptor.
  - (Still optional) You can plug in Testcontainers-based Postgres or real message brokers on top of the existing interfaces.
