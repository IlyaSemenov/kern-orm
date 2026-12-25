import { describe, expectTypeOf, test } from "bun:test"

import { not, or } from "../expression/predicates"
import { one } from "../schema/relation"
import { defineSchema } from "../schema/schema"
import { declareTable } from "../table/table"
import * as t from "../types"

import type { WhereCondition, WhereDefinedValues, WhereFilter, WhereValues } from "./filters"
import { defineHelper } from "./helper"
import { from } from "./select"
import type { StateOf } from "./state"

const form = declareTable("form", {
  name: t.text,
  published: t.boolean,
  hint: t.text.nullable(),
})

test("an annotation checks objects against its table", () => {
  const condition: WhereCondition<typeof form> = or({ published: true }, { hint: null })
  const filter: WhereFilter<typeof form> = columns =>
    not(or({ published: true }, columns.name.ilike("draft%")))
  from(form).where(condition).where(filter)

  // @ts-expect-error Object keys are columns of the annotated table.
  const misspelled: WhereCondition<typeof form> = or({ published: true, nmae: "Draft" })
  void misspelled
})

test("a function generic over its query keeps its type", () => {
  const forms = from(form)

  function filterAll<Q extends typeof forms>(query: Q): Q {
    return query.where({})
  }
  function filterBy<Q extends typeof forms>(
    query: Q,
    filter: WhereFilter<StateOf<Q>["table"], StateOf<Q>["schema"]>,
  ): Q {
    return query.where(filter)
  }

  filterAll(forms)
  filterBy(forms, { published: true })
})

test("a value fits the column of every table chosen by a condition", () => {
  const draft = declareTable("draft", {
    name: t.boolean,
    published: t.boolean,
    hint: t.text,
  })
  const flag = Math.random() > 0.5
  const chosen = from(flag ? form : draft)

  chosen.where({ published: true, hint: "Optional" }).whereDefined({ published: undefined })
  // @ts-expect-error A value of the column of only one table.
  chosen.where({ name: "Survey" })
  // @ts-expect-error `null` of the nullable column of only one table.
  chosen.where({ hint: null })
  // @ts-expect-error A value of the column of only one table.
  chosen.whereDefined({ name: "Survey" })

  const query = flag ? from(form) : from(draft)
  query.where({ published: true })
  // @ts-expect-error A value of the column of only one table, also of a choice between queries.
  query.where({ name: "Survey" })
})

describe("whereDefined", () => {
  test("takes the values that where takes or undefined, and keeps the type of the query", () => {
    const forms = from(form)
    const params: { name?: string; published: boolean | undefined } = { published: undefined }

    expectTypeOf(forms.whereDefined(params)).toEqualTypeOf(forms)
    forms.whereDefined({ name: undefined, published: true, hint: null })
    forms.whereDefined({ name: from(form).where({ published: true }).get("name") })
    const values: WhereDefinedValues<typeof form> = params
    const filter: WhereValues<typeof form> = { name: "Survey" }
    forms.whereDefined(values).whereDefined(filter)
  })

  test("types a literal by its column, also on a required relation and in a helper", () => {
    const article = declareTable("article", {
      id: t.uuid.primaryKey(),
      status: t.enum("article_status", ["draft", "live"]),
      history: t.array(t.enum("article_status", ["draft", "live"])),
    })
    const comment = declareTable("comment", {
      articleId: t.uuid,
    })
    const blog = defineSchema({ article, comment }).$relations({
      comment: {
        article: one(article, { from: "articleId", to: "id", required: true }),
      },
    })

    blog.article.whereDefined({ status: "live", history: ["draft", "live"] })
    blog.comment.select(columns => ({
      article: columns.article.whereDefined({ status: "live" }),
    }))
    defineHelper(blog.article, query => query.whereDefined({ status: "live" }))
    // @ts-expect-error A literal of other values.
    blog.article.whereDefined({ status: "archived" })
  })

  test("is called on a query of a type parameter and on a union of queries", () => {
    const forms = from(form)

    function filterBy<Q extends typeof forms>(
      query: Q,
      values: WhereDefinedValues<StateOf<Q>["table"]>,
    ): Q {
      return query.whereDefined(values)
    }
    expectTypeOf(filterBy(forms, { published: undefined })).toEqualTypeOf(forms)

    const query = Math.random() > 0.5 ? forms.take() : forms
    expectTypeOf(query.whereDefined({ published: true })).toEqualTypeOf(query)
  })

  test("rejects other columns, values, and arguments", () => {
    const posts = from(
      declareTable("post", {
        title: t.text,
      }),
    )

    // @ts-expect-error A column outside the table.
    posts.whereDefined({ ttile: undefined })
    // @ts-expect-error A value of another type.
    posts.whereDefined({ title: 1 })
    // @ts-expect-error A column that is not nullable.
    posts.whereDefined({ title: null })
    // @ts-expect-error A callback.
    posts.whereDefined(columns => columns.title.eq("First"))
    // @ts-expect-error A combination of conditions.
    posts.whereDefined(or({ title: "First" }, { title: "Second" }))
    // @ts-expect-error An expression.
    posts.whereDefined(posts.exists().expr())
  })
})

describe("a callback that returns literals of the values of a column", () => {
  const article = declareTable("article", {
    id: t.uuid.primaryKey(),
    status: t.enum("article_status", ["draft", "live"]),
    history: t.array(t.enum("article_status", ["draft", "live"])),
  })
  const comment = declareTable("comment", {
    id: t.uuid.primaryKey(),
    articleId: t.uuid,
  })
  const blog = defineSchema({ article, comment }).$relations({
    comment: {
      article: one(article, { from: "articleId", to: "id", required: true }),
    },
  })
  const published = true as boolean

  test("is taken with and without parameters", () => {
    blog.article.where(() => ({ status: "live" }))
    blog.article.where(() => ({ status: published ? "live" : "draft" }))
    blog.article.where(() => ({ history: ["draft", "live"] }))
    blog.article.where(columns => ({ status: "live", id: columns.id }))
    blog.article.where(() => or({ status: "live" }, { status: "draft" }))
  })

  test("is taken by a query of one row, a required relation, and a helper", () => {
    blog.article.find("article-id").where(() => ({ status: "live" }))
    blog.comment.select(columns => ({
      article: columns.article.where(article => ({ status: "live", id: article.id })),
    }))
    defineHelper(blog.article, query =>
      query.where(columns => ({ status: "live", id: columns.id })),
    )
  })

  test("needs a parameter on a query that the overload that keeps its state rejects", () => {
    blog.comment.select(columns => ({
      // @ts-expect-error The rejected overload types the callback without its columns, for every overload.
      article: columns.article.where(() => ({ status: "live" })),
    }))
    defineHelper(blog.article, query =>
      // @ts-expect-error The rejected overload types the callback without its columns, for every overload.
      query.where(() => ({ status: "live" })),
    )
  })

  test("rejects a literal of other values", () => {
    // @ts-expect-error A literal of other values is rejected.
    blog.article.where(() => ({ status: "archived" }))
    // @ts-expect-error A literal of other values is rejected.
    blog.article.where(columns => ({ status: "archived", id: columns.id }))
  })
})
