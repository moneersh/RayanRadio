-- A staff name is optional and is displayed with the assigned reviewer role.
ALTER TABLE newsroom_memberships ADD COLUMN display_name TEXT NOT NULL DEFAULT '' CHECK(length(display_name)<=120);
