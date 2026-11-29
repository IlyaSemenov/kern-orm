# Enum Types

Create an enum type with `createEnum`, passing its values without quotes; `dropEnum` with the same arguments drops it:

```ts
createEnum("user_role", ["admin", "member"])
```

To change the values of an enum type, write [steps of SQL](../writing#sql-steps).
