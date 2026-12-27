-- A host shares a link so friends can add dishes to the host's cart. One live link per host.
CREATE TABLE IF NOT EXISTS group_links (
  host_id uuid PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS group_additions (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  host_id uuid NOT NULL REFERENCES group_links (host_id) ON DELETE CASCADE,
  guest text NOT NULL,
  dish_id text NOT NULL REFERENCES dishes (id),
  quantity int NOT NULL
);
CREATE INDEX IF NOT EXISTS group_additions_host ON group_additions (host_id);
ALTER TABLE group_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE group_additions ENABLE ROW LEVEL SECURITY;
