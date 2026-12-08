# `in` of several columns

A condition that the values of several columns of a row are among the rows of a query or a list, `(a, b) IN (SELECT a, b ...)` or `(a, b) IN ((1, 2), (3, 4))`, such as the primary keys of several columns of the records that another query chooses; `in` takes the values of one column only.

- It lets `reorder` of `@kern-orm/reorder` support a primary key of several columns ([item](reorder-of-a-composite-primary-key.md)): its updates choose the records by the keys of a subquery with an order and an offset, which a correlated `EXISTS` cannot replace, since the offset would apply after the condition of the row.
- Decide how a query gives several columns to compare, since `pluck` gives one, and how types match the types of the columns of the row with those of the fields of the query in their order.
- Decide whether `find` of several records of a composite key takes a list of keys by it.
