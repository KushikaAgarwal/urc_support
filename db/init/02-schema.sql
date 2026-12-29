-- Roles, hierarchy, URC codes, tickets & alerts live HERE (not in Flowable).
CREATE TABLE zones (
  id SERIAL PRIMARY KEY,
  name TEXT UNIQUE NOT NULL
);
INSERT INTO zones(name) VALUES ('South'),('East'),('West'),('North'),('Center');

CREATE TABLE users (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('SUPERADMIN','MANAGER_HO','RM','TSE')),
  zone_id INT REFERENCES zones(id),          -- NULL = Head Office
  parent_id INT REFERENCES users(id),        -- the user's "head" (escalation path)
  created_by INT REFERENCES users(id),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- A user can hold many codes; a code belongs to exactly one TSE.
CREATE TABLE urc_codes (
  code TEXT PRIMARY KEY,
  user_id INT NOT NULL REFERENCES users(id)
);

-- All URC codes by region (filled by the backend from src/urcCodes.js on startup).
CREATE TABLE urc_catalog (
  code TEXT PRIMARY KEY,
  zone_id INT NOT NULL REFERENCES zones(id)
);

CREATE TABLE tickets (
  id SERIAL PRIMARY KEY,
  message_id TEXT UNIQUE,
  customer_email TEXT NOT NULL,
  subject TEXT,
  body TEXT,
  urc_code TEXT,
  owner_id INT REFERENCES users(id),
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('TRIAGE','OPEN','IN_PROGRESS','RESOLVED')),
  process_instance_id TEXT,
  escalation_level INT NOT NULL DEFAULT 0,
  last_activity_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_at TIMESTAMPTZ
);

CREATE TABLE ticket_events (
  id SERIAL PRIMARY KEY,
  ticket_id INT NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  actor_id INT REFERENCES users(id),
  type TEXT NOT NULL,
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE alerts (
  id SERIAL PRIMARY KEY,
  ticket_id INT NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  user_id INT NOT NULL REFERENCES users(id),
  message TEXT NOT NULL,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ON tickets(owner_id);
CREATE INDEX ON alerts(user_id, is_read);