# Conditional keys of a relation `one`

Types reject some conditional choices between keys of a relation `one` of which each one is accepted alone, when only one of them has `where`, or when `required` is set in one and optional in the other:

```ts
one(user, flag ? { ...keys, required: true } : { ...keys, ...(other ? { required: false } : {}) })
```

They can also accept the same choice in the other order, since `one` checks the choice against the members of one of its keys, which TypeScript picks ([schemas](../contributing/architecture/schemas.md)).
A choice between two calls of `one`, such as `flag ? one(...) : one(...)`, declares any of these relations.

Open question: whether `one` can accept them without rejecting other keys.

- Making the members of `RequiredMember` optional and leaving `required` out of `MemberCheck` accepts the example, but rejects keys whose `where` may be `undefined`, such as `where: flag ? where : undefined`.
- Checking only `AllKeys`, which has every key of the choice, leaves the checks unresolved for a generic argument, so that wrappers such as `<T extends Keys>(keys: T) => one(user, keys)` stop compiling.
