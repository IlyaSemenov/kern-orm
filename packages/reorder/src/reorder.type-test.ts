import { describe, expectTypeOf, test } from "bun:test"

import { createRecordingDriver } from "@kern-orm/test-harness/recording-driver"
import {
  bindSchema,
  createDatabase,
  declareTable,
  defineSchema,
  defineType,
  equalityOperators,
  sql,
} from "kern-orm"
import * as t from "kern-orm/types"

import type { ReorderOptions } from "./options"
import { reorder } from "./reorder"

const task = declareTable("task", {
  id: t.uuid.primaryKey(),
  columnId: t.uuid,
  position: t.integer,
  rank: t.bigint,
  priority: t.smallint,
  weight: t.real,
  score: t.numeric,
  pinned: t.integer.nullable(),
  title: t.text,
})

const membership = declareTable(
  "membership",
  {
    userId: t.uuid,
    groupId: t.uuid,
    position: t.integer,
  },
  { primaryKey: ["userId", "groupId"] },
)

const item = declareTable("item", {
  id: t.integer.primaryKey(),
  position: t.integer,
})

const note = declareTable("note", {
  position: t.integer,
})

const ticket = declareTable("ticket", {
  id: defineType({ sqlType: "uuid" }).primaryKey(),
  position: t.integer,
})

const pass = declareTable("pass", {
  id: defineType({ sqlType: "uuid" }).withOperators({ eq: equalityOperators.eq }).primaryKey(),
  position: t.integer,
})

const card = declareTable("card", {
  id: defineType({ sqlType: "uuid" }).withOperators(equalityOperators).primaryKey(),
  position: t.integer,
})

const document = declareTable("document", {
  id: t.jsonb.primaryKey(),
  position: t.integer,
})

const schema = defineSchema({
  task,
  membership,
  item,
  note,
  ticket,
  pass,
  card,
  document,
})
const db = bindSchema(schema, createDatabase({ driver: createRecordingDriver().driver }))

declare const columnId: string
declare const taskId: string

