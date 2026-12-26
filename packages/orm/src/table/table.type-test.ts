import { describe, expectTypeOf, test } from "bun:test"

import * as t from "../types"
import type { DeclarationOptions } from "../utils/schema-name"

import type { Column } from "./column"
import { toSnakeCase } from "./snake-case"
import type {
  AnyRowSource,
  AnyTableKeys,
  ColumnDefinitions,
  ContainsKey,
  DeclaredRows,
  IsKey,
  Table,
  TableKeys,
  TableOptions,
} from "./table"
import { createTableFactory, declareRows, declareTable, declareView } from "./table"

declare const flag: boolean

describe("declareTable", () => {
  test("types the keys marked on the columns and those of the options", () => {
    const field = declareTable(
      "form_field",
      {
        id: t.uuid.primaryKey(),
        formId: t.uuid,
        position: t.integer,
        code: t.text.columnName("field_code").unique(),
      },
      { unique: [["formId", "position"]] },
    )
    const membership = declareTable(
      "membership",
      {
        userId: t.uuid,
        groupId: t.uuid,
      },
      { primaryKey: ["groupId", "userId"] },
    )
    const log = declareTable("log", {
      message: t.text,
    })

    expectTypeOf(field.keys).toEqualTypeOf<
      TableKeys<readonly ["id"], readonly ["code"] | readonly ["formId", "position"]>
    >()
    expectTypeOf(membership.keys).toEqualTypeOf<TableKeys<readonly ["groupId", "userId"], never>>()
    expectTypeOf(log.keys).toEqualTypeOf<TableKeys<undefined, never>>()
  })

  test("rejects keys of the options that a table cannot have", () => {
    declareTable(
      "user",
      {
        email: t.text,
        name: t.text,
      },
      // @ts-expect-error A key of one column is marked on the column.
      { unique: [["email"]] },
    )
    declareTable(
      "membership",
      {
        userId: t.uuid,
      },
      // @ts-expect-error The table has no column "groupId".
      { primaryKey: ["userId", "groupId"] },
    )
    declareTable(
      "membership",
      {
        userId: t.uuid,
        groupId: t.uuid.nullable(),
      },
      // @ts-expect-error A primary key column is not nullable.
      { primaryKey: ["userId", "groupId"] },
    )
    declareTable(
      "membership",
      {
        userId: t.uuid.primaryKey(),
        groupId: t.uuid,
      },
      // @ts-expect-error A column is marked with primaryKey().
      { primaryKey: ["userId", "groupId"] },
    )
  })

  test("takes a primary key of columns that are not nullable, whose values may include null", () => {
    const event = declareTable(
      "event",
      {
        source: t.text.transform({
          decode: value => value,
          encode: (value: string | null) => value ?? "",
        }),
        payload: t.jsonb,
      },
      { primaryKey: ["source", "payload"] },
    )
    expectTypeOf(event.keys).toEqualTypeOf<TableKeys<readonly ["source", "payload"], never>>()
  })

  test("gives the union of the keys of a union of options, which may be undefined", () => {
    const either = declareTable(
      "either",
      {
        a: t.uuid,
        b: t.uuid,
      },
      flag ? { primaryKey: ["a", "b"] } : { unique: [["a", "b"]] },
    )
    const optional = declareTable(
      "optional",
      {
        a: t.uuid.primaryKey(),
        b: t.uuid,
      },
      flag ? { unique: [["a", "b"]] } : undefined,
    )

    expectTypeOf(either.keys).toEqualTypeOf<
      TableKeys<readonly ["a", "b"], never> | TableKeys<undefined, readonly ["a", "b"]>
    >()
    expectTypeOf(optional.keys).toEqualTypeOf<
      TableKeys<readonly ["a"], never> | TableKeys<readonly ["a"], readonly ["a", "b"]>
    >()
  })

  test("gives AnyTableKeys where the types of the columns or of the options do not tell the keys", () => {
    const id: Column<typeof t.uuid> = t.uuid.primaryKey()
    const widened = declareTable("widened", {
      id,
    })
    const picked = declareTable("picked", {
      id: flag ? t.uuid.primaryKey() : t.uuid,
    })
    const doubled = declareTable("doubled", {
      a: t.uuid.primaryKey(),
      b: t.uuid.primaryKey(),
    })
    const options: TableOptions<"a" | "b"> = { primaryKey: ["a", "b"] }
    const optioned = declareTable(
      "optioned",
      {
        a: t.uuid,
        b: t.uuid,
      },
      options,
    )
    const columns = {
      a: t.uuid,
      b: t.uuid,
      c: t.uuid,
    }
    const choices = [
      declareTable("choice", columns, { primaryKey: flag ? ["a", "b"] : ["a", "c"] }),
      declareTable("choice", columns, { unique: flag ? [["a", "b"]] : [] }),
      declareTable("choice", columns, { unique: [flag ? ["a", "b"] : ["a", "c"]] }),
    ] as const
    const define = <D extends ColumnDefinitions>(definitions: D) =>
      declareTable("generic", definitions)

    expectTypeOf(widened.keys).toEqualTypeOf<AnyTableKeys>()
    expectTypeOf(picked.keys).toEqualTypeOf<AnyTableKeys>()
    expectTypeOf(doubled.keys).toEqualTypeOf<AnyTableKeys>()
    expectTypeOf(optioned.keys).toEqualTypeOf<AnyTableKeys>()
    expectTypeOf(choices[0].keys).toEqualTypeOf<AnyTableKeys>()
    expectTypeOf(choices[1].keys).toEqualTypeOf<AnyTableKeys>()
    expectTypeOf(choices[2].keys).toEqualTypeOf<AnyTableKeys>()
    expectTypeOf<ReturnType<typeof define>["keys"]>().toEqualTypeOf<AnyTableKeys>()
  })

  test("types whether the table holds at most one row, or boolean where the options do not tell it", () => {
    const columns = {
      token: t.text,
    }
    const options: TableOptions<"token"> = { singleton: true }

    expectTypeOf(
      declareTable("license", columns, { singleton: true }).singleton,
    ).toEqualTypeOf<true>()
    expectTypeOf(
      declareTable("license", columns, { singleton: false }).singleton,
    ).toEqualTypeOf<false>()
    expectTypeOf(declareTable("license", columns, {}).singleton).toEqualTypeOf<false>()
    expectTypeOf(declareTable("license", columns).singleton).toEqualTypeOf<false>()
    expectTypeOf(
      declareTable("license", columns, flag ? { singleton: true } : undefined).singleton,
    ).toEqualTypeOf<boolean>()
    expectTypeOf(declareTable("license", columns, options).singleton).toEqualTypeOf<boolean>()
    expectTypeOf<Table<"license">["singleton"]>().toEqualTypeOf<boolean>()
  })

  test("types the column of soft delete, undefined without it, or string | undefined where the options do not tell it", () => {
    const columns = {
      deletedAt: t.timestamptz.nullable(),
    }
    const options: TableOptions<"deletedAt", never> = {}

    expectTypeOf(
      declareTable("form", columns, { softDelete: "deletedAt" }).softDelete,
    ).toEqualTypeOf<"deletedAt">()
    expectTypeOf(declareTable("form", columns, {}).softDelete).toEqualTypeOf<undefined>()
    expectTypeOf(declareTable("form", columns).softDelete).toEqualTypeOf<undefined>()
    expectTypeOf(
      declareTable("form", columns, flag ? { softDelete: "deletedAt" } : undefined).softDelete,
    ).toEqualTypeOf<"deletedAt" | undefined>()
    expectTypeOf(declareTable("form", columns, options).softDelete).toEqualTypeOf<
      "deletedAt" | undefined
    >()
    expectTypeOf<Table<"form">["softDelete"]>().toEqualTypeOf<string | undefined>()
  })

  test("takes a nullable column without a default of inserts for soft delete", () => {
    const columns = {
      createdAt: t.timestamptz,
      archivedAt: t.timestamptz.nullable().hasDefault(),
      hiddenAt: t.timestamptz.nullable().default(null),
      deletedAt: t.timestamptz.nullable().columnName("deleted_at"),
    }

    declareTable("form", columns, { softDelete: "deletedAt" })
    // @ts-expect-error The table has no such column.
    expect(() => declareTable("form", columns, { softDelete: "removedAt" })).toThrow()
    // @ts-expect-error The column is not nullable.
    expect(() => declareTable("form", columns, { softDelete: "createdAt" })).toThrow()
    // @ts-expect-error The column has a default of the database.
    expect(() => declareTable("form", columns, { softDelete: "archivedAt" })).toThrow()
    // @ts-expect-error The column has a default of kern-orm.
    expect(() => declareTable("form", columns, { softDelete: "hiddenAt" })).toThrow()
  })

  test("checks the column of conditional options for soft delete", () => {
    const columns = {
      createdAt: t.timestamptz,
      deletedAt: t.timestamptz.nullable(),
    }

    declareTable("form", columns, flag ? { softDelete: "deletedAt" } : undefined)
    declareTable("form", columns, flag ? { softDelete: "deletedAt" } : {})
    declareTable("form", columns, { softDelete: flag ? "deletedAt" : undefined })
    // @ts-expect-error The column is not nullable.
    declareTable("form", columns, flag ? { softDelete: "createdAt" } : undefined)
    // @ts-expect-error The column is not nullable.
    declareTable("form", columns, flag ? { softDelete: "createdAt" } : {})
    // @ts-expect-error The column is not nullable.
    declareTable("form", columns, { softDelete: flag ? "createdAt" : undefined })
  })

  test("takes generic options unless they may name an unsuitable column for soft delete", () => {
    const columns = {
      a: t.uuid,
      b: t.uuid,
      deletedAt: t.timestamptz.nullable(),
    }
    const declareSingleton = <O extends { singleton: boolean }>(options: O) =>
      declareTable("form", columns, options)
    const declareUnique = <O extends { readonly unique: readonly (readonly ["a", "b"])[] }>(
      options: O,
    ) => declareTable("form", columns, options)
    const declareDeleted = <O extends { readonly softDelete: "deletedAt" }>(options: O) =>
      declareTable("form", columns, options)
    const declareAny = <O extends TableOptions<"deletedAt", "a" | "b">>(options: O) =>
      declareTable("form", columns, options)
    const declareUnsuitable = <O extends { readonly softDelete: "deletedAt" | "a" }>(options: O) =>
      // @ts-expect-error The options may name a column that is not nullable.
      declareTable("form", columns, options)

    declareTable<"form", typeof columns, { singleton: true }>("form", columns, { singleton: true })
    void [declareSingleton, declareUnique, declareDeleted, declareAny, declareUnsuitable]
  })

  test("types the PostgreSQL schema, undefined without it, or string | undefined where the options do not tell it", () => {
    const columns = {
      id: t.uuid,
    }
    const options: TableOptions<"id"> = {}
    const billing = { schemaName: "billing" } as const

    expectTypeOf(declareTable("invoice", columns, billing).schemaName).toEqualTypeOf<"billing">()
    expectTypeOf(
      declareTable("invoice", columns, { schemaName: "billing" }).schemaName,
    ).toEqualTypeOf<"billing">()
    expectTypeOf(declareTable("invoice", columns, {}).schemaName).toEqualTypeOf<undefined>()
    expectTypeOf(declareTable("invoice", columns).schemaName).toEqualTypeOf<undefined>()
    expectTypeOf(
      declareTable("invoice", columns, flag ? billing : undefined).schemaName,
    ).toEqualTypeOf<"billing" | undefined>()
    expectTypeOf(declareTable("invoice", columns, options).schemaName).toEqualTypeOf<
      string | undefined
    >()
    expectTypeOf<Table<"invoice">["schemaName"]>().toEqualTypeOf<string | undefined>()
  })
})

