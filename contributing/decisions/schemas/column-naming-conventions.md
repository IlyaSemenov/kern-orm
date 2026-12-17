# Column naming conventions of the table factory

`createTableFactory` takes the conversion of column keys to physical names, such as `toSnakeCase`, as an option of the declarations of tables and views rather than of a database.

```ts
// kern-orm: the factory that declares tables and views
export const { declareTable, declareView } = createTableFactory({ columnName: toSnakeCase })

// Drizzle ORM 0.45.4: the database
const db = drizzle({ connection: process.env.DATABASE_URL, casing: "snake_case" })
```

- Drizzle ORM 0.45.4 has `casing` in the options of `drizzle` ([source](https://github.com/drizzle-team/drizzle-orm/blob/0.45.4/drizzle-orm/src/utils.ts)), which Drizzle ORM 1.0.0-rc.1 replaced with `snakeCase` and `camelCase` of the declarations, since the option had to be repeated in the configuration of Drizzle Kit ([changelog](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/changelogs/drizzle-orm/1.0.0-rc.1.md#L43-L46)).
