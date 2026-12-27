# Expected errors of a rollback

A callback `assertDownError` of a [migration test](../docs/migrations/testing.md) that requires `down` to fail, as `assertUpError` requires of `up`, such as for a migration whose `down` rejects rather than destroys the data of the new form:

```ts
export default defineMigrationTest("keeps the forms of the new kind", {
  async assertUp({ query }) {
    await query`INSERT INTO form (name, kind) VALUES ('Quiz', 'quiz')`
  },
  assertDownError(error) {
    expect(error.cause).toMatchObject({ message: "Cannot roll back: quizzes exist" })
  },
})
```

- It goes with `assertUp`, which prepares the data, and excludes `assertDown` and `assertUpError`, in types and at runtime.
- `down` runs in a nested level, as `up` of `assertUpError` does, so that the callback queries the data after the failure.
- It is an addition: an unknown property of a test rejects.
