import { describe, expectTypeOf, test } from "bun:test"

import type { Driver, SynchronousResult } from "kern-db"
import { createDatabase } from "kern-db"

import { bindSchema } from "../execution/db"
import { many, one } from "../schema/relation"
import { defineSchema } from "../schema/schema"
import { declareTable } from "../table/table"
import * as t from "../types"

import type { QueryBinding } from "./binding"
import type { TransformedQuery, TransformedQueryOf, TransformedQueryState } from "./conversion"
import { defineHelper } from "./helper"
import type { ResultOf, SelectQuery } from "./select"
import { from } from "./select"
import type { ListQueryState, SelectQueryState } from "./state"

const form = declareTable("form", {
  id: t.integer.primaryKey(),
  name: t.text,
})

const field = declareTable("field", {
  id: t.integer.primaryKey(),
  formId: t.integer,
  label: t.text,
  hint: t.text.nullable(),
  details: t.jsonb,
})

const other = declareTable("other", {
  id: t.integer.primaryKey(),
})

const schema = defineSchema({ form, field }).$relations({
  form: {
    fields: many(field, { from: "id", to: "formId" }),
  },
  field: {
    form: one(form, { from: "formId", to: "id", required: true }),
  },
})

declare const flag: boolean
declare const driver: Driver
const database = createDatabase({ driver })
const db = bindSchema(schema, database)

describe("map", () => {
  test("takes each record or value and gives the rows of its result in the rows mode of the query", async () => {
    expectTypeOf(
      await db.form.select("id", "name").map(row => {
        expectTypeOf(row).toEqualTypeOf<{ id: number; name: string }>()
        return row.name.length
      }),
    ).toEqualTypeOf<number[]>()
    expectTypeOf(
      await db.form
        .find(1)
        .select("name")
        .map(row => row.name),
    ).toEqualTypeOf<string>()
    expectTypeOf(await db.form.pluck("name").map(name => name.length)).toEqualTypeOf<number[]>()
    expectTypeOf(
      await db.form
        .find(1)
        .get("name")
        .map(name => name.length),
    ).toEqualTypeOf<number>()
  })

  test("keeps a missing row out of the callback and in the result", async () => {
    const take = db.form.take().select("name")

    expectTypeOf(
      await take.optional().map(row => {
        expectTypeOf(row).toEqualTypeOf<{ name: string }>()
        return row.name
      }),
    ).toEqualTypeOf<string | undefined>()
    expectTypeOf(await take.nullable().map(row => row.name)).toEqualTypeOf<string | null>()
    expectTypeOf(
      await db.form
        .take()
        .get("name")
        .optional()
        .map(name => name.length),
    ).toEqualTypeOf<number | undefined>()
  })

  test("gives the callback a NULL value as null", async () => {
    expectTypeOf(
      await db.field.pluck("hint").map(hint => {
        expectTypeOf(hint).toEqualTypeOf<string | null>()
        return hint ?? "none"
      }),
    ).toEqualTypeOf<string[]>()
    expectTypeOf(
      await db.field.max("id").map(max => {
        expectTypeOf(max).toEqualTypeOf<number | null>()
        return max ?? 0
      }),
    ).toEqualTypeOf<number>()
  })

  test("passes the index and row array even for a single row", async () => {
    expectTypeOf(
      await db.form.select("name").map((row, index, rows) => {
        expectTypeOf(index).toEqualTypeOf<number>()
        expectTypeOf(rows).toEqualTypeOf<{ name: string }[]>()
        return `${index + 1} of ${rows.length}: ${row.name}`
      }),
    ).toEqualTypeOf<string[]>()
    expectTypeOf(
      await db.form
        .find(1)
        .get("name")
        .map((name, index, names) => {
          expectTypeOf(index).toEqualTypeOf<number>()
          expectTypeOf(names).toEqualTypeOf<string[]>()
          return name.length
        }),
    ).toEqualTypeOf<number>()
  })

  test("rejects a function whose second parameter does not take the index", () => {
    const format = (name: string, prefix?: string) => `${prefix}${name}`
    // @ts-expect-error The index is not a prefix.
    void db.form.pluck("name").map(format)
  })

  test("takes the result of the earlier map", async () => {
    expectTypeOf(
      await db.form
        .pluck("name")
        .map(name => name.length)
        .map(length => {
          expectTypeOf(length).toEqualTypeOf<number>()
          return length > 1
        }),
    ).toEqualTypeOf<boolean[]>()
  })

  test("gives what the callback returns in a function generic over the query", () => {
    function chain<S extends SelectQueryState, R>(
      query: SelectQuery<S>,
      convert: (row: S["result"]) => R & SynchronousResult<R>,
      read: (value: R) => string,
    ) {
      return query.map<S, "unbound", R>(convert).map(read)
    }
    const names = chain(
      from(form).select("name"),
      row => row.name.length,
      length => length.toFixed(),
    )

    expectTypeOf<ResultOf<typeof names>>().toEqualTypeOf<string>()
  })

  test("keeps the binding of the query", () => {
    expectTypeOf(from(form).pluck("name").map(String).then).toBeUndefined()
    expectTypeOf(schema.form.pluck("name").map(String).then).toBeUndefined()
    expectTypeOf(db.form.pluck("name").map(String).db).not.toBeUndefined()
  })

  describe("methods after it", () => {
    const names = db.form.select("name").map(row => row.name.length)

    test("that keep the fields apply, and keep the result of the callback", async () => {
      expectTypeOf(await names.where({ id: 1 })).toEqualTypeOf<number[]>()
      expectTypeOf(await names.where(columns => columns.id.eq(1))).toEqualTypeOf<number[]>()
      expectTypeOf(await names.orderBy("name", { id: "desc" })).toEqualTypeOf<number[]>()
      expectTypeOf(await names.orderBy(columns => columns.name)).toEqualTypeOf<number[]>()
      expectTypeOf(await names.limit(1).offset(2)).toEqualTypeOf<number[]>()
      expectTypeOf(await names.distinct()).toEqualTypeOf<number[]>()
      expectTypeOf(await names.find(1)).toEqualTypeOf<number>()
      expectTypeOf(await names.findBy({ id: 1 })).toEqualTypeOf<number>()
      expectTypeOf(await names.take()).toEqualTypeOf<number>()
      expectTypeOf(await names.take().optional()).toEqualTypeOf<number | undefined>()
      expectTypeOf(await names.take().required()).toEqualTypeOf<number>()
      expectTypeOf(await names.use(query => query.where({ id: 1 }))).toEqualTypeOf<number[]>()
    })

    test("that keep the fields end the guarantee of a required relation", async () => {
      expectTypeOf(
        await db.field.select(columns => ({
          record: columns.form
            .select("name")
            .map(row => row.name)
            .where({ id: 1 }),
          value: columns.form
            .get("name")
            .map(name => name.length)
            .where({ id: 1 }),
          kept: columns.form.select("name").map(row => row.name),
        })),
      ).toEqualTypeOf<{ record: string | null; value: number | null; kept: string }[]>()
    })

    test("orderBy rejects the fields selected before it, which the result no longer tells", () => {
      // @ts-expect-error The callback of `orderBy` has no selected fields after `map`.
      void names.orderBy((columns, selected) => selected)

      const values = db.form.pluck("name").map(String)
      // @ts-expect-error The callback of `orderBy` has no value after `map`.
      void values.orderBy((_columns, value) => value)
    })

    test("that replace the rows with a value drop it", async () => {
      expectTypeOf(await names.count()).toEqualTypeOf<number>()
      expectTypeOf(await names.exists()).toEqualTypeOf<boolean>()
      expectTypeOf(await names.count("name")).toEqualTypeOf<number>()
      expectTypeOf(await names.max("id")).toEqualTypeOf<number | null>()
      expectTypeOf(
        await names.stringAgg(columns => columns.name, ", ").coalesce(""),
      ).toEqualTypeOf<string>()
      expectTypeOf(await db.form.pluck("name").map(String).count()).toEqualTypeOf<number>()
      expectTypeOf(await names.count().map(count => ({ count }))).toEqualTypeOf<{ count: number }>()
      expectTypeOf(
        await db.form
          .where(columns => columns.fields.map(String).count().expr().gt(1))
          .select(columns => ({
            count: columns.fields.map(String).count(),
          })),
      ).toEqualTypeOf<{ count: number }[]>()

      function countRows<
        S extends SelectQueryState & { readonly aggregate: false },
        Binding extends QueryBinding,
      >(query: SelectQuery<S, Binding>) {
        return query.count()
      }
      const count = countRows(names)
      expectTypeOf<Awaited<typeof count>>().toEqualTypeOf<number>()
    })

    test("that replace the rows with a value reject an aggregate and exists that it converts", () => {
      // @ts-expect-error `count` does not apply after an aggregate.
      void db.form.count().map(String).count()
      // @ts-expect-error `exists` does not apply after an aggregate.
      void db.form.max("id").map(String).exists()
      // @ts-expect-error `max` does not apply after `exists`.
      void db.form.exists().map(String).max("id")
    })

    test("that read, change, or replace the fields reject it", () => {
      // @ts-expect-error `select` does not apply after `map`.
      void names.select("id")
      // @ts-expect-error `clearSelect` does not apply after `map`.
      void names.clearSelect()
      // @ts-expect-error `get` does not apply after `map`.
      void names.get("id")
      // @ts-expect-error `pluck` does not apply after `map`.
      void names.pluck("id")
      // @ts-expect-error `groupBy` does not apply after `map`.
      void names.groupBy("id")
      // @ts-expect-error `coalesce` does not apply after `map`.
      void db.form.pluck("name").map(String).coalesce("a")
      // @ts-expect-error `expr` does not apply after `map`.
      void db.form.find(1).get("name").map(String).expr()
    })
  })
})