describe("declareView", () => {
  test("types the PostgreSQL schema as declareTable does", () => {
    const columns = {
      id: t.uuid,
    }
    const options: DeclarationOptions = { schemaName: "billing" }
    const billing = { schemaName: "billing" } as const

    expectTypeOf(declareView("debtor", columns, billing).schemaName).toEqualTypeOf<"billing">()
    expectTypeOf(declareView("debtor", columns, {}).schemaName).toEqualTypeOf<undefined>()
    expectTypeOf(declareView("debtor", columns).schemaName).toEqualTypeOf<undefined>()
    expectTypeOf(
      declareView("debtor", columns, flag ? billing : undefined).schemaName,
    ).toEqualTypeOf<"billing" | undefined>()
    expectTypeOf(declareView("debtor", columns, options).schemaName).toEqualTypeOf<
      string | undefined
    >()
  })

  test("rejects the options of tables", () => {
    const columns = {
      id: t.uuid,
      deletedAt: t.timestamptz.nullable(),
    }

    // @ts-expect-error A view takes no such option.
    declareView("debtor", columns, { softDelete: "deletedAt" })
    // @ts-expect-error A view takes no such option, also beside its own.
    declareView("debtor", columns, { schemaName: "billing", softDelete: "deletedAt" })
  })
})

