-- Invoices of a workspace: numbered per workspace, with lines and payments. `total_minor` and `paid_minor` are kept on the invoice (the lines and the payments
-- change them in the same transaction), so a list needs no sums. The customer may point at a record of another module by a loose link (`agency.client`).
CREATE TABLE invoices (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id    uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  number          integer NOT NULL CHECK (number > 0),
  customer        text NOT NULL CHECK (char_length(customer) BETWEEN 1 AND 200),
  customer_email  text NOT NULL DEFAULT '' CHECK (char_length(customer_email) <= 200),
  link_kind       text NOT NULL DEFAULT '' CHECK (char_length(link_kind) <= 60),
  link_id         uuid,
  link_label      text NOT NULL DEFAULT '' CHECK (char_length(link_label) <= 200),
  currency        text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  status          text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'sent', 'paid', 'void')),
  issued_on       date NOT NULL,
  due_on          date NOT NULL CHECK (due_on >= issued_on),
  note            text NOT NULL DEFAULT '' CHECK (char_length(note) <= 2000),
  total_minor     bigint NOT NULL DEFAULT 0 CHECK (total_minor >= 0),
  paid_minor      bigint NOT NULL DEFAULT 0 CHECK (paid_minor >= 0),
  source          text NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'event')),
  created_by      uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  sent_at         timestamptz,
  paid_at         timestamptz,
  voided_at       timestamptz,
  UNIQUE (workspace_id, number)
);
CREATE INDEX invoices_workspace_idx ON invoices (workspace_id, status, due_on);
CREATE INDEX invoices_link_idx ON invoices (workspace_id, link_kind, link_id);

CREATE TABLE invoice_lines (
  invoice_id        uuid NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  position          smallint NOT NULL CHECK (position BETWEEN 1 AND 100),
  description       text NOT NULL CHECK (char_length(description) BETWEEN 1 AND 300),
  quantity          double precision NOT NULL CHECK (quantity > 0),
  unit_price_minor  bigint NOT NULL CHECK (unit_price_minor >= 0),
  amount_minor      bigint NOT NULL CHECK (amount_minor >= 0),
  PRIMARY KEY (invoice_id, position)
);

CREATE TABLE invoice_payments (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id    uuid NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  amount_minor  bigint NOT NULL CHECK (amount_minor > 0),
  paid_on       date NOT NULL,
  note          text NOT NULL DEFAULT '' CHECK (char_length(note) <= 300),
  created_by    uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX invoice_payments_invoice_idx ON invoice_payments (invoice_id, paid_on);