describe("transform", () => {
  test("takes the whole result and gives the result of the query", async () => {
    expectTypeOf(
      await db.form.select("id", "name").transform(rows => {
        expectTypeOf(rows).toEqualTypeOf<{ id: number; name: string }[]>()
        return new Map(rows.map(row => [row.id, row.name]))
      }),
    ).toEqualTypeOf<Map<number, string>>()
    expectTypeOf(
      await db.form
        .find(1)
        .get("name")
        .transform(name => name.length),
    ).toEqualTypeOf<number>()
    expectTypeOf(
      await db.form
        .take()
        .select("name")
        .optional()
        .transform(row => {
          expectTypeOf(row).toEqualTypeOf<{ name: string } | undefined>()
          return row?.name ?? null
        }),
    ).toEqualTypeOf<string | null>()
    expectTypeOf(
      await db.form
        .take()
        .select("name")
        .nullable()
        .transform(row => {
          expectTypeOf(row).toEqualTypeOf<{ name: string } | null>()
          return row === null
        }),
    ).toEqualTypeOf<boolean>()
  })

  test("takes the value of an aggregate with a fallback", async () => {
    expectTypeOf(
      await db.field
        .max("id")
        .coalesce(0)
        .transform(position => {
          expectTypeOf(position).toEqualTypeOf<number>()
          return position + 1
        }),
    ).toEqualTypeOf<number>()
  })

  test("takes the result of map and of an earlier transform", async () => {
    expectTypeOf(
      await db.form
        .pluck("name")
        .map(name => name.length > 1)
        .transform(values => {
          expectTypeOf(values).toEqualTypeOf<boolean[]>()
          return values.length
        })
        .transform(count => {
          expectTypeOf(count).toEqualTypeOf<number>()
          return String(count)
        }),
    ).toEqualTypeOf<string>()
    expectTypeOf(
      await db.form
        .take()
        .get("name")
        .optional()
        .map(name => name.length)
        .transform(length => {
          expectTypeOf(length).toEqualTypeOf<number | undefined>()
          return length ?? 0
        }),
    ).toEqualTypeOf<number>()
  })

  test("gives a query that takes no other method, which would change what its callback receives", () => {
    const transformed = db.form.select("id").transform(rows => rows.length)

    // @ts-expect-error `map` does not apply after `transform`.
    void transformed.map
    // @ts-expect-error A query of `transform` has no `where`.
    void transformed.where
    // @ts-expect-error A query of `transform` has no `select`.
    void transformed.select
    // @ts-expect-error A query of `transform` has no `take`.
    void transformed.take
    // @ts-expect-error A query of `transform` has no `orderBy`.
    void transformed.orderBy
    // @ts-expect-error A query of `transform` has no `count`.
    void transformed.count
    // @ts-expect-error A query of `transform` has no `exists`.
    void transformed.exists
    // @ts-expect-error A query of `transform` has no `use`.
    void transformed.use
    // @ts-expect-error A query of `transform` has no `update`.
    void transformed.update
  })

  test("keeps the binding of the query", async () => {
    type Either = TransformedQuery<TransformedQueryState<typeof form, string, never>, QueryBinding>
    const either: Either = from(form).count().transform(String)

    expectTypeOf(from(form).count().transform(String)).toEqualTypeOf<
      TransformedQuery<TransformedQueryState<typeof form, string, never>, "unbound">
    >()
    expectTypeOf(db.form.count().transform(String)).toEqualTypeOf<
      TransformedQuery<TransformedQueryState<typeof form, string, never>, "bound">
    >()
    expectTypeOf(await db.form.count().transform(String)).toEqualTypeOf<string>()
    // @ts-expect-error A query with either binding may execute when awaited.
    await either
  })

  test("is named by TransformedQueryOf in a function generic over the query", () => {
    function countRows<S extends ListQueryState, Binding extends QueryBinding>(
      query: SelectQuery<S, Binding>,
    ): TransformedQueryOf<S, number, Binding> {
      return query.transform(rows => rows.length)
    }

    expectTypeOf(countRows(db.form.select("id"))).toEqualTypeOf(
      db.form.select("id").transform(rows => rows.length),
    )
    expectTypeOf(countRows(from(form).select("id"))).toEqualTypeOf(
      from(form)
        .select("id")
        .transform(rows => rows.length),
    )
  })

  test("reads the result as ResultOf of a query", () => {
    const transformed = db.form.select("id").transform(rows => rows.length)

    expectTypeOf<ResultOf<typeof transformed>>().toEqualTypeOf<number>()
  })
})

