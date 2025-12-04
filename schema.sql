CREATE TABLE IF NOT EXISTS orders (
  id UUID PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  status TEXT NOT NULL,
  version INT NOT NULL,
  total_cents INT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_orders_tenant_created_id
  ON orders (tenant_id, created_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS outbox (
  id UUID PRIMARY KEY,
  event_type TEXT NOT NULL,
  order_id UUID NOT NULL,
  tenant_id TEXT NOT NULL,
  payload JSONB NOT NULL,
  published_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_outbox_order_tenant
  ON outbox (order_id, tenant_id);

CREATE TABLE IF NOT EXISTS idempotency_keys (
  id UUID PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  key TEXT NOT NULL,
  response_json JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, key)
);
