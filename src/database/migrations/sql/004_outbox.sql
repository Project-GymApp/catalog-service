-- Events written in the same transaction as the change that caused them
-- (research R-307). Untenanted, as every Virtue outbox: the relay drains every
-- gym's. Rows are kept after publishing.

CREATE TABLE outbox (
    id            uuid         PRIMARY KEY,
    tenant_id     uuid,
    event_type    varchar(100) NOT NULL,
    payload       jsonb        NOT NULL,
    occurred_at   timestamptz  NOT NULL,
    published_at  timestamptz,
    attempts      int          NOT NULL DEFAULT 0
);

CREATE INDEX outbox_unpublished ON outbox (occurred_at) WHERE published_at IS NULL;

GRANT SELECT, INSERT, UPDATE ON outbox TO catalog_app;