describe("createTableFactory", () => {
  test("preserves the signatures of declareTable, declareView, and declareRows", () => {
    const factory = createTableFactory({ columnName: toSnakeCase })
    expectTypeOf(factory.declareTable).toEqualTypeOf<typeof declareTable>()
    expectTypeOf(factory.declareView).toEqualTypeOf<typeof declareView>()
    expectTypeOf(factory.declareRows).toEqualTypeOf<typeof declareRows>()
  })

  test("types the keys of a table as declareTable does", () => {
    const { declareTable: defineSnakeCaseTable } = createTableFactory({ columnName: toSnakeCase })
    const field = defineSnakeCaseTable(
      "form_field",
      {
        id: t.uuid.primaryKey(),
        formId: t.uuid,
        position: t.integer,
      },
      { unique: [["formId", "position"]] },
    )

    expectTypeOf(field.keys).toEqualTypeOf<
      TableKeys<readonly ["id"], readonly ["formId", "position"]>
    >()
  })

  test("requires a function from a key to a name", () => {
    // @ts-expect-error A factory without the function would change nothing.
    createTableFactory({})
    // @ts-expect-error The function returns a name.
    createTableFactory({ columnName: () => 1 })
    createTableFactory({ columnName: key => key.toUpperCase() })
  })
})

