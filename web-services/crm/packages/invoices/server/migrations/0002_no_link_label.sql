-- The name of a linked record is no longer stored: the record registry resolves it (`/api/records/resolve`), so a renamed client shows its new name.
ALTER TABLE invoices DROP COLUMN link_label;
