-- Step 7 of docs/modules.md: the agency slims down to development projects.
-- * a project belongs to a company of the core (`contacts_companies`) and gets a team of the core (`workspace_teams`);
-- * the stages come from a template of the workspace (`agency_stage_template`: name, order, the position that owns it, its share of the time);
--   every project has its own copy (`agency_stages`, with an id, so tasks can link to one stage as `agency.stage`);
-- * the agency's clients become companies (and their contact names people) of the core, its leads become deals of the deals module.
-- The data move touches the tables of the core and, when they are in the build, of deals, tasks and invoices: a one-time move of the agency's own
-- data out of it. The new tables reference only the core (the star rule).

CREATE TABLE agency_stage_template (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id      uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name              text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 60),
  position          smallint NOT NULL,
  -- the position (of the core) whose person owns the stage in a project's team
  owner_position_id uuid REFERENCES workspace_positions(id) ON DELETE SET NULL,
  -- its share of a project's time when the dates are spread
  weight            smallint NOT NULL DEFAULT 1 CHECK (weight BETWEEN 1 AND 12),
  -- never late (support)
  optional          boolean NOT NULL DEFAULT false
);
CREATE INDEX agency_stage_template_workspace_idx ON agency_stage_template (workspace_id, position);

CREATE TABLE agency_stages (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id        uuid NOT NULL REFERENCES agency_projects(id) ON DELETE CASCADE,
  name              text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 60),
  position          smallint NOT NULL,
  owner_position_id uuid REFERENCES workspace_positions(id) ON DELETE SET NULL,
  -- the person; none: the member of the project's team with the owner position
  owner_id          uuid REFERENCES users(id) ON DELETE SET NULL,
  optional          boolean NOT NULL DEFAULT false,
  starts_on         date NOT NULL,
  due_on            date NOT NULL,
  done_at           timestamptz,
  UNIQUE (project_id, position)
);

ALTER TABLE agency_projects ADD COLUMN company_id uuid REFERENCES contacts_companies(id) ON DELETE SET NULL;
ALTER TABLE agency_projects ADD COLUMN team_id uuid REFERENCES workspace_teams(id) ON DELETE SET NULL;
-- the deal it was won from: a loose link to `deals.deal` (no foreign key: deals is another module)
ALTER TABLE agency_projects ADD COLUMN deal_id uuid;
CREATE INDEX agency_projects_company_idx ON agency_projects (company_id);
CREATE INDEX agency_projects_team_idx ON agency_projects (team_id);

-- 1. the clients become companies (an existing company of the same name is reused), their contacts people of the company
INSERT INTO contacts_companies (id, workspace_id, name, kind, email, phone, created_by, created_at)
SELECT c.id, c.workspace_id, c.name, 'client', left(c.email, 200), left(c.phone, 60), c.created_by, c.created_at
  FROM agency_clients c
 WHERE NOT EXISTS (SELECT 1 FROM contacts_companies co WHERE co.workspace_id = c.workspace_id AND lower(co.name) = lower(c.name));
UPDATE agency_projects p SET company_id = co.id
  FROM agency_clients c JOIN contacts_companies co ON co.workspace_id = c.workspace_id AND lower(co.name) = lower(c.name)
 WHERE c.id = p.client_id;
INSERT INTO contacts (workspace_id, name, email, phone, company_id, created_by, created_at)
SELECT c.workspace_id, c.contact_name, c.email, c.phone, co.id, c.created_by, c.created_at
  FROM agency_clients c JOIN contacts_companies co ON co.workspace_id = c.workspace_id AND lower(co.name) = lower(c.name)
 WHERE btrim(c.contact_name) <> ''
   AND NOT EXISTS (SELECT 1 FROM contacts p WHERE p.company_id = co.id AND lower(p.name) = lower(c.contact_name));

-- 2. the template of every workspace with projects: the studio's flow, each stage owned by a position of that name when the workspace has one
INSERT INTO agency_stage_template (workspace_id, name, position, owner_position_id, weight, optional)
SELECT w.id, t.name, t.position, (SELECT ps.id FROM workspace_positions ps WHERE ps.workspace_id = w.id AND lower(ps.name) = lower(t.owner) LIMIT 1), t.weight, t.optional
  FROM (SELECT DISTINCT workspace_id AS id FROM agency_projects) w
 CROSS JOIN (VALUES ('Tech docs', 1, 'Analyst', 1, false), ('Design', 2, 'Designer', 2, false), ('MVP', 3, 'Backend', 4, false),
                    ('E2E', 4, 'QA engineer', 2, false), ('Deploy', 5, 'DevOps', 1, false), ('Support', 6, 'Project manager', 2, true))
       AS t(name, position, owner, weight, optional);

-- 3. the six fixed stages of every project become its stages of the template (same order: discovery = Tech docs ... support = Support)
INSERT INTO agency_stages (project_id, name, position, owner_position_id, optional, starts_on, due_on, done_at)
SELECT s.project_id, t.name, s.position, t.owner_position_id, t.optional, s.starts_on, s.due_on, s.done_at
  FROM agency_project_stages s
  JOIN agency_projects p ON p.id = s.project_id
  JOIN agency_stage_template t ON t.workspace_id = p.workspace_id AND t.position = s.position;
DROP TABLE agency_project_stages;