describe("declareRows", () => {
  test("types a column of each definition, without the key and the default of a column", () => {
    const job = declareTable("job", {
      id: t.integer.primaryKey().hasDefault(),
      lockedBy: t.text.nullable().unique(),
    })
    const rows = declareRows({
      ...job.columns,
      failedClaimId: t.bigint,
    })

    expectTypeOf(rows).toEqualTypeOf<
      DeclaredRows<{
        id: Column<typeof t.integer, undefined, false>
        lockedBy: Column<(typeof job)["columns"]["lockedBy"]["type"], undefined, false>
        failedClaimId: Column<typeof t.bigint, undefined, false>
      }>
    >()
  })

  test("types a column of a definition that is either a type or a column of it", () => {
    const rows = declareRows({
      id: flag ? t.integer : t.integer.primaryKey(),
    })

    expectTypeOf(rows.columns.id).toEqualTypeOf<Column<typeof t.integer, undefined, false>>()
  })

  test("declares no table or view", () => {
    const rows = declareRows({
      id: t.integer,
    })

    expectTypeOf(rows).not.toMatchTypeOf<AnyRowSource>()
    // @ts-expect-error A column definition is a type or a column.
    declareRows({ id: "integer" })
  })
})

describe("IsKey and ContainsKey", () => {
  const membership = declareTable(
    "membership",
    {
      userId: t.uuid,
      groupId: t.uuid.columnName("group_id"),
      code: t.text.unique(),
      role: t.text,
    },
    { primaryKey: ["userId", "groupId"] },
  )
  type Membership = typeof membership

  test("tell whether the columns are exactly a key, or include one, primary or unique, in any order", () => {
    expectTypeOf<IsKey<Membership, "groupId" | "userId">>().toEqualTypeOf<true>()
    expectTypeOf<IsKey<Membership, "code">>().toEqualTypeOf<true>()
    expectTypeOf<IsKey<Membership, "userId">>().toEqualTypeOf<false>()
    expectTypeOf<IsKey<Membership, "userId" | "groupId" | "role">>().toEqualTypeOf<false>()

    expectTypeOf<ContainsKey<Membership, "userId" | "groupId" | "role">>().toEqualTypeOf<true>()
    expectTypeOf<ContainsKey<Membership, "code" | "role">>().toEqualTypeOf<true>()
    expectTypeOf<ContainsKey<Membership, "userId" | "role">>().toEqualTypeOf<false>()
  })

  test("find no key of a table without keys", () => {
    const log = declareTable("log", {
      id: t.uuid,
    })

    expectTypeOf<IsKey<typeof log, "id">>().toEqualTypeOf<false>()
    expectTypeOf<ContainsKey<typeof log, "id">>().toEqualTypeOf<false>()
  })

  test("are boolean for a table whose type does not tell its keys", () => {
    type Widened = Table<"membership", Membership["columns"]>
    type Erased = Table<
      "membership",
      Membership["columns"],
      Pick<Membership["keys"], "primaryKey" | "unique">
    >

    expectTypeOf<IsKey<Widened, "userId" | "groupId">>().toEqualTypeOf<boolean>()
    expectTypeOf<ContainsKey<Widened, "userId" | "groupId">>().toEqualTypeOf<boolean>()
    expectTypeOf<IsKey<Erased, "userId" | "groupId">>().toEqualTypeOf<boolean>()
  })

  test("give the union of the results of a union of tables or of their keys", () => {
    const user = declareTable("user", {
      id: t.uuid.primaryKey(),
    })
    const account = declareTable("account", {
      id: t.uuid.unique(),
    })
    const log = declareTable("log", {
      id: t.uuid,
    })
    type Either = Table<"either", typeof user.columns, typeof user.keys | typeof log.keys>

    expectTypeOf<IsKey<typeof user | typeof log, "id">>().toEqualTypeOf<boolean>()
    expectTypeOf<IsKey<Either, "id">>().toEqualTypeOf<boolean>()
    expectTypeOf<ContainsKey<typeof user | typeof account, "id">>().toEqualTypeOf<true>()
  })

  test("cannot be given other keys by typing a table as a table of other keys", () => {
    const user = declareTable("user", {
      id: t.uuid.primaryKey(),
      tenantId: t.uuid,
    })
    const member = declareTable("user", {
      id: t.uuid.primaryKey(),
      tenantId: t.uuid.unique(),
    })
    type Columns = typeof user.columns

    // @ts-expect-error Without the unique key.
    const reduced: Table<"user", typeof member.columns, TableKeys<readonly ["id"], never>> = member
    // @ts-expect-error Another unique key.
    const claimed: Table<
      "user",
      Columns,
      TableKeys<readonly ["id"], readonly ["id", "tenantId"]>
    > = user
    // @ts-expect-error Another primary key.
    const alternative: Table<
      "user",
      Columns,
      TableKeys<readonly ["id"] | readonly ["tenantId"], never>
    > = user
    const erased: Table<"user", Columns, Pick<typeof user.keys, "primaryKey" | "unique">> = user
    // @ts-expect-error The keys were erased by `Pick`, so their type tells none.
    const restored: Table<
      "user",
      Columns,
      TableKeys<readonly ["id"], readonly ["id", "tenantId"]>
    > = erased
    const widened: Table<"user", Columns> = user
    void [reduced, claimed, alternative, restored, widened]
  })
})
