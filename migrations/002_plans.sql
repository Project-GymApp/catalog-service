-- Plans and where they are offered (data-model.md).

CREATE TABLE plans (
    id              uuid          PRIMARY KEY,
    tenant_id       uuid          NOT NULL,
    name            varchar(100)  NOT NULL,
    name_key        varchar(100)  NOT NULL,
    description     text,
    duration_value  int           NOT NULL CHECK (duration_value > 0 AND duration_value <= 1000),
    duration_unit   varchar(5)    NOT NULL CHECK (duration_unit IN ('DAY', 'WEEK', 'MONTH', 'YEAR')),
    base_price      numeric(12,2) NOT NULL CHECK (base_price >= 0),
    status          varchar(8)    NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'ARCHIVED')),
    version         int           NOT NULL DEFAULT 1,
    created_at      timestamptz   NOT NULL DEFAULT now(),
    updated_at      timestamptz   NOT NULL DEFAULT now(),
    CONSTRAINT plans_name_key_trimmed CHECK (name_key = lower(btrim(name)))
);

-- Unique within a gym, archived plans included (FR-002).
CREATE UNIQUE INDEX plans_tenant_name ON plans (tenant_id, name_key);
CREATE INDEX plans_tenant_status ON plans (tenant_id, status, name_key);

CREATE TABLE plan_branches (
    tenant_id   uuid        NOT NULL,
    plan_id     uuid        NOT NULL REFERENCES plans (id),
    branch_id   uuid        NOT NULL,
    active      boolean     NOT NULL DEFAULT true,
    updated_at  timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (plan_id, branch_id)
);

CREATE INDEX plan_branches_branch ON plan_branches (tenant_id, branch_id) WHERE active;

ALTER TABLE plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE plans FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON plans
    USING      (tenant_id = NULLIF(current_setting('virtue.tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('virtue.tenant_id', true), '')::uuid);

ALTER TABLE plan_branches ENABLE ROW LEVEL SECURITY;
ALTER TABLE plan_branches FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON plan_branches
    USING      (tenant_id = NULLIF(current_setting('virtue.tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('virtue.tenant_id', true), '')::uuid);

GRANT SELECT, INSERT, UPDATE ON plans, plan_branches TO catalog_app;
