# Extensions

Create an extension with `createExtension`:

```ts
createExtension("pg_trgm")
```

It creates the objects of the extension in the schema that the migration applies to, unless the extension sets a schema of its own.

When the migrations apply to several schemas, such as the schema of each [tenant](../../orm/multiple-schemas) or the schema where [`verifyMigrations`](../testing) checks them, create the extension in a schema of its own:

```ts
createExtension("pg_trgm", { schema: "extensions" })
```

List that schema in `searchPath` of the migrations, so that they find the extension whatever schema they apply to.

When the database lacks the extension, `createExtension` creates the requested schema if needed and then the extension.
When the database already has the extension, `createExtension` keeps it in its schema, so list that schema in `searchPath` instead.
Rolling back keeps the extension and the schema, since other schemas may use the extension.
