CREATE TABLE google_calendar_imports (
  slot_id integer PRIMARY KEY REFERENCES lesson_slots(id) ON DELETE RESTRICT,
  remote_uid text NOT NULL,
  state varchar(16) NOT NULL CHECK (state IN ('PENDING', 'READY', 'CHANGED', 'CONFLICT', 'MISSING')),
  checked_at timestamptz NOT NULL DEFAULT now()
);
