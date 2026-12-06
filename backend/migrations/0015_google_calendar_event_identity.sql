ALTER TABLE google_calendar_events
  DROP CONSTRAINT google_calendar_events_pkey,
  DROP CONSTRAINT google_calendar_events_event_id_key,
  ALTER COLUMN event_id TYPE varchar(1024),
  ADD PRIMARY KEY (calendar_id, event_id);
