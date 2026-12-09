-- The administration of the installation (/app/admin, the shared @lab/admin): global roles and permissions `module.model.action`, apart from the roles of a
-- workspace. The role `admin` is the superuser: it passes every check. The built-in permissions are written by the code at every start (anvilcrm_core::admin).
CREATE TABLE admin_roles (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name       text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE admin_permissions (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name       text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE admin_role_permissions (
  role_id       uuid NOT NULL REFERENCES admin_roles(id) ON DELETE CASCADE,
  permission_id uuid NOT NULL REFERENCES admin_permissions(id) ON DELETE CASCADE,
  PRIMARY KEY (role_id, permission_id)
);
CREATE TABLE admin_user_roles (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role_id uuid NOT NULL REFERENCES admin_roles(id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, role_id)
);
CREATE INDEX admin_user_roles_role_idx ON admin_user_roles (role_id);

-- the flag of 0001 becomes the role
INSERT INTO admin_roles (name) VALUES ('admin');
INSERT INTO admin_user_roles (user_id, role_id) SELECT u.id, r.id FROM users u, admin_roles r WHERE u.is_admin AND r.name = 'admin';
ALTER TABLE users DROP COLUMN is_admin;
ALTER TABLE users ADD COLUMN email_verified boolean NOT NULL DEFAULT true;

-- the sessions as the admin lists them: a public id (the token hash stays secret), the address and the last request
ALTER TABLE sessions ADD COLUMN id uuid NOT NULL DEFAULT gen_random_uuid();
ALTER TABLE sessions ADD COLUMN ip text NOT NULL DEFAULT '';
ALTER TABLE sessions ADD COLUMN last_active timestamptz NOT NULL DEFAULT now();
CREATE UNIQUE INDEX sessions_id_idx ON sessions (id);
