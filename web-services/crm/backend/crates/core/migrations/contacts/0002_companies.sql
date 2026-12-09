-- Companies: the clients, prospects, suppliers and partners of a workspace. A contact (a person) may belong to one; the text field `company` of 0001 becomes
-- a real company (one per distinct name in a workspace) and goes away.
CREATE TABLE contacts_companies (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id  uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name          text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 200),
  kind          text NOT NULL DEFAULT 'client' CHECK (kind IN ('client', 'prospect', 'supplier', 'partner', 'other')),
  website       text NOT NULL DEFAULT '' CHECK (char_length(website) <= 200),
  email         text NOT NULL DEFAULT '' CHECK (char_length(email) <= 200),
  phone         text NOT NULL DEFAULT '' CHECK (char_length(phone) <= 60),
  address       text NOT NULL DEFAULT '' CHECK (char_length(address) <= 300),
  note          text NOT NULL DEFAULT '' CHECK (char_length(note) <= 2000),
  -- fields an installation or another module adds without a migration
  custom_fields jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(custom_fields) = 'object'),
  created_by    uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX contacts_companies_name_idx ON contacts_companies (workspace_id, lower(name));
CREATE INDEX contacts_companies_kind_idx ON contacts_companies (workspace_id, kind);
CREATE INDEX contacts_companies_custom_fields_idx ON contacts_companies USING gin (custom_fields);

ALTER TABLE contacts ADD COLUMN company_id uuid REFERENCES contacts_companies(id) ON DELETE SET NULL;
ALTER TABLE contacts ADD COLUMN job_title text NOT NULL DEFAULT '' CHECK (char_length(job_title) <= 120);
CREATE INDEX contacts_company_idx ON contacts (company_id);

-- the text companies of 0001 become companies, the first spelling of a name wins
INSERT INTO contacts_companies (workspace_id, name, created_by, created_at)
SELECT DISTINCT ON (workspace_id, lower(btrim(company))) workspace_id, left(btrim(company), 200), created_by, created_at
  FROM contacts WHERE btrim(company) <> ''
 ORDER BY workspace_id, lower(btrim(company)), created_at;
UPDATE contacts c SET company_id = co.id
  FROM contacts_companies co
 WHERE co.workspace_id = c.workspace_id AND lower(co.name) = lower(left(btrim(c.company), 200));
ALTER TABLE contacts DROP COLUMN company;