describe("synchronous results", () => {
  const mapped = db.form.pluck("name").map(String)

  test("reject a callback that returns a Promise", () => {
    void db.form.pluck("name").map(
      // @ts-expect-error A callback returns its result synchronously.
      async name => name,
    )
    void db.form.pluck("name").transform(
      // @ts-expect-error A callback returns its result synchronously.
      async names => names,
    )
    void db.form.pluck("name").map(
      // @ts-expect-error A callback returns its result synchronously.
      name => (name ? name : Promise.resolve(name)),
    )
    void mapped.map(
      // @ts-expect-error A callback returns its result synchronously.
      async name => name,
    )
    void mapped.transform(
      // @ts-expect-error A callback returns its result synchronously.
      async names => names,
    )
    void mapped
      .transform(names => names)
      .transform(
        // @ts-expect-error A callback returns its result synchronously.
        async names => names,
      )
    void db.form.select(columns => ({
      labels: columns.fields.pluck("label").map(
        // @ts-expect-error A callback returns its result synchronously.
        async label => label,
      ),
    }))
    void db.form
      .insert({ id: 1, name: "a" })
      .get("id")
      .map(
        // @ts-expect-error A callback returns its result synchronously.
        async id => id,
      )
    void db.form
      .find(1)
      .delete()
      .transform(
        // @ts-expect-error A callback returns its result synchronously.
        async count => count,
      )
  })

  test("reject a callback that returns a bound query, which executes when awaited, and take an unbound one", () => {
    void db.form.count().transform(
      // @ts-expect-error A callback returns its result synchronously.
      () => db.form.count(),
    )
    void db.form.count().transform(() => schema.form.count())
  })

  test("take any other result, also of a type that tells nothing", async () => {
    const parse = (text: string): unknown => JSON.parse(text)
    const read = (text: string) => JSON.parse(text)
    const fail = (): never => {
      throw new Error("Failure")
    }

    expectTypeOf(await db.form.pluck("name").map(parse)).toEqualTypeOf<unknown[]>()
    // oxlint-disable-next-line typescript/no-explicit-any -- what `JSON.parse` returns
    expectTypeOf(await db.form.pluck("name").map(read)).toEqualTypeOf<any[]>()
    expectTypeOf(await db.form.count().transform(fail)).toEqualTypeOf<never>()
    expectTypeOf(await db.form.count().transform(() => undefined)).toEqualTypeOf<undefined>()
    expectTypeOf(await db.form.count().map(() => "text")).toEqualTypeOf<string>()
    // oxlint-disable-next-line unicorn/no-thenable -- a member `then` that is not a function does not make the result awaitable
    expectTypeOf(await db.form.count().map(() => ({ then: "text" }))).toEqualTypeOf<{
      then: string
    }>()
  })
})

describe("$execute and $compile of a Db", () => {
  test("give the result of an unbound query", () => {
    const query = schema.form.pluck("name").map(name => name.length)

    expectTypeOf(db.$execute(query)).toEqualTypeOf<Promise<number[]>>()
    expectTypeOf(db.$compile(query)).toEqualTypeOf<ReturnType<typeof db.$compile>>()
    expectTypeOf(db.$execute(query.where({ id: 1 }))).toEqualTypeOf<Promise<number[]>>()
    expectTypeOf(db.$execute(query.transform(values => values.length))).toEqualTypeOf<
      Promise<number>
    >()
  })

  test("reject a query of a table outside the schema", () => {
    const mapped = from(other).pluck("id").map(String)
    const transformed = from(other).pluck("id").transform(String)

    // @ts-expect-error The schema has no table `other`.
    void db.$execute(mapped)
    // @ts-expect-error The schema has no table `other`.
    db.$compile(mapped)
    // @ts-expect-error The schema has no table `other`.
    void db.$execute(transformed)
  })

  test("reject a query of a relation that the schema of the Db lacks", () => {
    const plainDb = bindSchema(defineSchema({ form, field }), database)
    const mapped = schema.form
      .select(columns => ({
        fields: columns.fields.pluck("id"),
      }))
      .map(row => row.fields.length)

    // @ts-expect-error The schema has no relation `form.fields`.
    void plainDb.$execute(mapped)
    // @ts-expect-error The schema has no relation `form.fields`.
    void plainDb.$execute(mapped.transform(values => values.length))
    db.$compile(mapped)
  })
})

describe("nesting", () => {
  test("a field of a selection has the converted result", async () => {
    expectTypeOf(
      await db.form.select(columns => ({
        labels: columns.fields.pluck("label").map(label => label.length),
        joined: columns.fields.pluck("label").transform(labels => labels.join()),
        first: columns.fields
          .take()
          .select("label")
          .optional()
          .map(row => row.label),
        count: columns.fields.count().map(count => count + 1),
      })),
    ).toEqualTypeOf<
      {
        labels: number[]
        joined: string
        first: string | undefined
        count: number
      }[]
    >()
  })

  test("a field of $select, and of the fields that a mutation returns, has the converted result", async () => {
    expectTypeOf(
      await db.$select({
        total: db.form.count().transform(count => String(count)),
      }),
    ).toEqualTypeOf<{ total: string }>()
    expectTypeOf(
      await db.form
        .find(1)
        .update({ name: "name" })
        .select(columns => ({
          labels: columns.fields.pluck("label").map(label => label.length),
        })),
    ).toEqualTypeOf<{ labels: number[] }>()
  })

  test("a nested conversion keeps the relations in the state of the query", () => {
    const plainDb = bindSchema(defineSchema({ form, field }), database)
    const query = schema.form.select(columns => ({
      fields: columns.fields.pluck("id").map(String),
    }))

    // @ts-expect-error The schema has no relation `form.fields`.
    void plainDb.$execute(query)
    db.$compile(query)
  })
})

describe("expressions", () => {
  const value = schema.form.find(1).get("name").map(String)
  const values = schema.form.pluck("name").map(String)
  const transformed = schema.form.find(1).get("name").transform(String)

  test("reject a converted query as an operand", () => {
    void from(form).where(columns =>
      // @ts-expect-error A query of `map` is not an operand.
      columns.name.eq(value),
    )
    void from(form).where(columns =>
      // @ts-expect-error A query of `transform` is not an operand.
      columns.name.eq(transformed),
    )
    void from(form).where(columns =>
      // @ts-expect-error A query of `map` is not a query of values.
      columns.name.in(values),
    )
    void from(form).where(
      // @ts-expect-error A query of `map` is not a condition.
      value,
    )
    void from(form).update({
      // @ts-expect-error A query of `map` is not the value of a column.
      name: value,
    })
    // @ts-expect-error The callback of `get` takes no query of `map`.
    void from(form).get(() => value)
    // @ts-expect-error A sort key takes no query of `map`.
    void from(form).orderBy(() => value)
  })
})

