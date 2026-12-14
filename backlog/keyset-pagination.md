# Keyset pagination

A package of pages and cursors on top of [`after` and `before`](../architecture/queries.md#rows-after-the-values-of-sort-keys), such as a page with the cursors of its first and last rows, as other projects give ([comparison](../comparison/queries.md#rows-after-the-values-of-sort-keys)).

The package needs the sort keys of the query and their values in the first and last rows, even when the selection omits them.
How can it read both through the public API of `kern-orm`?
