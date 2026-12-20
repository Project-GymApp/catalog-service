-- 014 R-1016: the activities a plan includes, shaped as plan_branches. Each is an activity of
-- Scheduling, checked through C34 at write; Catalog keeps only the id. Switched off, never deleted.
CREATE TABLE plan_included_activities (
    tenant_id   uuid        NOT NULL,
    plan_id     uuid        NOT NULL REFERENCES plans (id),
    activity_id uuid        NOT NULL,
    active      boolean     NOT NULL DEFAULT true,
    updated_at  timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (plan_id, activity_id)
);

ALTER TABLE plan_included_activities ENABLE ROW LEVEL SECURITY;
ALTER TABLE plan_included_activities FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON plan_included_activities
    USING      (tenant_id = NULLIF(current_setting('virtue.tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('virtue.tenant_id', true), '')::uuid);

GRANT SELECT, INSERT, UPDATE ON plan_included_activities TO catalog_app;
