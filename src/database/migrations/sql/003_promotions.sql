-- Promotions reached by a code, the plans they cover, and when their windows
-- open and close (data-model.md, research R-304, R-306).

CREATE TABLE promotions (
    id              uuid          PRIMARY KEY,
    tenant_id       uuid          NOT NULL,
    name            varchar(100)  NOT NULL,
    code            varchar(30)   NOT NULL,
    code_key        varchar(30)   NOT NULL CHECK (code_key ~ '^[A-Z0-9-]{3,30}$'),
    requirement     text,
    discount_type   varchar(10)   NOT NULL CHECK (discount_type IN ('PERCENTAGE', 'FIXED')),
    discount_value  numeric(12,2) NOT NULL CHECK (discount_value > 0),
    starts_at       timestamptz   NOT NULL,
    ends_at         timestamptz   NOT NULL,
    ended_at        timestamptz,
    version         int           NOT NULL DEFAULT 1,
    created_at      timestamptz   NOT NULL DEFAULT now(),
    updated_at      timestamptz   NOT NULL DEFAULT now(),
    CONSTRAINT promotions_window CHECK (starts_at < ends_at),
    CONSTRAINT promotions_percentage CHECK (discount_type <> 'PERCENTAGE' OR discount_value <= 100),
    CONSTRAINT promotions_code_key CHECK (code_key = upper(btrim(code))),
    -- A code never overlaps itself (FR-009). An early end shortens the window.
    CONSTRAINT promotions_code_window EXCLUDE USING gist (
        tenant_id WITH =,
        code_key WITH =,
        tstzrange(starts_at, LEAST(ends_at, COALESCE(ended_at, ends_at))) WITH &&
    )
);

CREATE INDEX promotions_tenant_window ON promotions (tenant_id, starts_at, ends_at);

CREATE TABLE promotion_plans (
    tenant_id     uuid    NOT NULL,
    promotion_id  uuid    NOT NULL REFERENCES promotions (id),
    plan_id       uuid    NOT NULL REFERENCES plans (id),
    active        boolean NOT NULL DEFAULT true,
    PRIMARY KEY (promotion_id, plan_id)
);

CREATE INDEX promotion_plans_plan ON promotion_plans (tenant_id, plan_id) WHERE active;

ALTER TABLE promotions ENABLE ROW LEVEL SECURITY;
ALTER TABLE promotions FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON promotions
    USING      (tenant_id = NULLIF(current_setting('virtue.tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('virtue.tenant_id', true), '')::uuid);

ALTER TABLE promotion_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE promotion_plans FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON promotion_plans
    USING      (tenant_id = NULLIF(current_setting('virtue.tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('virtue.tenant_id', true), '')::uuid);

-- Untenanted: identifiers and times only, so one sweep can find due windows
-- across gyms without lifting RLS on promotions (research R-306).
CREATE TABLE promotion_schedule (
    promotion_id  uuid        NOT NULL,
    kind          varchar(5)  NOT NULL CHECK (kind IN ('START', 'END')),
    tenant_id     uuid        NOT NULL,
    due_at        timestamptz NOT NULL,
    announced_at  timestamptz,
    PRIMARY KEY (promotion_id, kind)
);

CREATE INDEX promotion_schedule_due ON promotion_schedule (due_at) WHERE announced_at IS NULL;

GRANT SELECT, INSERT, UPDATE ON promotions, promotion_plans, promotion_schedule TO catalog_app;
