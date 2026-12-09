# `null` in the encoder of `transform`

An `encode` of `transform` that takes `null` makes the type nullable, but a query passes `null` as `NULL` without calling it, so its code for `null` never runs, such as `?? ""` of `encode: (value: string | null) => value?.trim() ?? ""`.
`encodeNull` of `transformWithNull` converts `null` instead ([types](../architecture/types.md#values-of-null)).

Decide before 1.0, since the fix changes which values types of `transform` accept:

- Let only the nullability of the original type, set by `nullable`, tell whether a type of `transform` accepts and decodes `null`, and take the values of `encode` without `null`, so that `param`, `insert`, and `update` of `null` fail to type-check unless the original type is nullable.
  An `encode` of any values, such as `(value: unknown) => string`, stays valid, and a type of JSON takes `null` after `nullable` as any other type.
- Keeping the nullability from the parameter of `encode` closes this item with its reason recorded in [the decision on the nullability of accepted values](../decisions/types/nullability-of-accepted-values.md).

Calling `encode` for `null` is not an option: it would change what existing types write, and the type would no longer tell from its values whether `null` is `NULL`.
