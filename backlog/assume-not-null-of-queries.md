# `assumeNotNull` of queries

Let `assumeNotNull` take a query of one value directly, without calling `expr` first, such as in `db.post.insert({ title: assumeNotNull(db.draft.find(id).get("title")) })`.

- Preliminary decision: it returns an expression, so that a mutation does not take the relations of the query into its state.