-- 4. the leads become deals (same ids), when the deals module is in the build; else the table stays, unused
DO $$
BEGIN
  IF to_regclass('public.deals') IS NOT NULL THEN
    INSERT INTO deal_stages (workspace_id, name, position, probability)
    SELECT w.workspace_id, s.name, s.position, s.probability
      FROM (SELECT DISTINCT workspace_id FROM agency_leads) w
     CROSS JOIN (VALUES ('New', 1, 10), ('Qualified', 2, 25), ('Proposal', 3, 50), ('Negotiation', 4, 75)) AS s(name, position, probability)
     WHERE NOT EXISTS (SELECT 1 FROM deal_stages d WHERE d.workspace_id = w.workspace_id);
    -- the company of a lead: its client when it was won, else a company of that name (made as a prospect)
    INSERT INTO contacts_companies (workspace_id, name, kind, email, phone, created_at)
    SELECT DISTINCT ON (l.workspace_id, lower(l.company)) l.workspace_id, l.company, 'prospect', left(l.email, 200), left(l.phone, 60), l.created_at
      FROM agency_leads l
     WHERE NOT EXISTS (SELECT 1 FROM contacts_companies co WHERE co.workspace_id = l.workspace_id AND lower(co.name) = lower(l.company))
     ORDER BY l.workspace_id, lower(l.company), l.created_at;
    INSERT INTO contacts (workspace_id, name, email, phone, company_id, created_at)
    SELECT DISTINCT ON (co.id, lower(l.contact_name)) l.workspace_id, l.contact_name, l.email, l.phone, co.id, l.created_at
      FROM agency_leads l JOIN contacts_companies co ON co.workspace_id = l.workspace_id AND lower(co.name) = lower(l.company)
     WHERE btrim(l.contact_name) <> ''
       AND NOT EXISTS (SELECT 1 FROM contacts p WHERE p.company_id = co.id AND lower(p.name) = lower(l.contact_name))
     ORDER BY co.id, lower(l.contact_name), l.created_at;
    INSERT INTO deals (id, workspace_id, title, company_id, person_id, stage_id, status, value_minor, source, owner_id, note, lost_reason, closed_at,
                       created_at, updated_at)
    SELECT l.id, l.workspace_id,
           left(CASE WHEN btrim(l.request) = '' THEN l.company ELSE l.company || ': ' || l.request END, 200),
           co.id,
           (SELECT p.id FROM contacts p WHERE p.company_id = co.id AND lower(p.name) = lower(l.contact_name) LIMIT 1),
           (SELECT ds.id FROM deal_stages ds WHERE ds.workspace_id = l.workspace_id
             ORDER BY (lower(ds.name) = l.stage) DESC, (l.stage IN ('won', 'lost') AND ds.position = 4) DESC, ds.position LIMIT 1),
           CASE WHEN l.stage IN ('won', 'lost') THEN l.stage ELSE 'open' END,
           l.value_minor,
           CASE l.source WHEN 'form' THEN 'Site form' WHEN 'mail' THEN 'Mail' WHEN 'call' THEN 'Call' WHEN 'referral' THEN 'Referral' ELSE '' END,
           l.owner_id, left(l.request, 2000), left(l.lost_reason, 500), l.closed_at, l.created_at, l.updated_at
      FROM agency_leads l JOIN contacts_companies co ON co.workspace_id = l.workspace_id AND lower(co.name) = lower(l.company)
     WHERE NOT EXISTS (SELECT 1 FROM deals d WHERE d.id = l.id);
    IF to_regclass('public.tasks') IS NOT NULL THEN
      UPDATE tasks SET link_kind = 'deals.deal' WHERE link_kind = 'agency.lead';
    END IF;
    DROP TABLE agency_leads;
  ELSE
    IF to_regclass('public.tasks') IS NOT NULL THEN
      UPDATE tasks SET link_kind = '', link_id = NULL WHERE link_kind = 'agency.lead';
    END IF;
  END IF;
END $$;

-- 5. the links of other modules to a client now point at its company
DO $$
BEGIN
  IF to_regclass('public.tasks') IS NOT NULL THEN
    UPDATE tasks t SET link_kind = 'contacts.company', link_id = co.id
      FROM agency_clients c JOIN contacts_companies co ON co.workspace_id = c.workspace_id AND lower(co.name) = lower(c.name)
     WHERE t.link_kind = 'agency.client' AND t.link_id = c.id;
  END IF;
  IF to_regclass('public.invoices') IS NOT NULL THEN
    UPDATE invoices i SET link_kind = 'contacts.company', link_id = co.id
      FROM agency_clients c JOIN contacts_companies co ON co.workspace_id = c.workspace_id AND lower(co.name) = lower(c.name)
     WHERE i.link_kind = 'agency.client' AND i.link_id = c.id;
  END IF;
END $$;

-- 6. the projects get a team of their workspace, when it has teams: the mobile apps one whose name says "mobile", the rest the first other one
UPDATE agency_projects p SET team_id = (
  SELECT t.id FROM workspace_teams t WHERE t.workspace_id = p.workspace_id
   ORDER BY (lower(t.name) LIKE '%mobile%') = (p.kind = 'mobile_app') DESC, lower(t.name) LIMIT 1)
 WHERE p.team_id IS NULL;

ALTER TABLE agency_projects DROP COLUMN client_id;
DROP TABLE agency_clients;
