CREATE TABLE app.profiles (
  owner_id text PRIMARY KEY,
  payload jsonb NOT NULL,
  payload_hash text NOT NULL,
  updated_at timestamptz NOT NULL,
  last_operation_id text NOT NULL
);

CREATE TABLE app.events (
  owner_id text NOT NULL,
  id uuid NOT NULL,
  local_date text NOT NULL,
  event_type text NOT NULL,
  occurred_at timestamptz NOT NULL,
  payload jsonb NOT NULL,
  payload_hash text NOT NULL,
  updated_at timestamptz NOT NULL,
  PRIMARY KEY (owner_id, id)
);
CREATE INDEX events_owner_date_idx ON app.events (owner_id, local_date);

CREATE TABLE app.snapshots (
  owner_id text NOT NULL,
  local_date text NOT NULL,
  seed text NOT NULL,
  archived_at timestamptz NOT NULL,
  payload jsonb NOT NULL,
  payload_hash text NOT NULL,
  updated_at timestamptz NOT NULL,
  PRIMARY KEY (owner_id, local_date)
);

CREATE TABLE app.food_barcode_cache (
  barcode text PRIMARY KEY,
  status text NOT NULL,
  payload jsonb,
  fetched_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL
);
CREATE INDEX food_barcode_cache_expiry_idx ON app.food_barcode_cache (expires_at);