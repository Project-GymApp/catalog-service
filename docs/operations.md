# Catalog Service - operations

## Promotion starts and ends

A promotion's start and end are written to `promotion_schedule` when it is created or changed. The
scheduler (every `SCHEDULER_INTERVAL_MS`) announces each due one exactly once - `catalog.promotion.started`
or `.ended`, actor `SYSTEM` - claiming the row and writing the outbox in one transaction, so several
instances never announce twice. Ending a promotion early announces its end immediately, by the staff
member, and the scheduler skips it.

`/health/ready` goes down when a start or end is more than 10 minutes overdue: the scheduler is stuck or
the database refuses it. `catalog_promotion_windows_announced_total{kind}` counts announcements.

## Events

Every change writes its event to `outbox` in the same transaction. The relay (every `RELAY_INTERVAL_MS`)
publishes in order to `virtue.catalog` and marks each row published on the broker's confirm. With the
broker down, changes keep succeeding and rows wait; they go out, in order, when it returns. Rows are kept
after publishing. `catalog_events_published_total{type}` counts what went out.

## C8 answers

`catalog_purchasable_terms_total{outcome}` - `ok`, `not-found`, `plan-archived`, `not-offered-here`,
`invalid-code`. A rising `invalid-code` usually means a code was printed wrong, or a promotion ended
while still advertised.

## Organization unavailable

Offering a plan at a branch needs Organization's C5; without it the change is refused with `503` and
nothing is recorded. Everything else - including C8 and C9 - keeps working.
