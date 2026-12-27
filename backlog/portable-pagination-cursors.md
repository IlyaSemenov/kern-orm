# Pagination cursors across PostgreSQL sessions

[`withSortKeyText`](../docs/orm/queries/sorting.md#keeping-the-values-of-sort-columns) reads PostgreSQL text, which gives the same values on another connection only under the settings that kern-orm expects ([text of sort columns](../contributing/architecture/queries/sorting.md#text-of-sort-columns)).
Code that runs on connections whose settings it does not choose, such as a library on the pool of an application, cannot rely on them.
There, a cursor can move the page boundary without an error, also for a column of `timestamptzPortable`, whose text is that of the column rather than of its read expression.

On PostgreSQL 19, the text of these types changed its value or did not parse when settings differed between the connections:

- `date`, `timestamp`, and `timestamptz` between `SQL, DMY` or `German, DMY` and a `DateStyle` that reads the month first;
- `interval` from `IntervalStyle` `sql_standard` to `postgres`: `-1 day -2 hours` reads as `-1 day +2 hours`;
- `real` and `double precision` from `extra_float_digits` of 0;
- `money` between values of `lc_monetary`.

`timestamptz` under `ISO` kept its value between time zones, also at the hour that a clock change repeats.

- Consider the text of the read expression of a type, such as the UTC text of `timestamptzPortable`, and ensure that the anchor interprets it as UTC even in another time zone.
- Text in the former format must keep its meaning or be rejected, as the [compatibility rules of 1.x](../contributing/architecture/compatibility.md#rules-of-1x) describe.
- Cover the affected types in tests, update the sorting and [pagination](../docs/orm/extensions/pagination.md) guides, and add a changeset.
