# Security notes

## Codes are not secrets

A promotion code is printed on posters and shared between friends. Anyone who knows one can ask for its
discount; the front desk deciding who qualifies is the control (007 Clarification Q1), and ending the
promotion early is the remedy. There is no use limit in this version. C8 refuses every invalid code with
one identical answer, so the service does not say whether a code exists, has expired, or belongs to
another plan.

## The staff session is forwarded to Organization

To confirm a branch, this service sends the staff member's own session to Organization's C5, which is
the credential C5 accepts (001 C21) and where Organization takes the gym from. The session goes nowhere
else and is never logged or stored.

## One gym per transaction

Every query runs inside `TenantTransaction`, which sets the gym transaction-locally before anything else;
row-level policies then hide every other gym's rows, so a query that forgets its tenant filter still
sees one gym. Only the relay, the scheduler and readiness run without a gym, and the tenant tables read
empty to them. An architecture test forbids any other route to the database.

## No DELETE, by grant

`catalog_app` holds `SELECT`, `INSERT` and `UPDATE` only. Whoever holds the owner credential can still
change rows; keep it out of the running service, which uses it only to migrate.

## Prices are commercially sensitive

A competitor's prices and promotions are what row-level security protects here. Every tenant table forces
it; the two untenanted tables hold identifiers, times and outgoing envelopes only.
