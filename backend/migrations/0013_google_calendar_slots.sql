ALTER TABLE google_calendar_events ADD COLUMN slot_id integer REFERENCES lesson_slots(id) ON DELETE SET NULL;
ALTER TABLE google_calendar_events ADD COLUMN legacy_booking_id integer;
UPDATE google_calendar_events SET legacy_booking_id = booking_id;

-- Keep legacy deletion work independent of the current representation of a slot.
ALTER TABLE google_calendar_events DROP CONSTRAINT google_calendar_events_pkey;
ALTER TABLE google_calendar_events ADD PRIMARY KEY (event_id);
ALTER TABLE google_calendar_events ALTER COLUMN booking_id DROP NOT NULL;
UPDATE google_calendar_events e
SET slot_id = b.slot_id
FROM lesson_bookings b
WHERE e.booking_id = b.id AND e.desired_status = 'ACTIVE' AND b.cancelled_at IS NULL;
ALTER TABLE google_calendar_events ADD CONSTRAINT google_calendar_events_slot_unique UNIQUE (slot_id);

DO $$
DECLARE overlapping_pairs bigint;
BEGIN
  SELECT count(*) INTO overlapping_pairs
  FROM lesson_slots a JOIN lesson_slots b ON a.starts_at < b.starts_at
    AND a.starts_at + a.duration_minutes * interval '1 minute' > b.starts_at;
  IF overlapping_pairs > 0 THEN
    RAISE WARNING 'Found % existing overlapping lesson slot pairs. Existing rows were preserved.', overlapping_pairs;
  END IF;
END $$;
