# Sequences

- `createSequence` and `changeSequence` take each number of their options as a safe integer of `number` or as any integer of `bigint`, and reject another `number`, which may differ from the integer that the code wrote.
- `changeSequence` takes the states of a sequence before and after the change, which list the same options, as [`changeColumn`](tables.md) does, with `null` of `minValue` and `maxValue` for the defaults of the type.
  It builds one `ALTER SEQUENCE` of the options that differ, comparing numbers by value, so that `10` and `10n` are the same.
  A change of `type` or of the sign of `increment` requires `minValue` and `maxValue` in both states and sets them also when they do not differ, since PostgreSQL derives the defaults from the type and the direction, and replaces a bound equal to a limit of the old type with that of the new type, which rollback would not restore.
  A change of `type` requires the bounds as numbers: when `AS` changes the type, `NO MINVALUE` and `NO MAXVALUE` can give the limits of the new type whatever the direction.
  It does not restart the sequence: `start` changes only the value that a restart begins from, since the value before a restart is not part of a state that rollback could restore.
