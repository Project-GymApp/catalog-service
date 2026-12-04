-- The restricted application role. RLS is unbypassable only when the role is
-- not the owner, not a superuser and holds no BYPASSRLS;
-- tests/isolation/isolation.spec.ts asserts all three.
--
-- No DELETE is granted on any table, ever (research R-302): plans are archived,
-- promotions ended, associations switched off. Constitution VII is a grant
-- here, not a convention.

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'catalog_app') THEN
        EXECUTE format('CREATE ROLE catalog_app LOGIN PASSWORD %L', current_setting('virtue.app_password'));
    ELSE
        EXECUTE format('ALTER ROLE catalog_app LOGIN PASSWORD %L', current_setting('virtue.app_password'));
    END IF;
END
$$;

ALTER ROLE catalog_app NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;

DO $$
BEGIN
    EXECUTE format('GRANT CONNECT ON DATABASE %I TO catalog_app', current_database());
END
$$;

GRANT USAGE ON SCHEMA public TO catalog_app;

-- Equality on uuid and text inside a GiST exclusion constraint (research R-304).
CREATE EXTENSION IF NOT EXISTS btree_gist;
