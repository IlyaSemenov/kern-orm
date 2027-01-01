import { describe, expect, it } from "bun:test"

import { getThrownError } from "@kern-orm/test-harness/errors"
import { createRecordingDriver } from "@kern-orm/test-harness/recording-driver"
import { createDatabase } from "kern-db"

import { bindSchema } from "../execution/db"
import { sql } from "../expression/sql"
import { defineSchema } from "../schema/schema"
import { declareTable } from "../table/table"
import * as t from "../types"

import type { ColumnRefs } from "./column-refs"
import { noContext } from "./column-refs"
import { mergeProjections, projectValue } from "./projections"
import { from } from "./select"

const post = declareTable("post", {
  id: t.uuid,
  title: t.text,
  createdAt: t.timestamptz.columnName("created_at"),
})
const source = from(post).node.from

type PostColumns = ColumnRefs<typeof post>

describe("mergeProjections", () => {
  it("projects columns under their keys with the types of the columns", () => {
    expect(mergeProjections([], source, ["id", "createdAt"], noContext)).toEqual([
      { key: "id", expression: { kind: "column", source, key: "id" }, type: t.uuid },
      {
        key: "createdAt",
        expression: { kind: "column", source, key: "createdAt" },
        type: t.timestamptz,
      },
    ])
  })

  it("projects all columns with *", () => {
    expect(
      mergeProjections([], source, ["*"], noContext).map(projection => projection.key),
    ).toEqual(["id", "title", "createdAt"])
  })

  it("projects expressions under their keys with the types of the expressions", () => {
    const projections = mergeProjections(
      [],
      source,
      [
        (columns: PostColumns) => ({
          title: columns.title,
          heading: columns.title,
          isDraft: columns.title.ilike("draft%"),
          upper: sql(t.text)`upper(${columns.title})`,
        }),
      ],
      noContext,
    )

    expect(projections).toMatchObject([
      { key: "title", type: t.text },
      { key: "heading", type: t.text },
      { key: "isDraft", type: t.boolean },
      { key: "upper", type: t.text },
    ])
  })

  it("selects the rows of a query under its key with the Db it is bound to", () => {
    const comments = from(post).pluck("title")
    const db = bindSchema(
      defineSchema({ post }),
      createDatabase({ driver: createRecordingDriver().driver }),
    )

    expect(
      mergeProjections(
        [],
        source,
        [
          () => ({
            comments,
            posts: db.post,
          }),
        ],
        noContext,
      ),
    ).toEqual([
      { key: "comments", query: comments.node, db: undefined },
      { key: "posts", query: db.post.node, db },
    ])
  })

  it("appends to the given projections without changing them", () => {
    const given = mergeProjections([], source, ["id"], noContext)

    expect(
      mergeProjections(given, source, ["title"], noContext).map(projection => projection.key),
    ).toEqual(["id", "title"])
    expect(given.map(projection => projection.key)).toEqual(["id"])
  })

  it("selects a repeated column once, within a call and across calls", () => {
    const given = mergeProjections([], source, ["id"], noContext)

    expect(mergeProjections([], source, ["id", "id"], noContext)).toEqual(given)
    expect(mergeProjections(given, source, ["id"], noContext)).toEqual(given)
  })

  it("replaces an expression and its type without moving the field or changing the input", () => {
    const given = mergeProjections([], source, ["id", "title"], noContext)
    const selected = mergeProjections(
      given,
      source,
      [
        (columns: PostColumns) => ({
          id: sql(t.integer)`1`,
          heading: columns.title,
        }),
      ],
      noContext,
    )

    expect(selected).toMatchObject([
      { key: "id", type: t.integer },
      { key: "title", type: t.text },
      { key: "heading", type: t.text },
    ])
    expect(selected[1]).toBe(given[1])
    expect(given[0]).toEqual({
      key: "id",
      expression: { kind: "column", source, key: "id" },
      type: t.uuid,
    })
    expect(given).toHaveLength(2)
  })

  it("replaces aliases under column keys with * and keeps other aliases", () => {
    const given = mergeProjections(
      [],
      source,
      [
        (columns: PostColumns) => ({
          id: columns.title,
          heading: columns.title,
        }),
      ],
      noContext,
    )
    const selected = mergeProjections(given, source, ["*"], noContext)

    expect(selected.map(projection => projection.key)).toEqual([
      "id",
      "heading",
      "title",
      "createdAt",
    ])
    expect(selected[0]).toEqual({
      key: "id",
      expression: { kind: "column", source, key: "id" },
      type: t.uuid,
    })
    expect(selected[1]).toBe(given[1])
  })

  it("replaces numeric and string spellings of the same key", () => {
    const given = mergeProjections(
      [],
      source,
      [
        (columns: PostColumns) => ({
          0: columns.id,
        }),
      ],
      noContext,
    )
    const selected = mergeProjections(
      given,
      source,
      [
        () => ({
          "0": sql(t.integer)`1`,
        }),
      ],
      noContext,
    )

    expect(selected).toHaveLength(1)
    expect(selected[0]).toMatchObject({ key: "0", type: t.integer })
  })

  it("projects the columns of keys or * and then the fields of a callback after them", () => {
    const callback = (columns: PostColumns) => ({
      title: columns.createdAt,
      heading: columns.title,
    })

    for (const keys of [["id", "title"], ["*"]]) {
      const given = mergeProjections([], source, keys, noContext)
      expect(mergeProjections([], source, [...keys, callback], noContext)).toEqual(
        mergeProjections(given, source, [callback], noContext),
      )
    }
  })

  it("selects all columns with * at any place, keeping the places of the keys before it", () => {
    const all = mergeProjections([], source, ["*"], noContext)
    const title = mergeProjections([], source, ["title"], noContext)

    expect(mergeProjections([], source, ["title", "*"], noContext)).toEqual([
      ...title,
      ...all.filter(field => field.key !== "title"),
    ])
    expect(mergeProjections([], source, ["*", "title", "*"], noContext)).toEqual(all)
  })

  it("selects all columns with * over a query with a field of this key", () => {
    const rows = from(
      from(post).select("id", "title", columns => ({
        "*": columns.title,
      })),
    )

    expect(
      mergeProjections([], rows.node.from, ["title", "*"], noContext).map(field => field.key),
    ).toEqual(["title", "id", "*"])
  })

  it("rejects a callback before another argument", () => {
    const callback = (columns: PostColumns) => ({
      heading: columns.title,
    })

    for (const args of [
      [callback, "id"],
      ["id", callback, callback],
    ]) {
      expect(getThrownError(() => mergeProjections([], source, args, noContext))).toEqual(
        new TypeError("The callback of select must be its last argument"),
      )
    }
  })

  it("keeps a field absent from the callback result", () => {
    const given = mergeProjections([], source, ["id"], noContext)

    expect(mergeProjections(given, source, [() => ({})], noContext)).toEqual(given)
  })

  it("rejects a key that a record cannot have", () => {
    expect(() =>
      mergeProjections(
        [],
        source,
        [
          (columns: PostColumns) => ({
            ["__proto__"]: columns.id,
          }),
        ],
        noContext,
      ),
    ).toThrow('Field "__proto__" cannot be selected')
    expect(() =>
      mergeProjections(
        [],
        source,
        [
          (columns: PostColumns) => ({
            [Symbol("id")]: columns.id,
          }),
        ],
        noContext,
      ),
    ).toThrow("A selected field must have a string key")
  })

  it("rejects an unknown column and a field that is neither an expression nor a query", () => {
    expect(() => mergeProjections([], source, ["missing"], noContext)).toThrow(
      'Unknown column "missing" of table "post"',
    )
    expect(() =>
      mergeProjections(
        [],
        source,
        [
          () => ({
            id: "id",
          }),
        ],
        noContext,
      ),
    ).toThrow('Selected field "id" must be an expression, a query, or a fixed field')
  })

  it("rejects an expression without a type", () => {
    expect(() =>
      mergeProjections(
        [],
        source,
        [
          () => ({
            length: sql`length(title)`,
          }),
        ],
        noContext,
      ),
    ).toThrow('Selected field "length" has no type to decode its values')
  })
})

