CREATE TABLE student_booking_cancellations (
  booking_id integer PRIMARY KEY,
  slot_id integer NOT NULL REFERENCES lesson_slots(id) ON DELETE RESTRICT,
  student_id integer NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  cancelled_by integer NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  type lesson_type NOT NULL,
  starts_at timestamptz NOT NULL,
  duration_minutes integer NOT NULL CHECK (duration_minutes > 0),
  booked_at timestamptz NOT NULL,
  cancelled_at timestamptz NOT NULL DEFAULT now(),
  CHECK (cancelled_by = student_id)
);
CREATE INDEX student_booking_cancellations_student_starts_idx
  ON student_booking_cancellations(student_id, starts_at);