describe("mutations", () => {
  const values = { id: 1, name: "a" }

  test("map what they return, in the rows mode of the changed rows", async () => {
    expectTypeOf(
      await db.form
        .insert(values)
        .select("id", "name")
        .map(row => {
          expectTypeOf(row).toEqualTypeOf<{ id: number; name: string }>()
          return row.name
        }),
    ).toEqualTypeOf<string>()
    expectTypeOf(
      await db.form
        .insertMany([values])
        .select("id")
        .map(row => row.id),
    ).toEqualTypeOf<number[]>()
    expectTypeOf(
      await db.form
        .find(1)
        .optional()
        .update(values)
        .get("id")
        .map(id => {
          expectTypeOf(id).toEqualTypeOf<number>()
          return String(id)
        })
        .map(id => id.length),
    ).toEqualTypeOf<number | undefined>()
    expectTypeOf(
      await db.form
        .where({ id: 1 })
        .delete()
        .pluck("id")
        .map((id, index, ids) => {
          expectTypeOf(index).toEqualTypeOf<number>()
          expectTypeOf(ids).toEqualTypeOf<number[]>()
          return String(id)
        }),
    ).toEqualTypeOf<string[]>()
  })

  test("transform the number of the rows and what they return", async () => {
    expectTypeOf(
      await db.form
        .find(1)
        .update(values)
        .transform(count => {
          expectTypeOf(count).toEqualTypeOf<number>()
          return count > 0
        }),
    ).toEqualTypeOf<boolean>()
    expectTypeOf(
      await db.form
        .find(1)
        .optional()
        .delete()
        .select("id")
        .transform(row => {
          expectTypeOf(row).toEqualTypeOf<{ id: number } | undefined>()
          return row?.id ?? 0
        })
        .transform(id => String(id)),
    ).toEqualTypeOf<string>()
    expectTypeOf(
      await db.form
        .insert(values)
        .get("id")
        .map(String)
        .transform(id => id.length),
    ).toEqualTypeOf<number>()
  })

  test("reject map of the number of the rows, and map after transform", () => {
    const update = db.form.find(1).update(values)
    const deletion = db.form.find(1).delete()
    const transformed = db.form.insert(values).get("id").transform(String)

    // @ts-expect-error `map` needs the fields of the rows.
    void update.map(String)
    // @ts-expect-error `map` needs the fields of the rows.
    void deletion.map(String)
    // @ts-expect-error `map` does not apply after `transform`.
    void transformed.map(String)
  })

  test("reject the methods that change what they return after a conversion", () => {
    const mapped = db.form.insert(values).select("id").map(String)
    const transformed = db.form.insert(values).select("id").transform(String)

    // @ts-expect-error `select` does not apply after `map`.
    void mapped.select("name")
    // @ts-expect-error `get` does not apply after `map`.
    void mapped.get("name")
    // @ts-expect-error `pluck` does not apply after `map`.
    void mapped.pluck("name")
    // @ts-expect-error `select` does not apply after `transform`.
    void transformed.select("name")
    // @ts-expect-error `get` does not apply after `transform`.
    void transformed.get("name")
    // @ts-expect-error `pluck` does not apply after `transform`.
    void transformed.pluck("name")
  })

  test("execute through $execute, which checks the relations they select", () => {
    const plainDb = bindSchema(defineSchema({ form, field }), database)
    const query = schema.form
      .insert(values)
      .select(columns => ({
        fieldIds: columns.fields.pluck("id"),
      }))
      .map(row => row.fieldIds.length)

    expectTypeOf(db.$execute(query)).toEqualTypeOf<Promise<number>>()
    // @ts-expect-error The schema has no relation `form.fields`.
    void plainDb.$execute(query)
  })

  test("nest in no selection", () => {
    const fields = () => ({
      id: schema.form.insert(values).get("id").map(String),
    })

    // @ts-expect-error A selection takes no mutation.
    void from(form).select(fields)
  })

  test("use a callback that returns a mutation", async () => {
    expectTypeOf(
      await db.form.insert(values).use(query => {
        expectTypeOf(query).toEqualTypeOf(db.form.insert(values))
        return query.get("id").map(String)
      }),
    ).toEqualTypeOf<string>()
    const returnTable = () => schema.form
    const insert = db.form.insert(values)

    // @ts-expect-error The callback of `use` returns a mutation.
    void insert.use(returnTable)
  })
})

