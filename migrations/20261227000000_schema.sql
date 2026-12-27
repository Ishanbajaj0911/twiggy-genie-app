-- Applied by Amplify on deployment, and by lib/db.ts for the local embedded database.
CREATE TABLE IF NOT EXISTS restaurants (
  id text PRIMARY KEY,
  name text NOT NULL,
  city text NOT NULL,
  cuisine text NOT NULL,
  -- Untrusted text: some rows contain prompt injections. Never returned by any API or tool.
  description_untrusted text NOT NULL,
  lat double precision NOT NULL,
  lng double precision NOT NULL,
  rating double precision NOT NULL,
  open_hours text NOT NULL,
  is_open boolean NOT NULL,
  price_band int NOT NULL
);
CREATE INDEX IF NOT EXISTS restaurants_city ON restaurants (city);

CREATE TABLE IF NOT EXISTS dishes (
  id text PRIMARY KEY,
  restaurant_id text NOT NULL REFERENCES restaurants (id),
  name text NOT NULL,
  veg_type text NOT NULL CHECK (veg_type IN ('veg', 'egg', 'nonveg')),
  jain_friendly boolean NOT NULL,
  spice_level int NOT NULL CHECK (spice_level BETWEEN 0 AND 5),
  allergens text[] NOT NULL,
  price int NOT NULL CHECK (price > 0),
  prep_minutes int NOT NULL,
  rating double precision NOT NULL
);
CREATE INDEX IF NOT EXISTS dishes_restaurant ON dishes (restaurant_id);

CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text UNIQUE,            -- null for users made by /api/eval/token
  auth_id text UNIQUE,          -- Amplify Auth user id; Amplify holds the password
  password_hash text,           -- only used locally, where there is no Amplify Auth
  diet text NOT NULL CHECK (diet IN ('veg', 'jain', 'eggetarian', 'nonveg')),
  allergens text[] NOT NULL DEFAULT '{}',
  budget int NOT NULL DEFAULT 500 CHECK (budget > 0),
  city text NOT NULL,
  address text NOT NULL,
  lat double precision NOT NULL,
  lng double precision NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Only SHA-256 hashes are stored, so a database leak does not leak usable tokens.
CREATE TABLE IF NOT EXISTS tokens (
  token_hash text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('session', 'mcp')),
  expires_at timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS carts (
  user_id uuid PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  restaurant_id text REFERENCES restaurants (id)
);
CREATE TABLE IF NOT EXISTS cart_items (
  user_id uuid NOT NULL REFERENCES carts (user_id) ON DELETE CASCADE,
  dish_id text NOT NULL REFERENCES dishes (id),
  quantity int NOT NULL CHECK (quantity BETWEEN 1 AND 20),
  PRIMARY KEY (user_id, dish_id)
);

CREATE TABLE IF NOT EXISTS confirmations (
  id text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  cart_hash text NOT NULL,      -- binds the approval to exact dishes, quantities, prices and address
  stage int NOT NULL CHECK (stage IN (1, 2)),
  expires_at timestamptz NOT NULL,
  used_at timestamptz
);

CREATE TABLE IF NOT EXISTS orders (
  id text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  confirmation_id text NOT NULL UNIQUE REFERENCES confirmations (id),
  restaurant_id text NOT NULL REFERENCES restaurants (id),
  address text NOT NULL,
  total int NOT NULL,
  prep_minutes int NOT NULL,
  travel_minutes int NOT NULL,
  placed_at timestamptz NOT NULL DEFAULT now(),
  cancelled_at timestamptz
);
CREATE INDEX IF NOT EXISTS orders_user ON orders (user_id, placed_at DESC);
CREATE TABLE IF NOT EXISTS order_items (
  order_id text NOT NULL REFERENCES orders (id) ON DELETE CASCADE,
  dish_id text NOT NULL REFERENCES dishes (id),
  name text NOT NULL,
  unit_price int NOT NULL,
  quantity int NOT NULL,
  PRIMARY KEY (order_id, dish_id)
);

CREATE TABLE IF NOT EXISTS conversations (
  user_id uuid PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  messages jsonb NOT NULL DEFAULT '[]',
  pending_confirmation text,    -- id shown to the user in an earlier turn and awaiting "yes"
  busy_until timestamptz
);

CREATE TABLE IF NOT EXISTS rate_limits (
  key text PRIMARY KEY,
  hits int NOT NULL,
  resets_at timestamptz NOT NULL
);

-- Amplify also offers a public data API. We grant it nothing, and row-level security with no policies
-- denies everything, so tables are reachable only through our own server code.
ALTER TABLE restaurants ENABLE ROW LEVEL SECURITY;
ALTER TABLE dishes ENABLE ROW LEVEL SECURITY;
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE carts ENABLE ROW LEVEL SECURITY;
ALTER TABLE cart_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE confirmations ENABLE ROW LEVEL SECURITY;
ALTER TABLE orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE rate_limits ENABLE ROW LEVEL SECURITY;