describe("reorder", () => {
  test("orders by a column of integers that is not nullable and not in the primary key", () => {
    void reorder(db.task.where({ columnId }), { id: taskId, column: "position", index: 0 })
    void reorder(db.task.where({ columnId }), { id: taskId, column: "rank", index: 0 })
  })

  test("rejects a column of another type, a nullable one, and a column of the primary key", () => {
    // @ts-expect-error -- floating-point numbers are not integers
    void reorder(db.task.where({ columnId }), { id: taskId, column: "weight", index: 0 })
    // @ts-expect-error -- numeric decodes to strings
    void reorder(db.task.where({ columnId }), { id: taskId, column: "score", index: 0 })
    // @ts-expect-error -- a nullable column
    void reorder(db.task.where({ columnId }), { id: taskId, column: "pinned", index: 0 })
    // @ts-expect-error -- text
    void reorder(db.task.where({ columnId }), { id: taskId, column: "title", index: 0 })
    // @ts-expect-error -- the primary key
    void reorder(db.item.all(), { id: 1, column: "id", index: 0 })
    // @ts-expect-error -- a key that is not a column
    void reorder(db.task.where({ columnId }), { id: taskId, column: "missing", index: 0 })
  })

  test("takes the value of the primary key of one column", () => {
    void reorder(db.item.all(), { id: 1, column: "position", index: 0 })
    // @ts-expect-error -- a value of another type
    void reorder(db.item.all(), { id: "1", column: "position", index: 0 })
    // @ts-expect-error -- a primary key of several columns
    void reorder(db.membership.all(), { id: "1", column: "position", index: 0 })
    // @ts-expect-error -- no primary key
    void reorder(db.note.all(), { id: 1, column: "position", index: 0 })
    // @ts-expect-error -- a primary key whose type has no equality operators
    void reorder(db.ticket.all(), { id: "1", column: "position", index: 0 })
    // @ts-expect-error -- a primary key whose type has `eq` alone
    void reorder(db.pass.all(), { id: "1", column: "position", index: 0 })
    void reorder(db.card.all(), { id: "1", column: "position", index: 0 })
  })

  test("takes a value of the key rather than an expression, which could choose another record in each statement", () => {
    // @ts-expect-error -- a SQL fragment
    void reorder(db.item.all(), { id: sql`1`, column: "position", index: 0 })
    // @ts-expect-error -- a query of one value
    void reorder(db.item.all(), { id: db.item.find(1).get("id"), column: "position", index: 0 })
    // The input of `jsonb`, any object, also takes SQL fragments and queries, which types do not tell from a value.
    const options: ReorderOptions<typeof document, "position"> = {
      id: { key: 1 },
      column: "position",
      index: 0,
    }
    void reorder(db.document.all(), options)
  })

  test("takes a non-empty group of comparable column values outside the primary key and sort column", () => {
    const move = { id: taskId, column: "position", index: 0 } as const
    void reorder(db.task.all(), { ...move, group: { columnId, pinned: null } })
    void reorder(db.task.all(), { ...move, group: { priority: 1 } })
    // @ts-expect-error -- empty group
    void reorder(db.task.all(), { ...move, group: {} })
    // @ts-expect-error -- unknown column
    void reorder(db.task.all(), { ...move, group: { columnId, missing: 1 } })
    // @ts-expect-error -- wrong input type
    void reorder(db.task.all(), { ...move, group: { columnId: 1 } })
    // @ts-expect-error -- missing value
    void reorder(db.task.all(), { ...move, group: { columnId: undefined } })
    // @ts-expect-error -- primary key
    void reorder(db.task.all(), { ...move, group: { id: taskId } })
    const group = { columnId, position: 2 }
    // @ts-expect-error -- sort column, also through a variable
    void reorder(db.task.all(), { ...move, group })
    // @ts-expect-error -- SQL fragment
    void reorder(db.task.all(), { ...move, group: { columnId: sql`1` } })
    // @ts-expect-error -- subquery
    void reorder(db.task.all(), { ...move, group: { columnId: db.task.get("columnId") } })
  })

  test("takes exactly one destination of index, after, and before", () => {
    void reorder(db.task.where({ columnId }), { id: taskId, column: "position", after: taskId })
    void reorder(db.task.where({ columnId }), { id: taskId, column: "position", after: null })
    void reorder(db.task.where({ columnId }), { id: taskId, column: "position", before: taskId })
    void reorder(db.task.where({ columnId }), { id: taskId, column: "position", before: null })
    // @ts-expect-error -- index and after
    void reorder(db.task.where({ columnId }), {
      id: taskId,
      column: "position",
      index: 0,
      after: taskId,
    })
    // @ts-expect-error -- after and before
    void reorder(db.task.where({ columnId }), {
      id: taskId,
      column: "position",
      after: null,
      before: null,
    })
    // @ts-expect-error -- no destination
    void reorder(db.task.where({ columnId }), { id: taskId, column: "position" })
  })

  test("takes the value of the primary key in after and before", () => {
    void reorder(db.item.all(), { id: 1, column: "position", after: 2 })
    // @ts-expect-error -- a value of another type
    void reorder(db.item.all(), { id: 1, column: "position", after: "2" })
    // @ts-expect-error -- a SQL fragment
    void reorder(db.item.all(), { id: 1, column: "position", before: sql`2` })
  })

  test("takes values that fit every table chosen by a condition", () => {
    const booleanGroup = declareTable("boolean_group", {
      id: t.integer.primaryKey(),
      groupId: t.boolean,
      position: t.integer,
    })
    const textGroup = declareTable("text_group", {
      code: t.integer.primaryKey(),
      id: t.text,
      groupId: t.text,
      position: t.integer,
    })
    const flag = Math.random() > 0.5
    const database = createDatabase({ driver: createRecordingDriver().driver })
    const { chosen } = bindSchema(
      defineSchema({ chosen: flag ? booleanGroup : textGroup }),
      database,
    )
    const { mixed } = bindSchema(defineSchema({ mixed: flag ? booleanGroup : task }), database)

    void reorder(chosen.all(), { id: 1, column: "position", after: 2 })
    // @ts-expect-error A value of the column of only one table.
    void reorder(chosen.all(), { id: 1, column: "position", index: 0, group: { groupId: "no" } })
    // @ts-expect-error A value of the key of only one table.
    void reorder(mixed.all(), { id: "task-id", column: "position", index: 0 })

    const keyless = declareTable("keyless", {
      position: t.integer,
    })
    const { either } = bindSchema(defineSchema({ either: flag ? booleanGroup : keyless }), database)
    // @ts-expect-error One of the tables has no primary key.
    void reorder(either.all(), { id: 1, column: "position", after: 2 })
  })

  test("takes a query of many records", () => {
    // @ts-expect-error -- a query of one record
    void reorder(db.item.find(1), { id: 1, column: "position", index: 0 })
    // @ts-expect-error -- a query of values
    void reorder(db.item.all().pluck("id"), { id: 1, column: "position", index: 0 })
  })

  test("takes a query of a Db rather than of a schema", () => {
    // @ts-expect-error -- an unbound query
    void reorder(schema.task.where({ columnId }), { id: taskId, column: "position", index: 0 })
  })

  test("resolves to nothing", () => {
    expectTypeOf(
      reorder(db.task.where({ columnId }), { id: taskId, column: "position", index: 0 }),
    ).toEqualTypeOf<Promise<void>>()
  })
})
