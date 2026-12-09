-- The name of a linked record is no longer stored: the record registry resolves it (`/api/records/resolve`), so a renamed project shows its new name.
ALTER TABLE tasks DROP COLUMN link_label;