describe("helpers", () => {
  const values = { id: 1, name: "a" }
  const withSlug = defineHelper(schema.form, query =>
    query.select("id", "name").map(row => {
      expectTypeOf(row.id).toEqualTypeOf<number>()
      expectTypeOf(row.name).toEqualTypeOf<string>()
      return { ...row, slug: row.name.toLowerCase() }
    }),
  )
  const withTitle = defineHelper(schema.form, query =>
    query.select("name").map(row => ({ ...row, title: row.name })),
  )
  type View = { id: number; name: string; slug: string }

  test("select and map on a query of a table, without the marker in their result", async () => {
    expectTypeOf(await db.form.use(withSlug)).toEqualTypeOf<View[]>()
    expectTypeOf(await db.form.find(1).use(withSlug)).toEqualTypeOf<View>()
    expectTypeOf(await db.form.take().optional().use(withSlug)).toEqualTypeOf<View | undefined>()
    expectTypeOf(await withSlug(db.form)).toEqualTypeOf<View[]>()
    expectTypeOf(await db.form.select("id").use(withSlug)).toEqualTypeOf<View[]>()
  })

  test("take a result of any type from map", async () => {
    const toLength = defineHelper(schema.form, query =>
      query.select("name").map(row => row.name.length),
    )
    const toLabels = defineHelper(schema.form, query => query.select("name").map(row => [row.name]))

    expectTypeOf(await db.form.use(toLength)).toEqualTypeOf<number[]>()
    expectTypeOf(await db.form.use(toLabels)).toEqualTypeOf<string[][]>()
    expectTypeOf(await db.form.find(1).use(toLabels)).toEqualTypeOf<string[]>()
  })

  describe("that map the fields selected before them", () => {
    // Fields that the helpers do not select, one of them under a key that they map to another type.
    const forms = db.form.select(columns => ({
      id: columns.id,
      slug: columns.fields.count(),
    }))
    // A selection under keys of a pattern, and fields under one of them.
    const keyMeta = <E>(key: string, value: E): Record<`meta_${string}`, E> => ({
      [`meta_${key}`]: value,
    })
    const metaForms = db.form.select(columns => ({
      id: columns.id,
      meta_id: columns.id,
    }))

    test("keep those that map spreads, replacing the fields that it gives", async () => {
      expectTypeOf(await db.form.select("id").use(withTitle)).toEqualTypeOf<
        { id: number; name: string; title: string }[]
      >()
      const withTextSlug = defineHelper(schema.form, query =>
        query.select("name").map(row => ({ ...row, slug: row.name.toLowerCase() })),
      )
      expectTypeOf(await forms.use(withTextSlug)).toEqualTypeOf<View[]>()
      expectTypeOf(await forms.take().optional().use(withTextSlug)).toEqualTypeOf<
        View | undefined
      >()
    })

    test("keep those that map passes through a function", async () => {
      const addTitle = <T extends { name: string }>(row: T) => ({ ...row, title: row.name })
      const withAdded = defineHelper(schema.form, query => query.select("name").map(addTitle))
      const withAssigned = defineHelper(schema.form, query =>
        query.select("name").map(row => Object.assign(row, { title: row.name })),
      )

      expectTypeOf(await forms.use(withAdded)).toEqualTypeOf<
        { id: number; slug: number; name: string; title: string }[]
      >()
      expectTypeOf(await forms.use(withAssigned)).toEqualTypeOf<
        { id: number; slug: number; name: string; title: string }[]
      >()
    })

    test("drop those that map replaces with another record or value", async () => {
      const toTitle = defineHelper(schema.form, query =>
        query.select("name").map(row => ({ title: row.name })),
      )
      const toKnownFields = defineHelper(schema.form, query =>
        query.select("name").map((row: { name: string }) => ({ ...row, title: row.name })),
      )
      const toName = defineHelper(schema.form, query => query.select("name").map(row => row.name))
      const toLabels = defineHelper(schema.form, query => query.map(() => ["label"]))

      expectTypeOf(await forms.use(toTitle)).toEqualTypeOf<{ title: string }[]>()
      expectTypeOf(await forms.use(toKnownFields)).toEqualTypeOf<
        { name: string; title: string }[]
      >()
      expectTypeOf(await forms.use(toName)).toEqualTypeOf<string[]>()
      expectTypeOf(await forms.use(toLabels)).toEqualTypeOf<string[][]>()
    })

    test("drop those that a selected key of any name may replace", async () => {
      const withKey = defineHelper(schema.form, (query, key: string) =>
        query
          .select(columns => ({
            [key]: columns.name,
          }))
          .map(row => ({ ...row, rank: 1 })),
      )
      const withMeta = defineHelper(schema.form, (query, key: string) =>
        query.select(columns => keyMeta(key, columns.name)).map(row => ({ ...row, rank: 1 })),
      )

      expectTypeOf(await forms.use(withKey, "id")).toEqualTypeOf<{ rank: number }[]>()
      expectTypeOf(await metaForms.use(withMeta, "id")).toEqualTypeOf<
        { id: number; rank: number }[]
      >()
    })

    test("drop those that map converts whatever they are", async () => {
      const toLengths = <T extends object>(row: T) => row as { [K in keyof T]: number }
      const withLengths = defineHelper(schema.form, query => query.select("name").map(toLengths))
      const withNoLengths = defineHelper(schema.form, query => query.map(toLengths))

      expectTypeOf(await forms.use(withLengths)).toEqualTypeOf<{ name: number }[]>()
      expectTypeOf(await forms.use(withNoLengths)).toEqualTypeOf<{}[]>()
    })

    test("drop the one that map removes, also when selected before the helper", async () => {
      const named = db.form.select("id", "name")
      const renamed = defineHelper(schema.form, query =>
        query.select("name").map(({ name, ...row }) => ({ ...row, title: name })),
      )
      const omitName = <T extends { name: string }>(row: T): Omit<T, "name"> => row
      const omitted = defineHelper(schema.form, query =>
        query.select("name").map(row => omitName(row)),
      )

      expectTypeOf(await named.use(renamed)).toEqualTypeOf<{ id: number; title: string }[]>()
      expectTypeOf(await named.use(omitted)).toEqualTypeOf<{ id: number }[]>()
    })

    test("drop the one that a later map removes after an earlier one adds it", async () => {
      const sorted = defineHelper(schema.form, query =>
        query
          .map(row => ({ ...row, slug: "a" }))
          .map(({ slug, ...row }) => ({ ...row, rank: slug.length })),
      )
      const branched = defineHelper(schema.form, query =>
        query
          .map(row => (flag ? { ...row, slug: "a" } : "none"))
          .map(row => {
            if (typeof row === "string") {
              return row
            }
            const { slug: _, ...rest } = row
            return rest
          }),
      )
      const replaced = defineHelper(schema.form, query =>
        query.map(() => ({ slug: "a" })).map(row => ({ ...row, rank: 1 })),
      )
      const added = defineHelper(schema.form, query =>
        query.map(row => ({ ...row, 1: "a" })).map(({ 1: _, ...row }) => row),
      )

      expectTypeOf(await forms.use(sorted)).toEqualTypeOf<{ id: number; rank: number }[]>()
      expectTypeOf(await forms.use(branched)).toEqualTypeOf<("none" | { id: number })[]>()
      expectTypeOf(await forms.use(replaced)).toEqualTypeOf<{ slug: string; rank: number }[]>()
      expectTypeOf(
        await db.form.select(columns => ({ 1: columns.id, 2: columns.id })).use(added),
      ).toEqualTypeOf<{ "2": number }[]>()
    })

    test("drop the one that only some results of an earlier map give", async () => {
      const maybeAdded = defineHelper(schema.form, query =>
        query
          .select("name")
          .map(row => {
            if (flag) {
              return { ...row, slug: row.name }
            }
            return row
          })
          .map(row => ({ ...row, title: row.name })),
      )
      const nested = defineHelper(schema.form, query => query.use(maybeAdded))

      // Without `slug`, the record keeps the one of the query, which types leave out.
      expectTypeOf(await forms.use(maybeAdded)).toEqualTypeOf<
        (
          | { id: number; name: string; slug: string; title: string }
          | { id: number; name: string; title: string }
        )[]
      >()
      expectTypeOf(await forms.use(nested)).toEqualTypeOf(await forms.use(maybeAdded))
    })

    test("give map the type of the helper for a field that it adds under a condition", async () => {
      const mapped = defineHelper(schema.form, query =>
        query
          .map(row => ({ ...row, ...(flag ? { slug: "a" } : undefined) }))
          .map(row => row.slug?.toUpperCase()),
      )
      const selected = defineHelper(schema.form, query =>
        query
          .select(columns => ({
            ...(flag ? { slug: columns.name } : undefined),
          }))
          .map(row => row.slug?.toUpperCase()),
      )

      // A limitation: without the field of the helper, the callback receives the numeric `slug` of the query and fails.
      expectTypeOf(await forms.use(mapped)).toEqualTypeOf<(string | undefined)[]>()
      expectTypeOf(await forms.use(selected)).toEqualTypeOf<(string | undefined)[]>()
    })

    test("drop them where a later map takes the record out of what an earlier one gives", async () => {
      const wrapped = defineHelper(schema.form, query =>
        query
          .map(row => ({
            wrapped: { ...row, slug: "a" },
          }))
          .map(({ wrapped: { slug: _, ...row } }) => row),
      )
      const listed = defineHelper(schema.form, query =>
        query.map(row => [{ ...row, slug: "a" }] as const).map(([{ slug: _, ...row }]) => row),
      )
      const maybeWrapped = defineHelper(schema.form, query =>
        query
          .map(row => (flag ? row : { wrapped: row }))
          .map(row => ("wrapped" in row ? row.wrapped : row)),
      )
      const wrap = defineHelper(schema.form, query =>
        query.select("name").map(row => ({
          wrapped: { ...row, slug: "a" },
        })),
      )
      const unwrapped = defineHelper(schema.form, query =>
        query.use(wrap).map(({ wrapped: { slug: _, ...row } }) => row),
      )

      // The keys do not tell the fields of the record inside, such as `slug`, so types take every field of the query for removed.
      expectTypeOf(await forms.use(wrapped)).toEqualTypeOf<{}[]>()
      expectTypeOf(await forms.use(listed)).toEqualTypeOf<{}[]>()
      expectTypeOf(await forms.use(maybeWrapped)).toEqualTypeOf<{}[]>()
      expectTypeOf(await forms.use(unwrapped)).toEqualTypeOf<{ name: string }[]>()
    })

    test("drop them where map takes a record out of the rows of another query", async () => {
      const wrap = defineHelper(schema.form, query =>
        query.select("name").map(row => ({
          wrapped: row,
        })),
      )
      const nested = defineHelper(schema.form, query =>
        query
          .select(() => ({
            others: from(form).use(wrap),
          }))
          .map(row => row.others[0]!.wrapped),
      )
      const extended = defineHelper(schema.form, query =>
        query
          .select(() => ({
            others: from(form).use(wrap),
          }))
          .map(row => ({ ...row.others[0]!.wrapped, rank: 1 })),
      )
      const branched = defineHelper(schema.form, query =>
        query
          .select(() => ({
            others: from(form).use(wrap),
          }))
          .map(row => (flag ? row.others[0]!.wrapped : "none")),
      )
      const own = defineHelper(schema.form, query =>
        query
          .select(() => ({
            others: query.select("name"),
          }))
          .map(row => row.others[0]!),
      )

      expectTypeOf(await forms.use(nested)).toEqualTypeOf<{ name: string }[]>()
      expectTypeOf(await forms.use(extended)).toEqualTypeOf<{ name: string; rank: number }[]>()
      expectTypeOf(await forms.use(branched)).toEqualTypeOf<("none" | { name: string })[]>()
      // The nested query is the one the helper is applied to, whose fields types leave out.
      expectTypeOf(await forms.use(own)).toEqualTypeOf<{ name: string }[]>()
    })

    test("drop them also where the record of another query has the same keys as that of the helper, unless it is in a Map", async () => {
      const wrap = defineHelper(schema.form, query =>
        query
          .select("name")
          .select(() => ({
            others: from(other).select("id"),
          }))
          .map(row => ({ wrapped: row, byName: new Map([[row.name, row]]) })),
      )
      const nested = defineHelper(schema.form, query =>
        query
          .select("name")
          .select(() => ({
            others: from(form).use(wrap),
          }))
          .map(row => row.others[0]!.wrapped),
      )
      const fromMap = defineHelper(schema.form, query =>
        query
          .select("name")
          .select(() => ({
            others: from(form).use(wrap),
          }))
          .map(row => row.others[0]!.byName.get("a")!),
      )

      expectTypeOf(await forms.use(nested)).toEqualTypeOf<
        { name: string; others: { id: number }[] }[]
      >()
      // A limitation: types keep the marker in a `Map`, so they take the record for that of the helper, which has `id` and `slug` of the query.
      expectTypeOf(await forms.use(fromMap)).toEqualTypeOf<
        { id: number; slug: number; name: string; others: { id: number }[] }[]
      >()
    })

    test("make optional the one that map may remove", async () => {
      const maybeHidden = defineHelper(schema.form, query =>
        query.select("name").map(({ name, ...row }) => ({ ...row, ...(flag ? { name } : {}) })),
      )
      const maybeReplaced = defineHelper(schema.form, query =>
        query
          .map(row => ({ ...row, ...(flag ? { slug: "a" } : {}) }))
          .map(row => ({ ...row, rank: 1 })),
      )
      const nested = defineHelper(schema.form, query => query.use(maybeHidden))

      expectTypeOf(await db.form.select("id", "name").use(maybeHidden)).toEqualTypeOf<
        { id: number; name?: string }[]
      >()
      expectTypeOf(await db.form.select("id", "name").use(nested)).toEqualTypeOf<
        { id: number; name?: string }[]
      >()
      // The record keeps `slug` of the query where the earlier `map` does not give it.
      expectTypeOf(await forms.use(maybeReplaced)).toEqualTypeOf<
        { id: number; slug?: string | number; rank: number }[]
      >()
    })

    test("make optional the one that map may replace where the helper knows every key", async () => {
      const withKey = defineHelper(schema.form, (query, key: string) =>
        query
          .select(columns => ({
            [key]: columns.name,
          }))
          .map(row => ({ ...row, ...(flag ? { slug: "a" } : {}) })),
      )
      const withMeta = defineHelper(schema.form, (query, key: string) =>
        query
          .select(columns => keyMeta(key, columns.name))
          .map(row => ({ ...row, ...(flag ? { meta_id: "a" } : {}) })),
      )
      const unwrapped = defineHelper(schema.form, query =>
        query
          .map(row => ({
            wrapped: row,
          }))
          .map(({ wrapped }) => ({ ...wrapped, ...(flag ? { slug: "a" } : {}) })),
      )

      // The record keeps the field of the query where `map` does not give it.
      expectTypeOf(await forms.use(withKey, "id")).toEqualTypeOf<{ slug?: string | number }[]>()
      expectTypeOf(await metaForms.use(withMeta, "id")).toEqualTypeOf<
        { id: number; meta_id?: string | number }[]
      >()
      expectTypeOf(await forms.use(unwrapped)).toEqualTypeOf<{ slug?: string | number }[]>()
    })

    test("keep those of a branch that spreads them, with the fields that it adds", async () => {
      const toEither = defineHelper(schema.form, query =>
        query.select("name").map(row => (flag ? { ...row, slug: row.name } : null)),
      )
      const onlyInOne = defineHelper(schema.form, query =>
        query.select("name").map(row => {
          if (flag) {
            return { ...row, slug: row.name }
          }
          return row
        }),
      )
      const maybeAdded = defineHelper(schema.form, query =>
        query.select("name").map(row => ({ ...row, ...(flag ? { title: row.name } : {}) })),
      )
      const maybeReplaced = defineHelper(schema.form, query =>
        query.select("name").map(row => ({ ...row, ...(flag ? { slug: row.name } : {}) })),
      )
      const maybeSpread = defineHelper(schema.form, query =>
        query.select("name").map(row => ({ ...(flag && row), title: "a" })),
      )

      expectTypeOf(await forms.use(toEither)).toEqualTypeOf<(View | null)[]>()
      expectTypeOf(await forms.use(onlyInOne)).toEqualTypeOf<
        (View | { id: number; slug: number; name: string })[]
      >()
      expectTypeOf(await forms.use(maybeAdded)).toEqualTypeOf<
        { id: number; slug: number; name: string; title?: string }[]
      >()
      expectTypeOf(await forms.use(maybeReplaced)).toEqualTypeOf<
        { id: number; name: string; slug: string | number | undefined }[]
      >()
      // The record may have none of them.
      expectTypeOf(await forms.use(maybeSpread)).toEqualTypeOf<{ name?: string; title: string }[]>()
    })

    test("keep them in each branch of the helper", async () => {
      const maybeSlug = defineHelper(schema.form, (query, slug: boolean) => {
        const named = query.select("name")
        return slug
          ? named.map(row => ({ ...row, slug: row.name }))
          : named.map(row => ({ ...row }))
      })

      expectTypeOf(await forms.use(maybeSlug, flag)).toEqualTypeOf<
        View[] | { id: number; slug: number; name: string }[]
      >()
    })

    test("keep them through another helper", async () => {
      const renamed = defineHelper(schema.form, query =>
        query.select("name").map(({ name, ...row }) => ({ ...row, title: name })),
      )
      const inner = defineHelper(schema.form, query => query.select("id").use(renamed))
      const mapped = defineHelper(schema.form, query =>
        query.use(renamed).map(({ title, ...row }) => ({ ...row, rank: title.length })),
      )
      const named = db.form.select(columns => ({
        name: columns.name,
        title: columns.id,
        slug: columns.id,
      }))

      expectTypeOf(await named.use(inner)).toEqualTypeOf<
        { id: number; title: string; slug: number }[]
      >()
      expectTypeOf(await named.use(mapped)).toEqualTypeOf<{ slug: number; rank: number }[]>()
    })

    test("keep any of the selection of the query or of what map gives", async () => {
      // oxlint-disable-next-line typescript/no-explicit-any -- a selection of any fields
      const anyFields = db.form.select((): any => ({}))
      const toAny = defineHelper(schema.form, query =>
        // oxlint-disable-next-line typescript/no-explicit-any -- a conversion to any type
        query.select("name").map((row): any => row),
      )

      expectTypeOf((await anyFields.use(withTitle))[0]?.other).toBeAny()
      // oxlint-disable-next-line typescript/no-explicit-any -- a conversion to any type
      expectTypeOf(await forms.use(toAny)).toEqualTypeOf<any[]>()
    })

    test("leave them out of ResultOf of the helper", () => {
      expectTypeOf<ResultOf<typeof withTitle>>().toEqualTypeOf<{ name: string; title: string }>()
    })
  })

  describe("whose map nests the record that it receives", () => {
    const withForm = defineHelper(schema.form, query =>
      query.select("name").map(row => ({ form: row })),
    )

    test("give it without the marker in objects, arrays, and tuples", async () => {
      const nested = defineHelper(schema.form, query =>
        query.select("name").map(row => ({
          object: { record: row },
          array: [{ ...row, rank: 1 }],
          tuple: [row, 1 as unknown] as const,
          maybe: flag ? row : null,
          ...(flag ? { optional: row } : {}),
        })),
      )
      const spread = defineHelper(schema.form, query =>
        query.select("name").map(row => ({ ...row, copy: row })),
      )
      const listed = defineHelper(schema.form, query => query.select("name").map(row => [row]))
      const branched = defineHelper(schema.form, query =>
        query.select("name").map(row => (flag ? { form: row } : row)),
      )
      const selected = db.form.select("id")

      expectTypeOf(await selected.use(nested)).toEqualTypeOf<
        {
          object: { record: { name: string } }
          array: { rank: number; name: string }[]
          tuple: readonly [{ name: string }, unknown]
          maybe: { name: string } | null
          optional?: { name: string }
        }[]
      >()
      expectTypeOf(await selected.use(spread)).toEqualTypeOf<
        { id: number; name: string; copy: { name: string } }[]
      >()
      expectTypeOf(await selected.use(listed)).toEqualTypeOf<{ name: string }[][]>()
      expectTypeOf(await selected.use(branched)).toEqualTypeOf<
        ({ form: { name: string } } | { id: number; name: string })[]
      >()
      expectTypeOf(await db.form.insert(values).use(withForm)).toEqualTypeOf<{
        form: { name: string }
      }>()
      // oxlint-disable-next-line typescript/no-explicit-any -- a selection of any fields
      const anyFields = db.form.select((): any => ({}))
      expectTypeOf(await anyFields.use(withForm)).toEqualTypeOf<{ form: { name: string } }[]>()
    })

    test("give an optional field of it the type of the field of the query too", async () => {
      const selected = db.form.select(columns => ({
        id: columns.id,
        slug: columns.id,
      }))
      const maybeSlug = defineHelper(schema.form, query =>
        query.select("name").map(row => ({
          form: { ...row, ...(flag ? { slug: "a", title: "a" } : {}) },
        })),
      )
      const withKey = defineHelper(schema.form, (query, key: string) =>
        query
          .select(columns => ({
            [key]: columns.name,
          }))
          .map(row => ({ form: row })),
      )
      const outer = defineHelper(schema.form, query =>
        query
          .select(columns => ({
            slug: columns.id,
          }))
          .use(maybeSlug),
      )

      expectTypeOf(await selected.use(maybeSlug)).toEqualTypeOf<
        { form: { name: string; slug?: string | number; title?: string } }[]
      >()
      expectTypeOf(await selected.use(withKey, "id")).toEqualTypeOf<
        { form: { [key: string]: string | number | undefined } }[]
      >()
      expectTypeOf(await db.form.use(outer)).toEqualTypeOf<
        { form: { name: string; slug?: string | number; title?: string } }[]
      >()
    })

    test("leave values of other types as they are", async () => {
      type Json = string | number | boolean | null | Json[] | { [key: string]: Json }
      class Box<T> {
        readonly #value: T
        constructor(value: T) {
          this.#value = value
        }
        read() {
          return this.#value
        }
      }
      class Rows<T> extends Array<T> {
        readonly #rank = 1
        rank() {
          return this.#rank
        }
      }
      interface Listed {
        readonly items: Json
        readonly next: Listed | null
      }
      const nested = defineHelper(schema.form, query =>
        query.select("name").map(row => ({
          form: row,
          box: new Box(1),
          date: new Date(0),
          json: {} as Json,
          listed: {} as Listed,
          // oxlint-disable-next-line typescript/no-explicit-any -- a value of any type
          any: {} as any,
          read: (id: string) => id,
        })),
      )

      expectTypeOf(await db.form.use(nested)).toEqualTypeOf<
        {
          form: { name: string }
          box: Box<number>
          date: Date
          json: Json
          listed: Listed
          // oxlint-disable-next-line typescript/no-explicit-any -- a value of any type
          any: any
          read: (id: string) => string
        }[]
      >()

      const holding = defineHelper(schema.form, query =>
        query.select("name").map(row => ({
          box: new Box(row),
          rows: new Rows(row),
          assigned: Object.assign(new Box(1), row),
        })),
      )
      const [held] = await db.form.use(holding)
      expectTypeOf(held!.box).toExtend<Box<{ name: string }>>()
      expectTypeOf(held!.rows).toExtend<Rows<{ name: string }>>()
      expectTypeOf(held!.assigned).toExtend<Box<number> & { name: string }>()
    })

    test("keep it for a later map of another helper", async () => {
      const unwrapped = defineHelper(schema.form, query =>
        query.use(withForm).map(row => ({ ...row.form, ...(flag ? { id: "a" } : {}) })),
      )
      const rewrapped = defineHelper(schema.form, query =>
        query.use(withForm).map(row => ({ wrapped: row })),
      )

      // The record keeps `id` of the query where the helper does not give it.
      expectTypeOf(await db.form.select("id").use(unwrapped)).toEqualTypeOf<
        { name: string; id?: string | number }[]
      >()
      expectTypeOf(await db.form.select("id").use(rewrapped)).toEqualTypeOf<
        { wrapped: { form: { name: string } } }[]
      >()
    })

    test("give it without the marker in ResultOf of the helper", () => {
      expectTypeOf<ResultOf<typeof withForm>>().toEqualTypeOf<{ form: { name: string } }>()
    })
  })

  test("take the methods that keep the fields after them", async () => {
    expectTypeOf(await db.form.use(withSlug).where({ id: 1 }).orderBy("name")).toEqualTypeOf<
      View[]
    >()
    expectTypeOf(await db.form.use(withSlug).find(1)).toEqualTypeOf<View>()
    expectTypeOf(await db.form.use(withSlug).take().optional()).toEqualTypeOf<View | undefined>()
    // @ts-expect-error The callback of `orderBy` has no selected fields after `map`.
    void db.form.use(withSlug).orderBy((columns, selected) => selected)
    // @ts-expect-error `select` does not apply after `map`.
    void db.form.use(withSlug).select("id")
  })

  test("take the methods that replace the rows with a value after them, but not in their callback", async () => {
    expectTypeOf(await db.form.use(withSlug).count()).toEqualTypeOf<number>()
    expectTypeOf(await db.form.use(withSlug).where({ id: 1 }).exists()).toEqualTypeOf<boolean>()
    // @ts-expect-error A helper cannot return an aggregate query.
    defineHelper(schema.form, query => query.map(String).count())
  })

  test("that filter apply after map, and those that select or map do not", async () => {
    const withFilter = defineHelper(schema.form, query => query.where({ id: 1 }))
    const withName = defineHelper(schema.form, query => query.select("name"))

    expectTypeOf(await db.form.use(withSlug).use(withFilter)).toEqualTypeOf<View[]>()
    // @ts-expect-error A helper cannot select fields on a query that `map` converts.
    void db.form.use(withSlug).use(withName)
    // @ts-expect-error A helper cannot map a query that `map` converts.
    void db.form.use(withSlug).use(withSlug)
  })

  test("that map reject a query of values, whose fields they would read", () => {
    // @ts-expect-error A helper cannot map a query of values.
    void db.form.pluck("id").use(withSlug)
    // @ts-expect-error A helper cannot map the value of an aggregate.
    void db.form.count().use(withSlug)
  })

  test("reject a callback that maps a value, or that transforms", () => {
    // @ts-expect-error A helper can only map records.
    defineHelper(schema.form, query => query.pluck("id").map(String))
    // @ts-expect-error A helper cannot map the value of an aggregate.
    defineHelper(schema.form, query => query.count().map(String))
    // @ts-expect-error A helper returns a query of a table, whose effect it reads.
    defineHelper(schema.form, query => query.select("id").transform(rows => rows.length))
    void from(form).use(
      // @ts-expect-error A callback of `use` returns a query of a table.
      query => query.select("id").transform(rows => rows.length),
    )
  })

  test("keep nesting a converted query in the fields they select", async () => {
    const withLabels = defineHelper(schema.form, query =>
      query.select(columns => ({
        labels: columns.fields.pluck("label").map(label => label.length),
      })),
    )

    expectTypeOf(await db.form.use(withLabels)).toEqualTypeOf<{ labels: number[] }[]>()
  })

  describe("on a mutation", () => {
    test("select and map what it returns, in the rows mode of the changed rows", async () => {
      expectTypeOf(await db.form.insert(values).use(withSlug)).toEqualTypeOf<View>()
      expectTypeOf(await db.form.insertMany([values]).use(withSlug)).toEqualTypeOf<View[]>()
      expectTypeOf(await db.form.find(1).update(values).use(withSlug)).toEqualTypeOf<View>()
      expectTypeOf(await db.form.find(1).optional().delete().use(withSlug)).toEqualTypeOf<
        View | undefined
      >()
      expectTypeOf(await db.form.where({ id: 1 }).delete().use(withSlug)).toEqualTypeOf<View[]>()
    })

    test("keep the fields selected before them that map spreads", async () => {
      const renamed = defineHelper(schema.form, query =>
        query.select("name").map(({ name, ...row }) => ({ ...row, title: name })),
      )
      const insert = db.form.insert(values)

      expectTypeOf(await insert.select("id").use(withTitle)).toEqualTypeOf<{
        id: number
        name: string
        title: string
      }>()
      expectTypeOf(await insert.select("id", "name").use(renamed)).toEqualTypeOf<{
        id: number
        title: string
      }>()
      expectTypeOf(await insert.use(withTitle)).toEqualTypeOf<{ name: string; title: string }>()
    })

    test("reject one that selects or maps after a conversion", () => {
      const withName = defineHelper(schema.form, query => query.select("name"))
      const mapped = db.form.insert(values).select("id").map(String)
      const transformed = db.form.insert(values).transform(String)

      // @ts-expect-error A helper cannot select fields after `map`.
      void mapped.use(withName)
      // @ts-expect-error A helper cannot map after `map`.
      void mapped.use(withSlug)
      // @ts-expect-error A helper cannot select fields after `transform`.
      void transformed.use(withName)
    })

    test("keep the binding of the mutation", () => {
      expectTypeOf(schema.form.insert(values).use(withSlug).then).toBeUndefined()
    })
  })
})