describe("projectValue", () => {
  it("projects a column under its key with the type of the column", () => {
    expect(projectValue(source, "createdAt", "get", noContext)).toEqual({
      key: "createdAt",
      expression: { kind: "column", source, key: "createdAt" },
      type: t.timestamptz,
    })
  })

  it("projects an expression with the type of the expression", () => {
    const projection = projectValue(
      source,
      (columns: PostColumns) => columns.title.ilike("draft%"),
      "get",
      noContext,
    )

    expect(projection).toMatchObject({ key: "value", type: t.boolean })
  })

  it("projects a query of one value as an expression of it, with the type of its value", () => {
    const query = from(post).take().get("createdAt")
    const projection = projectValue(source, () => query, "get", noContext)

    expect(projection).toEqual({
      key: "value",
      expression: { kind: "nestedQuery", query: query.node, db: undefined },
      type: t.timestamptz,
    })
  })

  it("rejects a query other than of one value", () => {
    expect(() => projectValue(source, () => from(post).pluck("id"), "get", noContext)).toThrow(
      "An expression takes a query of one value",
    )
    expect(() => projectValue(source, () => from(post).select("id"), "get", noContext)).toThrow(
      "An expression takes a query of one value",
    )
  })

  it("rejects an unknown column and a callback that returns no expression", () => {
    expect(() => projectValue(source, "missing", "get", noContext)).toThrow(
      'Unknown column "missing" of table "post"',
    )
    expect(() => projectValue(source, () => "id", "pluck", noContext)).toThrow(
      "The callback of pluck must return an expression or a query of one value",
    )
  })

  it("rejects an expression without a type", () => {
    expect(() => projectValue(source, () => sql`length(title)`, "get", noContext)).toThrow(
      "The expression of get has no type to decode its values",
    )
  })
})
