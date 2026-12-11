# Relations in `matches`

An object of a relation among the values of `matches`, as `where` takes it, such as to select whether the idea of each comment is published: `matches(comment, { idea: { published: true } })`.

- The check of its object, `MatchCheck`, should give the key of a relation the object condition of its target, and an unknown key the names of the relations beside those of the columns.
- A condition on a relation is `EXISTS`, so its result is never `null`, unlike that of a nullable column.
