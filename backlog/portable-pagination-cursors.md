# Pagination cursors across PostgreSQL sessions

[`withSortKeyValues`](../docs/orm/queries/sorting.md) reads PostgreSQL text and requires compatible session settings across requests.
Check whether a change of session settings can move the page boundary or make a cursor unreadable.
Distinguish these failures from a change in formatting that only exposes the session offset of a `timestamptz` value.

Issue a cursor on one connection and follow it on another for `date`, `timestamp` and `timestamptz`.
Vary `DateStyle` between `SQL, DMY` and `SQL, MDY` with an ambiguous date such as 3 April, and vary `TimeZone` independently with ISO dates.
Compare the returned rows with the expected page, including timestamps a microsecond apart.
If the boundary always survives, document why and stop.

If a boundary changes or fails to parse, make `withSortKeyValues` and `createKeysetAnchor` round-trip these values exactly across sessions.
Values in the former format must keep their meaning or be rejected, as the [compatibility rules of 1.x](compatibility-rules-of-1-0.md#rules) describe.
Consider the UTC expression of `timestamptzPortable`, `to_jsonb(value AT TIME ZONE INTERVAL '00:00') #>> '{}'`, and ensure the anchor interprets the result as UTC even in another time zone.

Check other built-in types, including `interval` with `IntervalStyle` and `money` with `lc_monetary`.
Decide which need a portable representation and which require documented settings.
Cover the affected cases in tests, update the [query architecture](../contributing/architecture/queries.md), the sorting and [pagination](../docs/orm/extensions/pagination.md) guides, and add a changeset for behavior changes.
