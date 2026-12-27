import { describe, expect, it } from "bun:test"

import { getThrownError } from "@kern-orm/test-harness/errors"
import { createRecordingDriver } from "@kern-orm/test-harness/recording-driver"
import { createDatabase, NotFoundError } from "kern-db"

import { describePostgres } from "../../testing/postgres"
import { bindSchema } from "../execution/db"
import { count, max, sum } from "../expression/aggregates"
import { equalityOperators } from "../expression/operators/equality"
import { and, not, or } from "../expression/predicates"
import { sql } from "../expression/sql"
import { RequiredRelationError } from "../result/result"
import { many, one } from "../schema/relation"
import { defineSchema } from "../schema/schema"
import { declareTable } from "../table/table"
import { defineType } from "../type/type"
import * as t from "../types"

import { includeDeleted } from "./derived/deleted-records"
import { reverseOrderBy } from "./derived/reverse-order-by"
import { defineHelper } from "./helper"
import { matches } from "./matches"
import type { NestedSelectionNode } from "./node"
import { desc } from "./order"
import type { AnySelectQuery } from "./select"
import { from, SelectQuery } from "./select"

/** Integer of a rating in stars, decoded into an object, as a custom scalar of nested records. */
const rating = defineType({ sqlType: "integer" }).transform({
  decode: text => ({ stars: Number(text) }),
  encode: (value: { stars: number }) => String(value.stars),
})

const form = declareTable("form", {
  id: t.integer.primaryKey(),
  name: t.text,
})

const field = declareTable("form_field", {
  id: t.integer.primaryKey(),
  formId: t.integer.columnName("form_id"),
  label: t.text.nullable(),
  weight: rating,
})

const option = declareTable("field_option", {
  id: t.integer,
  fieldId: t.integer.columnName("field_id"),
  value: t.text,
})

const author = declareTable("author", {
  id: t.integer.primaryKey(),
  email: t.text.unique(),
})

const biography = declareTable("biography", {
  id: t.integer.primaryKey(),
  authorId: t.integer.columnName("author_id").unique(),
  authorEmail: t.text.columnName("author_email"),
  text: t.text,
})

const schema = defineSchema({ form, field, option, author, biography }).$relations({
  form: {
    fields: many(field, { from: "id", to: "formId" }),
  },
  field: {
    form: one(form, { from: "formId", to: "id", required: true }),
    options: many(option, { from: "id", to: "fieldId" }),
  },
  option: {
    // Not required, as without a foreign key: an option may refer to a missing field.
    field: one(field, { from: "fieldId", to: "id" }),
  },
  author: {
    // Not required: an author may have no biography.
    biography: one(biography, { from: "id", to: "authorId" }),
  },
  biography: {
    author: one(author, { from: "authorEmail", to: "email" }),
  },
})

describe("relation queries", () => {
  it("select the records of a relation of the row of the parent, comparing the keys with SQL =", () => {
    const query = schema.form.select(form => ({
      fields: form.fields.select("label"),
    }))

    expect(query.toSQL().text).toBe(
      `SELECT (SELECT coalesce(json_agg(json_build_array("form_field"."label"::text)), '[]'::json) AS "rows" FROM "form_field" AS "form_field" WHERE "form_field"."form_id" = "form"."id") AS "fields" FROM "form" AS "form"`,
    )
  })

  it("select the record of a relation one as one packed row without a limit, also after take", () => {
    const query = schema.field.select(field => ({
      form: field.form.select("name"),
    }))
    const taken = schema.field.select(field => ({
      form: field.form.select("name").take(),
    }))

    expect(query.toSQL().text).toBe(
      `SELECT (SELECT json_build_array("form"."name"::text) AS "rows" FROM "form" AS "form" WHERE "form"."id" = "form_field"."form_id") AS "form" FROM "form_field" AS "form_field"`,
    )
    expect(taken.toSQL().text).toBe(query.toSQL().text)
  })

  it("reject the pagination of a relation one", () => {
    expect(() =>
      schema.field.select(field => ({
        // @ts-expect-error A relation one has no pagination.
        form: field.form.limit(1),
      })),
    ).toThrow(/^limit applies only to a query of many rows$/)
  })

  it("keep the rows mode of a relation to a singleton table, whose query upsert rejects", () => {
    const license = declareTable(
      "license",
      {
        id: t.integer.primaryKey(),
        ownerId: t.integer.columnName("owner_id"),
      },
      { singleton: true },
    )
    const owner = declareTable("owner", {
      id: t.integer.primaryKey(),
      licenseId: t.integer.columnName("license_id"),
    })
    const licensed = defineSchema({ owner, license }).$relations({
      owner: {
        licenses: many(license, { from: "id", to: "ownerId" }),
        license: one(license, { from: "licenseId", to: "id" }),
        requiredLicense: one(license, { from: "licenseId", to: "id", required: true }),
      },
    })
    const relations: AnySelectQuery[] = []
    licensed.owner.select(columns => {
      relations.push(columns.licenses, columns.license, columns.requiredLicense)
      return {}
    })

    expect(relations.map(relation => relation.node.rows)).toEqual(["many", "nullable", "one"])
    for (const relation of relations) {
      expect(() => relation.upsert({ ownerId: 1 })).toThrow(
        /^upsert applies only to a query of a singleton table or right after find or findBy/,
      )
    }
  })

  it("compare the columns of a composite key in order, combined with AND", () => {
    const owned = declareTable("owned", {
      id: t.integer,
      ownerId: t.integer,
    })
    const item = declareTable("item", {
      ownedId: t.integer,
      ownerId: t.integer,
    })
    const items = defineSchema({ owned, item }).$relations({
      owned: {
        items: many(item, { from: ["id", "ownerId"], to: ["ownedId", "ownerId"] }),
      },
    })

    expect(
      items.owned
        .select(owned => ({
          items: owned.items,
        }))
        .toSQL().text,
    ).toContain('WHERE "item"."ownedId" = "owned"."id" AND "item"."ownerId" = "owned"."ownerId"')
  })

  it("correlate a relation of a table to itself with the row of the parent, each through its own occurrence of the table", () => {
    const category = declareTable("category", {
      id: t.integer.primaryKey(),
      parentId: t.integer.nullable().columnName("parent_id"),
    })
    const tree = defineSchema({ category }).$relations({
      category: {
        parent: one(category, { from: "parentId", to: "id" }),
        children: many(category, { from: "id", to: "parentId" }),
      },
    })

    const text = tree.category
      .select(category => ({
        parent: category.parent.get("id"),
        children: category.children.select(child => ({
          children: child.children.pluck("id"),
        })),
      }))
      .toSQL().text

    expect(text).toContain(
      'FROM "category" AS "category_2" WHERE "category_2"."id" = "category"."parent_id"',
    )
    expect(text).toContain(
      'FROM "category" AS "category_3" WHERE "category_3"."parent_id" = "category"."id"',
    )
    expect(text).toContain(
      'FROM "category" AS "category_4" WHERE "category_4"."parent_id" = "category_3"."id"',
    )
  })

  it("compare the keys with SQL = even when the type of a key replaces eq", () => {
    const code = t.integer.withOperators({
      eq: () => {
        throw new Error("The relation filter called eq")
      },
    })
    const owner = declareTable("owner", {
      code,
    })
    const pet = declareTable("pet", {
      ownerCode: code,
    })
    const pets = defineSchema({ owner, pet }).$relations({
      owner: {
        pets: many(pet, { from: "code", to: "ownerCode" }),
      },
    })

    expect(
      pets.owner
        .select(owner => ({
          pets: owner.pets,
        }))
        .toSQL().text,
    ).toContain('WHERE "pet"."ownerCode" = "owner"."code"')
  })

  // Orchid ORM let a user OR bypass the relation condition: https://github.com/romeerez/orchid-orm/issues/845
  it("keep a filter with OR apart from the correlation", () => {
    const query = schema.form.select(form => ({
      fields: form.fields.where(or({ label: "Name" }, { label: "Email" })),
    }))

    expect(query.toSQL()).toMatchObject({
      text: expect.stringContaining(
        'WHERE "form_field"."form_id" = "form"."id" AND ("form_field"."label" = $1 OR "form_field"."label" = $2)',
      ),
      parameters: ["Name", "Email"],
    })
  })

  it("find a record by its key beside the correlation", () => {
    const query = schema.form.select(form => ({
      field: form.fields.find(1).select("label"),
    }))

    expect(query.toSQL()).toMatchObject({
      text: expect.stringContaining(
        'WHERE "form_field"."form_id" = "form"."id" AND "form_field"."id" = $1)',
      ),
      parameters: ["1"],
    })
  })

  it("keep the source and guarantee of a required relation when a helper reverses its order", () => {
    const reverse = defineHelper(form, reverseOrderBy)
    schema.field.select(field => {
      const sorted = field.form.orderBy("name")
      const reversed = sorted.use(reverse)
      expect(reversed.node.from).toBe(sorted.node.from)
      expect(reversed.node.relation).toBe(sorted.node.relation)
      expect(reversed.node.guaranteed).toBe(true)
      expect(reversed.node.orderBy[0]!.direction).toBe("desc")
      return {
        form: reversed.select("name"),
      }
    })
  })

  it("make the record of a required relation nullable after a filter, and its value optional, unless required is called before or after the filter", () => {
    const query = schema.field.select(field => ({
      form: field.form,
      filtered: field.form.where({ name: "Survey" }),
      found: field.form.find(1),
      foundBy: field.form.findBy({ id: 1 }),
      filteredWithoutValues: field.form.whereDefined({ name: undefined }),
      none: field.form.none(),
      after: field.form.orderBy("id").after({ id: 1 }),
      before: field.form.orderBy("id").before({ id: 1 }),
      nameAfterFilter: field.form.where({ name: "Survey" }).get("name"),
      nameBeforeFilter: field.form.get("name").where({ name: "Survey" }),
      namesAfterFilter: field.form.where({ name: "Survey" }).pluck("name"),
      namesBeforeFilter: field.form.pluck("name").where({ name: "Survey" }),
      required: field.form.where({ name: "Survey" }).required(),
      requiredBeforeFilter: field.form.required().where({ name: "Survey" }),
    }))
    const rows = Object.fromEntries(
      query.node.projections.map(field => [field.key, (field as NestedSelectionNode).query.rows]),
    )

    expect(rows).toEqual({
      form: "one",
      filtered: "nullable",
      found: "nullable",
      foundBy: "nullable",
      filteredWithoutValues: "nullable",
      none: "nullable",
      after: "nullable",
      before: "nullable",
      nameAfterFilter: "optional",
      nameBeforeFilter: "optional",
      namesAfterFilter: "optional",
      namesBeforeFilter: "optional",
      required: "one",
      requiredBeforeFilter: "one",
    })
  })

  it("start a new occurrence of the target table on each access", () => {
    const query = schema.form.select(form => ({
      labels: form.fields.pluck("label"),
      fields: form.fields,
    }))

    expect(query.toSQL().text).toContain('FROM "form_field" AS "form_field_2"')
  })

  it("have the relations of their table in the same schema", () => {
    const query = schema.form.select(form => ({
      fields: form.fields.select(field => ({
        options: field.options.pluck("value"),
      })),
    }))

    expect(query.toSQL().text).toContain(
      'FROM "field_option" AS "field_option" WHERE "field_option"."field_id" = "form_field"."id"',
    )
  })

  it("give the relations of a table to the callbacks of select and where, and no relations to a query of from", () => {
    let fieldRefs: object | undefined
    let filterRefs: object | undefined
    let tableRefs: object | undefined
    schema.field.select(columns => {
      fieldRefs = columns
      return {}
    })
    schema.field.where(columns => {
      filterRefs = columns
      return {}
    })
    from(form).where(columns => {
      tableRefs = columns
      return {}
    })

    expect(Reflect.get(fieldRefs!, "options")).toBeInstanceOf(SelectQuery)
    expect(Reflect.get(fieldRefs!, "form")).toBeInstanceOf(SelectQuery)
    expect(Reflect.get(filterRefs!, "options")).toBeInstanceOf(SelectQuery)
    expect(Reflect.get(tableRefs!, "fields")).toBeUndefined()
  })

  it("filter the parent by whether records of a relation exist, correlated with its row", () => {
    const query = schema.form.where(form =>
      or(form.fields.where({ label: "Email" }).exists(), not(form.fields.exists())),
    )

    expect(query.toSQL()).toEqual({
      text: 'SELECT FROM "form" AS "form" WHERE EXISTS (SELECT FROM "form_field" AS "form_field" WHERE "form_field"."form_id" = "form"."id" AND "form_field"."label" = $1) OR NOT EXISTS (SELECT FROM "form_field" AS "form_field_2" WHERE "form_field_2"."form_id" = "form"."id")',
      parameters: ["Email"],
    })
  })

  it("match an object of column values under their name in a condition, as exists of the records that where finds", () => {
    const conditions: [AnySelectQuery, AnySelectQuery][] = [
      [
        schema.form.where({ name: "Survey", fields: { label: "Email", id: 1 } }),
        schema.form
          .where({ name: "Survey" })
          .where(form => form.fields.where({ label: "Email", id: 1 }).exists()),
      ],
      [schema.form.where({ fields: {} }), schema.form.where(form => form.fields.exists())],
      [
        schema.option.where({ field: { label: null, form: { name: "Survey" } } }),
        schema.option.where(option =>
          option.field
            .where({ label: null })
            .where(field => field.form.where({ name: "Survey" }).exists())
            .exists(),
        ),
      ],
      [
        schema.form.where(form =>
          and(or({ fields: { label: "Email" } }, form.id.eq(1)), not({ fields: {} })),
        ),
        schema.form.where(form =>
          and(
            or(form.fields.where({ label: "Email" }).exists(), form.id.eq(1)),
            not(form.fields.exists()),
          ),
        ),
      ],
      [
        schema.form.where(sql`${or({ fields: {} } as never, { id: 1 } as never)} IS TRUE`),
        schema.form.where(form => sql`${or(form.fields.exists(), form.id.eq(1))} IS TRUE`),
      ],
      [
        schema.field.groupBy("formId").having({ form: { name: "Survey" } }),
        schema.field
          .groupBy("formId")
          .having(field => field.form.where({ name: "Survey" }).exists()),
      ],
    ]

    for (const [short, full] of conditions) {
      expect(short.toSQL()).toEqual(full.toSQL())
    }
    expect(schema.form.where({ fields: { label: "Email", id: 1 } }).toSQL()).toEqual({
      text: 'SELECT FROM "form" AS "form" WHERE EXISTS (SELECT FROM "form_field" AS "form_field" WHERE "form_field"."form_id" = "form"."id" AND "form_field"."label" = $1 AND "form_field"."id" = $2)',
      parameters: ["Email", "1"],
    })
    const renamed = schema.form.where({ fields: { label: "Email" } }).update({ name: "Form" })
    expect(renamed.toSQL()).toEqual(
      schema.form
        .where(form => form.fields.where({ label: "Email" }).exists())
        .update({ name: "Form" })
        .toSQL(),
    )
  })

  it("match an object in a condition of a table related to itself through their own occurrence of the table", () => {
    const category = declareTable("category", {
      id: t.integer.primaryKey(),
      parentId: t.integer.nullable().columnName("parent_id"),
    })
    const tree = defineSchema({ category }).$relations({
      category: {
        parent: one(category, { from: "parentId", to: "id" }),
      },
    })

    expect(tree.category.where({ parent: { parent: { id: 1 } } }).toSQL().text).toBe(
      'SELECT FROM "category" AS "category" WHERE EXISTS (SELECT FROM "category" AS "category_2" WHERE "category_2"."id" = "category"."parent_id" AND EXISTS (SELECT FROM "category" AS "category_3" WHERE "category_3"."id" = "category_2"."parent_id" AND "category_3"."id" = $1))',
    )
  })

  it("reject a condition other than an object of column values under their name", () => {
    for (const value of [
      undefined,
      null,
      true,
      [],
      () => ({ label: "Email" }),
      sql`TRUE`,
      or({ label: "Email" } as never, { label: null } as never),
      schema.field,
      schema.field.exists(),
    ]) {
      expect(getThrownError(() => schema.form.where({ fields: value as never }))).toEqual(
        new TypeError(
          'A condition matches relation "fields" of table "form" only with an object of values of its columns and relations',
        ),
      )
    }
    expect(() => schema.form.where({ fields: { label: undefined } } as never)).toThrow(
      'A condition got undefined for column "label" of table "form_field"',
    )
    for (const key of ["lable", "__proto__", "toString"]) {
      expect(() => schema.form.where({ fields: { [key]: "Email" } } as never)).toThrow(
        `Unknown column "${key}" of table "form_field"`,
      )
    }
    expect(() => from(form).where({ fields: {} } as never)).toThrow(
      'Unknown column "fields" of table "form"',
    )
    for (const fields of [undefined, { label: "Email" }]) {
      expect(() => schema.form.whereDefined({ fields } as never)).toThrow(
        'Unknown column "fields" of table "form"',
      )
    }
  })

  it("are selected with the columns when the references are returned or spread", () => {
    const returned = schema.field.select(field => field)
    const spread = schema.field.select(field => ({ ...field }))

    expect(returned.toSQL().text).toBe(spread.toSQL().text)
    expect(returned.toSQL().text).toStartWith(
      'SELECT "form_field"."id" AS "id", "form_field"."form_id" AS "formId", "form_field"."label" AS "label", "form_field"."weight" AS "weight", (SELECT json_build_array() AS "rows" FROM "form" AS "form" WHERE "form"."id" = "form_field"."form_id") AS "form", (SELECT coalesce(json_agg(json_build_array()), \'[]\'::json) AS "rows" FROM "field_option" AS "field_option" WHERE "field_option"."field_id" = "form_field"."id") AS "options"',
    )
  })

  it("build without statements and execute in one statement", async () => {
    const { driver, statements } = createRecordingDriver({ respond: () => ({ rows: [["[]"]] }) })
    const db = bindSchema(schema, createDatabase({ driver }))

    const query = db.form.select(form => ({
      fields: form.fields.select(field => ({
        options: field.options,
      })),
    }))
    expect(statements).toEqual([])

    expect(await query).toEqual([{ fields: [] }])
    expect(statements).toHaveLength(1)
  })
})

describe("relation queries through a join table", () => {
  const person = declareTable("person", {
    id: t.integer.primaryKey(),
    name: t.text,
  })
  const team = declareTable("team", {
    id: t.integer.primaryKey(),
    name: t.text,
  })
  /** A person joins a team once for each role. */
  const membership = declareTable("membership", {
    personId: t.integer.columnName("person_id"),
    teamId: t.integer.columnName("team_id"),
    role: t.text,
  })
  const friendship = declareTable(
    "friendship",
    {
      personId: t.integer.columnName("person_id"),
      friendId: t.integer.columnName("friend_id"),
    },
    { primaryKey: ["personId", "friendId"] },
  )
  const badge = declareTable("badge", {
    id: t.integer.primaryKey(),
    personId: t.integer.columnName("person_id"),
  })
  const teams = defineSchema({ person, team, membership, friendship, badge }).$relations({
    person: {
      teams: many(team, {
        from: "id",
        through: { table: membership, from: "personId", to: "teamId" },
        to: "id",
      }),
      friends: many(person, {
        from: "id",
        through: { table: friendship, from: "personId", to: "friendId" },
        to: "id",
      }),
      badges: many(badge, { from: "id", to: "personId" }),
    },
    team: {
      people: many(person, {
        from: "id",
        through: { table: membership, from: "teamId", to: "personId" },
        to: "id",
      }),
      // Through a table of records of its own rather than a join table.
      badges: many(badge, {
        from: "id",
        through: { table: membership, from: "teamId", to: "personId" },
        to: "personId",
      }),
    },
  })

  it("join the table to the target, correlated with the row of the parent", () => {
    const query = teams.team.select(team => ({
      people: team.people.select("name"),
    }))

    expect(query.toSQL().text).toBe(
      `SELECT (SELECT coalesce(json_agg(json_build_array("person"."name"::text)), '[]'::json) AS "rows" FROM "person" AS "person" JOIN "membership" AS "membership" ON "membership"."person_id" = "person"."id" WHERE "membership"."team_id" = "team"."id") AS "people" FROM "team" AS "team"`,
    )
  })

  it("join the table in EXISTS and in an aggregate", () => {
    const text = teams.team
      .where({ people: { name: "Ada" } })
      .pluck(team => team.people.count())
      .toSQL().text
    const joined =
      'FROM "person" AS "person" JOIN "membership" AS "membership" ON "membership"."person_id" = "person"."id" WHERE "membership"."team_id" = "team"."id"'

    expect(text).toContain(`(SELECT count(*) AS "count" ${joined})`)
    expect(text.replaceAll("_2", "")).toContain(`EXISTS (SELECT ${joined} AND "person"."name" = `)
  })

  // Orchid ORM correlated a chained relation by the source of another one: https://github.com/romeerez/orchid-orm/issues/851
  it("correlate each side of a table related to itself with its own source, at any depth", () => {
    const text = teams.person
      .select(person => ({
        friends: person.friends.select(friend => ({
          friends: friend.friends.pluck("id"),
        })),
      }))
      .toSQL().text

    expect(text).toContain(
      'FROM "person" AS "person_2" JOIN "friendship" AS "friendship" ON "friendship"."friend_id" = "person_2"."id" WHERE "friendship"."person_id" = "person"."id"',
    )
    expect(text).toContain(
      'FROM "person" AS "person_3" JOIN "friendship" AS "friendship_2" ON "friendship_2"."friend_id" = "person_3"."id" WHERE "friendship_2"."person_id" = "person_2"."id"',
    )
  })

  it("compare the columns of composite keys of both sides in order", () => {
    const store = declareTable("store", {
      tenantId: t.integer,
      id: t.integer,
    })
    const product = declareTable("product", {
      tenantId: t.integer,
      sku: t.text,
      size: t.text,
    })
    const stock = declareTable("stock", {
      tenantId: t.integer,
      storeId: t.integer,
      productSku: t.text,
      productSize: t.text,
    })
    const stores = defineSchema({ store, product, stock }).$relations({
      store: {
        products: many(product, {
          from: ["tenantId", "id"],
          through: {
            table: stock,
            from: ["tenantId", "storeId"],
            to: ["tenantId", "productSku", "productSize"],
          },
          to: ["tenantId", "sku", "size"],
        }),
      },
    })

    expect(
      stores.store
        .select(store => ({
          products: store.products.pluck("sku"),
        }))
        .toSQL().text,
    ).toContain(
      'JOIN "stock" AS "stock" ON "stock"."tenantId" = "product"."tenantId" AND "stock"."productSku" = "product"."sku" AND "stock"."productSize" = "product"."size" WHERE "stock"."tenantId" = "store"."tenantId" AND "stock"."storeId" = "store"."id"',
    )
  })

  it("read $through in where, orderBy, select, and max from the joined table", () => {
    expect(
      teams.team
        .select(team => ({
          people: team.people
            .where(person => person.$through.role.ne("guest"))
            .orderBy(person => person.$through.role)
            .select("name", person => ({
              role: person.$through.role,
            })),
        }))
        .toSQL().text,
    ).toBe(
      `SELECT (SELECT coalesce(json_agg(json_build_array("person"."name"::text, "membership"."role"::text) ORDER BY "membership"."role"), '[]'::json) AS "rows" FROM "person" AS "person" JOIN "membership" AS "membership" ON "membership"."person_id" = "person"."id" WHERE "membership"."team_id" = "team"."id" AND "membership"."role" <> $1) AS "people" FROM "team" AS "team"`,
    )
    expect(
      teams.team.pluck(team => team.people.max(person => person.$through.role)).toSQL().text,
    ).toBe(
      'SELECT (SELECT max("membership"."role") AS "max" FROM "person" AS "person" JOIN "membership" AS "membership" ON "membership"."person_id" = "person"."id" WHERE "membership"."team_id" = "team"."id") AS "value" FROM "team" AS "team"',
    )
  })

  it("keep $through out of the fields of returned or spread references", () => {
    const spread = teams.team.select(team => ({
      people: team.people.select(person => ({ ...person })),
    }))
    const returned = teams.team.select(team => ({
      // @ts-expect-error TypeScript takes $through for a field of the references, but leaves it out of a spread.
      people: team.people.select(person => person),
    }))

    expect(spread.toSQL().text).toBe(returned.toSQL().text)
    expect(spread.toSQL().text).not.toContain('"membership"."role"')
  })

  it("keep $through out of for...in over the references, such as in a helper of the target table", () => {
    const keys: string[] = []
    const listKeys = defineHelper(teams.badge, query =>
      query.where(badge => {
        for (const key in badge) {
          keys.push(key)
        }
        return badge.id.gt(0)
      }),
    )

    teams.team.select(team => ({
      badges: team.badges.use(listKeys),
    }))
    expect(keys).toEqual(["id", "personId"])
  })

  it("keep a page on its table for a nested query that reads $through", () => {
    const query = teams.team.select(team => ({
      people: team.people
        .orderBy("id")
        .offset(1)
        .select(person => ({
          namesakes: teams.team.where({ name: person.$through.role }).count(),
        })),
    }))

    expect(query.toSQL().text).toContain(
      `(SELECT count(*) AS "count" FROM "team" AS "team_2" WHERE "team_2"."name" = "membership"."role") AS "namesakes"`,
    )
  })

  it("lock only the rows of the target", () => {
    expect(
      teams.team
        .select(team => ({
          people: team.people.select("id").forUpdate(),
        }))
        .toSQL().text,
    ).toContain('WHERE "membership"."team_id" = "team"."id" FOR UPDATE OF "person"')
  })

  it("reject a mutation, as other relations do", () => {
    teams.team.select(team => {
      expect(() => team.people.where({ id: 1 }).delete()).toThrow(
        "delete applies only to a query of a table, not of a relation",
      )
      return {}
    })
  })

  describePostgres("in PostgreSQL", ({ database, testTransaction, useTestFixture }) => {
    useTestFixture(() =>
      database.script(`
        CREATE SCHEMA teams;
        CREATE TABLE teams.person (id integer PRIMARY KEY, name text);
        CREATE TABLE teams.team (id integer PRIMARY KEY, name text);
        CREATE TABLE teams.membership (person_id integer, team_id integer, role text);
        CREATE TABLE teams.friendship (person_id integer, friend_id integer, PRIMARY KEY (person_id, friend_id));
        CREATE TABLE teams.badge (id integer PRIMARY KEY, person_id integer);
        INSERT INTO teams.person VALUES (1, 'Ada'), (2, 'Alan'), (3, 'Grace'), (4, 'Edsger');
        INSERT INTO teams.team VALUES (1, 'Compilers'), (2, 'Machines'), (3, 'Empty');
        INSERT INTO teams.membership VALUES (1, 1, 'author'), (3, 1, 'author'), (3, 1, 'reviewer'), (1, 2, 'author'), (2, 2, 'author');
        INSERT INTO teams.friendship VALUES (1, 2), (1, 3), (2, 1), (3, 4);
        INSERT INTO teams.badge VALUES (1, 1), (2, 1), (3, 2);
      `),
    )

    const db = bindSchema(teams, database, { schemaName: "teams" })

    it("select the related records of each row, an empty array without them", async () => {
      const query = db.team.orderBy("id").select("id", team => ({
        people: team.people
          .where(person => person.name.ne("Grace"))
          .orderBy("id")
          .select("name"),
      }))

      expect(await testTransaction(async () => await query)).toEqual([
        { id: 1, people: [{ name: "Ada" }] },
        { id: 2, people: [{ name: "Ada" }, { name: "Alan" }] },
        { id: 3, people: [] },
      ])
    })

    it("give a record once for each row of the join table, as count and the other aggregates count it, and once after distinct", async () => {
      const query = db.team.orderBy("id").select(team => ({
        ids: team.people.orderBy("id").pluck("id"),
        count: team.people.count(),
        sum: team.people.sum("id"),
        max: team.people.max("name"),
        distinctIds: team.people.orderBy("id").pluck("id").distinct(),
        distinctCount: team.people.pluck("id").distinct().count(),
        first: team.people.distinctOn("id").orderBy("id").select("name"),
      }))

      expect(await testTransaction(async () => await query)).toEqual([
        {
          ids: [1, 3, 3],
          count: 3,
          sum: 7,
          max: "Grace",
          distinctIds: [1, 3],
          distinctCount: 2,
          first: [{ name: "Ada" }, { name: "Grace" }],
        },
        {
          ids: [1, 2],
          count: 2,
          sum: 3,
          max: "Alan",
          distinctIds: [1, 2],
          distinctCount: 2,
          first: [{ name: "Ada" }, { name: "Alan" }],
        },
        {
          ids: [],
          count: 0,
          sum: null,
          max: null,
          distinctIds: [],
          distinctCount: 0,
          first: [],
        },
      ])
    })

    it("sort and paginate the records of each row, with the records nested in them after an offset, and count the rows of a page", async () => {
      const query = db.team.find(2).select(team => ({
        last: team.people.orderBy({ id: "desc" }).select("id").take().optional(),
        limited: team.people.orderBy("id").limit(1).pluck("id"),
        page: team.people
          .orderBy("id")
          .offset(1)
          .select("id", person => ({
            teams: person.teams.orderBy("id").pluck("name"),
          })),
        pageCount: team.people.orderBy("id").offset(1).count(),
        groups: team.people
          .groupBy("name")
          .orderBy("name")
          .select("name", () => ({
            total: count(),
          })),
      }))

      expect(await testTransaction(async () => await query)).toEqual({
        last: { id: 2 },
        limited: [1],
        page: [{ id: 2, teams: ["Machines"] }],
        pageCount: 1,
        groups: [
          { name: "Ada", total: 1 },
          { name: "Alan", total: 1 },
        ],
      })
    })

    it("find one record by its key, also one that several rows of the join table relate", async () => {
      const query = db.team.orderBy("id").select(team => ({
        found: team.people.find(3).select("name").optional(),
        name: team.people.find(3).optional().get("name"),
        count: team.people.find(3).count(),
        exists: team.people.find(3).exists(),
      }))

      expect(await testTransaction(async () => await query)).toEqual([
        { found: { name: "Grace" }, name: "Grace", count: 1, exists: true },
        { found: undefined, name: undefined, count: 0, exists: false },
        { found: undefined, name: undefined, count: 0, exists: false },
      ])
    })

    it("filter and sort the rows by their related records", async () => {
      const results = await testTransaction(async () => [
        await db.team.where({ people: { name: "Alan" } }).pluck("id"),
        await db.team.where(team => not(team.people.exists())).pluck("id"),
        await db.person
          .where({ teams: { people: { name: "Alan" } } })
          .orderBy("id")
          .pluck("id"),
        await db.team.orderBy(team => team.people.count()).pluck("id"),
        await db.team
          .where(team => team.id.in(db.person.where({ teams: { id: 2 } }).pluck("id")))
          .orderBy("id")
          .pluck("id"),
      ])

      expect(results).toEqual([[2], [3], [1, 2], [3, 2, 1], [1, 2]])
    })

    it("relate a table to itself, and nest relations through a table and direct ones", async () => {
      const query = db.person.orderBy("id").select(person => ({
        friends: person.friends.orderBy("id").select("name", friend => ({
          friends: friend.friends.orderBy("id").pluck("name"),
          badgeCount: friend.badges.count(),
        })),
      }))

      expect(await testTransaction(async () => await query)).toEqual([
        {
          friends: [
            { name: "Alan", friends: ["Ada"], badgeCount: 1 },
            { name: "Grace", friends: ["Edsger"], badgeCount: 0 },
          ],
        },
        { friends: [{ name: "Ada", friends: ["Alan", "Grace"], badgeCount: 2 }] },
        { friends: [{ name: "Edsger", friends: [], badgeCount: 0 }] },
        { friends: [] },
      ])
    })

    it("select, filter, sort, group, and aggregate by the columns of the table that relates each record", async () => {
      const query = db.team.orderBy("id").select(team => ({
        people: team.people
          .orderBy("id", person => person.$through.role)
          .select("name", person => ({
            role: person.$through.role,
          })),
        reviewers: team.people
          .where(person => matches(person.$through, { role: "reviewer" }))
          .pluck("name"),
        lastRole: team.people.max(person => person.$through.role),
        roles: team.people
          .groupBy(person => person.$through.role)
          .orderBy(person => person.$through.role)
          .having(person => person.$through.role.ne("reviewer"))
          .select(person => ({
            role: person.$through.role,
            total: count(),
            last: max(person.$through.personId),
          })),
        firstOfRole: team.people
          .distinctOn(person => person.$through.role)
          .orderBy(person => person.$through.role, "id")
          .select("name", person => ({
            role: person.$through.role,
          })),
      }))

      expect(await testTransaction(async () => await query)).toEqual([
        {
          people: [
            { name: "Ada", role: "author" },
            { name: "Grace", role: "author" },
            { name: "Grace", role: "reviewer" },
          ],
          reviewers: ["Grace"],
          lastRole: "reviewer",
          roles: [{ role: "author", total: 2, last: 3 }],
          firstOfRole: [
            { name: "Ada", role: "author" },
            { name: "Grace", role: "reviewer" },
          ],
        },
        {
          people: [
            { name: "Ada", role: "author" },
            { name: "Alan", role: "author" },
          ],
          reviewers: [],
          lastRole: "author",
          roles: [{ role: "author", total: 2, last: 2 }],
          firstOfRole: [{ name: "Ada", role: "author" }],
        },
        { people: [], reviewers: [], lastRole: null, roles: [], firstOfRole: [] },
      ])
    })

    it("read the columns of the table in the queries nested in the records, also of a page after an offset", async () => {
      const query = db.team.find(1).select(team => ({
        people: team.people
          .orderBy("id", person => person.$through.role)
          .offset(1)
          .select("name", person => ({
            role: person.$through.role,
            // All rows of the table with the role of this one, in any team.
            sameRole: db.membership.where({ role: person.$through.role }).count(),
            friends: person.friends
              .orderBy(friend => friend.$through.friendId)
              .select(friend => ({
                pair: friend.$through.friendId.add(person.$through.teamId),
              })),
          })),
      }))

      expect(await testTransaction(async () => await query)).toEqual({
        people: [
          { name: "Grace", role: "author", sameRole: 4, friends: [{ pair: 5 }] },
          { name: "Grace", role: "reviewer", sameRole: 1, friends: [{ pair: 5 }] },
        ],
      })
    })

    it("aggregate the columns of the table over the rows of the query", async () => {
      const query = db.team.orderBy("id").select(team => ({
        teamIds: team.people.sum(person => person.$through.teamId),
        page: team.people
          .orderBy(person => desc(person.$through.role), "id")
          .limit(2)
          .stringAgg(person => person.$through.role, ","),
        distinctRoles: team.people
          .pluck(person => person.$through.role)
          .distinct()
          .count(),
      }))

      expect(await testTransaction(async () => await query)).toEqual([
        { teamIds: 3, page: "reviewer,author", distinctRoles: 2 },
        { teamIds: 4, page: "author,author", distinctRoles: 1 },
        { teamIds: null, page: null, distinctRoles: 0 },
      ])
    })

    it("aggregate a column of $through of the parent row in a relation nested in it through the same table, also after an offset", async () => {
      const query = db.team.find(2).select(team => {
        const people = team.people.orderBy({ id: "desc" }).select("name", person => ({
          // Each membership of the person adds the team ID of the parent row.
          sum: person.teams.sum(() => person.$through.teamId),
        }))
        return { people, page: people.offset(1) }
      })

      expect(await testTransaction(async () => await query)).toEqual({
        people: [
          { name: "Alan", sum: 2 },
          { name: "Ada", sum: 4 },
        ],
        page: [{ name: "Ada", sum: 4 }],
      })
    })

    it("compose with a helper of the target table", async () => {
      const names = defineHelper(db.person, query => query.orderBy("name").pluck("name"))
      const query = db.team.find(2).select(team => ({
        people: team.people.use(names),
      }))

      expect(await testTransaction(async () => await query)).toEqual({ people: ["Ada", "Alan"] })
    })

    it("lock the related records", async () => {
      const query = db.team.find(2).select(team => ({
        people: team.people.orderBy("id").select("id").forUpdate(),
      }))

      expect(await testTransaction(() => db.$transaction(async () => await query))).toEqual({
        people: [{ id: 1 }, { id: 2 }],
      })
    })

    it("give every record that each row of the table relates, also several of one row", async () => {
      const query = db.team.orderBy("id").select(team => ({
        badges: team.badges.orderBy("id").pluck("id"),
      }))

      expect(await testTransaction(async () => await query)).toEqual([
        { badges: [1, 2] },
        { badges: [1, 2, 3] },
        { badges: [] },
      ])
    })
  })
})

describe("queries of relations declared with where", () => {
  const form = declareTable("form", {
    id: t.integer.primaryKey(),
    name: t.text,
  })
  const field = declareTable(
    "form_field",
    {
      id: t.integer.primaryKey(),
      formId: t.integer.columnName("form_id"),
      position: t.integer,
      hiddenAt: t.timestamptz.nullable().columnName("hidden_at"),
      deletedAt: t.timestamptz.nullable().columnName("deleted_at"),
    },
    { softDelete: "deletedAt" },
  )
  const rule = declareTable(
    "rule",
    {
      id: t.integer.primaryKey(),
      formId: t.integer.columnName("form_id"),
      kind: t.enum("rule_kind", ["opening", "closing"]),
      message: t.text,
    },
    { unique: [["formId", "kind"]] },
  )
  const file = declareTable("file", {
    id: t.integer.primaryKey(),
    name: t.text,
    isPublic: t.boolean.columnName("is_public"),
  })
  /** Relates files to the records of several tables, whose IDs repeat. */
  const fileLink = declareTable(
    "file_link",
    {
      objectType: t.text.columnName("object_type"),
      objectId: t.integer.columnName("object_id"),
      fileId: t.integer.columnName("file_id"),
      deletedAt: t.timestamptz.nullable().columnName("deleted_at"),
    },
    { softDelete: "deletedAt" },
  )
  const forms = defineSchema({ form, field, rule, file, fileLink }).$relations({
    form: {
      visibleFields: many(field, { from: "id", to: "formId", where: { hiddenAt: null } }),
      closingRule: one(rule, { from: "id", to: "formId", where: { kind: "closing" } }),
      publicFiles: many(file, {
        from: "id",
        through: {
          table: fileLink,
          from: "objectId",
          to: "fileId",
          where: { objectType: "form" },
        },
        to: "id",
        where: { isPublic: true },
      }),
    },
    rule: {
      form: one(form, { from: "formId", to: "id", required: true }),
    },
  })

  it("compare columns of the target with the constants beside the keys", () => {
    const query = forms.form.select(form => ({
      closingRule: form.closingRule.select("message"),
    }))

    expect(query.toSQL()).toEqual({
      text: `SELECT (SELECT json_build_array("rule"."message"::text) AS "rows" FROM "rule" AS "rule" WHERE "rule"."form_id" = "form"."id" AND "rule"."kind" = $1) AS "closingRule" FROM "form" AS "form"`,
      parameters: ["closing"],
    })
  })

  it("compare columns of the table that the relation goes through in its join", () => {
    const { text, parameters } = forms.form.pluck(form => form.publicFiles.count()).toSQL()

    expect(text).toContain(
      `FROM "file" AS "file" JOIN "file_link" AS "file_link" ON "file_link"."file_id" = "file"."id" AND "file_link"."object_type" = $1 AND "file_link"."deleted_at" IS NULL WHERE "file_link"."object_id" = "form"."id" AND "file"."is_public" = $2`,
    )
    expect(parameters).toEqual(["form", "t"])
  })

  it("keep the condition apart from a filter with OR, and after includeDeleted", () => {
    const query = forms.form.pluck(form =>
      form.visibleFields
        .where(or({ position: 1 }, { position: 2 }))
        .use(includeDeleted)
        .count(),
    )

    expect(query.toSQL().text).toContain(
      `WHERE "form_field"."form_id" = "form"."id" AND "form_field"."hidden_at" IS NOT DISTINCT FROM NULL AND ("form_field"."position" = $1 OR "form_field"."position" = $2)`,
    )
  })

  it("compare a constant with SQL = even when the type of its column replaces eq", () => {
    const code = t.integer.withOperators({
      eq: () => {
        throw new Error("The relation filter called eq")
      },
    })
    const pet = declareTable("pet", {
      ownerId: t.integer,
      code,
    })
    const owner = declareTable("owner", {
      id: t.integer,
    })
    const pets = defineSchema({ owner, pet }).$relations({
      owner: {
        pets: many(pet, { from: "id", to: "ownerId", where: { code: 7 } }),
      },
    })

    expect(pets.owner.pluck(owner => owner.pets.count()).toSQL().text).toContain(
      'WHERE "pet"."ownerId" = "owner"."id" AND "pet"."code" = $1',
    )
  })

  describePostgres("in PostgreSQL", ({ database, testTransaction, useTestFixture }) => {
    useTestFixture(() =>
      database.script(`
        CREATE SCHEMA conditions;
        CREATE TYPE conditions.rule_kind AS ENUM ('opening', 'closing');
        CREATE TABLE conditions.form (id integer PRIMARY KEY, name text);
        CREATE TABLE conditions.form_field (id integer PRIMARY KEY, form_id integer, position integer, hidden_at timestamptz, deleted_at timestamptz);
        CREATE TABLE conditions.rule (id integer PRIMARY KEY, form_id integer, kind conditions.rule_kind, message text, UNIQUE (form_id, kind));
        CREATE TABLE conditions.file (id integer PRIMARY KEY, name text, is_public boolean);
        CREATE TABLE conditions.file_link (object_type text, object_id integer, file_id integer, deleted_at timestamptz);
        INSERT INTO conditions.form VALUES (1, 'Survey'), (2, 'Contact'), (3, 'Empty');
        INSERT INTO conditions.form_field VALUES (1, 1, 1, NULL, NULL), (2, 1, 2, now(), NULL), (3, 1, 3, NULL, now()), (4, 1, 4, NULL, NULL), (5, 2, 1, NULL, NULL), (6, 2, 2, now(), now()), (7, 2, 8, now(), NULL), (8, 2, 9, now(), NULL);
        INSERT INTO conditions.rule VALUES (1, 1, 'opening', 'Hello'), (2, 1, 'closing', 'Thanks'), (3, 2, 'opening', 'Thanks');
        INSERT INTO conditions.file VALUES (1, 'a', true), (2, 'b', true), (3, 'c', false);
        INSERT INTO conditions.file_link VALUES ('form', 1, 1, NULL), ('form', 1, 3, NULL), ('user', 1, 2, NULL), ('form', 2, 2, NULL), ('form', 2, 1, now()), ('form', 3, 3, NULL), ('user', 3, 1, NULL);
      `),
    )

    const db = bindSchema(forms, database, { schemaName: "conditions" })

    it("select the records that match the condition, and null without the record of a relation one", async () => {
      const query = db.form.orderBy("id").select("id", form => ({
        fields: form.visibleFields.orderBy("id").pluck("id"),
        closingRule: form.closingRule.select("message"),
        files: form.publicFiles.orderBy("id").pluck("name"),
      }))

      expect(await testTransaction(async () => await query)).toEqual([
        { id: 1, fields: [1, 4], closingRule: { message: "Thanks" }, files: ["a"] },
        { id: 2, fields: [5], closingRule: null, files: ["b"] },
        { id: 3, fields: [], closingRule: null, files: [] },
      ])
    })

    it("keep the condition with the deleted records of the target", async () => {
      const query = db.form
        .orderBy("id")
        .pluck(form => form.visibleFields.use(includeDeleted).count())

      expect(await testTransaction(async () => await query)).toEqual([3, 1, 0])
    })

    it("filter, sort, and aggregate by the records that match the condition", async () => {
      const results = await testTransaction(async () => [
        await db.form.where({ closingRule: {} }).pluck("id"),
        await db.form
          .where(form => not(form.closingRule.exists()))
          .orderBy("id")
          .pluck("id"),
        await db.form.where({ publicFiles: { name: "b" } }).pluck("id"),
        await db.form.where({ visibleFields: { position: 2 } }).pluck("id"),
        await db.form.orderBy(form => form.visibleFields.count(), "id").pluck("id"),
        await db.form.orderBy("id").pluck(form => form.closingRule.get("message")),
        await db.form.max(form => form.visibleFields.max("position")),
      ])

      expect(results).toEqual([[1], [2, 3], [2], [], [3, 2, 1], ["Thanks", null, null], 4])
    })

    it("find and page the records that match the condition, also nested in the record of another relation", async () => {
      const query = db.rule.orderBy("id").select(rule => ({
        form: rule.form.select(form => ({
          hidden: form.visibleFields.find(2).optional().get("id"),
          page: form.visibleFields.orderBy("id").offset(1).select("id"),
          closingRule: form.closingRule.get("id"),
        })),
      }))

      expect(await testTransaction(async () => await query)).toEqual([
        { form: { hidden: undefined, page: [{ id: 4 }], closingRule: 2 } },
        { form: { hidden: undefined, page: [{ id: 4 }], closingRule: 2 } },
        { form: { hidden: undefined, page: [], closingRule: undefined } },
      ])
    })

    it("update and delete the rows chosen by the condition of a relation", async () => {
      const results = await testTransaction(async () => [
        await db.form.where({ closingRule: { message: "Thanks" } }).update({ name: "Closed" }),
        await db.form.where(form => not(form.publicFiles.exists())).delete(),
        await db.form.orderBy("id").pluck("name"),
      ])

      expect(results).toEqual([1, 1, ["Closed", "Contact"]])
    })

    it("tell NULL of a column of a composite type from a value whose fields are all NULL", async () => {
      const owner = declareTable("owner", {
        id: t.integer.primaryKey(),
      })
      const item = declareTable("item", {
        id: t.integer.primaryKey(),
        ownerId: t.integer.columnName("owner_id"),
        size: defineType({ sqlType: "size" }).nullable(),
      })
      const link = declareTable("link", {
        ownerId: t.integer.columnName("owner_id"),
        itemId: t.integer.columnName("item_id"),
        size: defineType({ sqlType: "size" }).nullable(),
      })
      const owners = defineSchema({ owner, item, link }).$relations({
        owner: {
          items: many(item, { from: "id", to: "ownerId", where: { size: null } }),
          linkedItems: many(item, {
            from: "id",
            through: { table: link, from: "ownerId", to: "itemId", where: { size: null } },
            to: "id",
          }),
        },
      })

      const selected = await testTransaction(async () => {
        await database.script(`
          CREATE TYPE conditions.size AS (width integer, height integer);
          CREATE TABLE conditions.owner (id integer PRIMARY KEY);
          CREATE TABLE conditions.item (id integer PRIMARY KEY, owner_id integer, size conditions.size);
          CREATE TABLE conditions.link (owner_id integer, item_id integer, size conditions.size);
          INSERT INTO conditions.owner VALUES (1);
          INSERT INTO conditions.item VALUES (1, 1, NULL), (2, 1, '(,)'), (3, 1, '(1,)'), (4, 1, '(1,2)');
          INSERT INTO conditions.link VALUES (1, 1, '(,)'), (1, 2, NULL), (1, 3, '(1,)'), (1, 4, '(1,2)');
        `)
        return bindSchema(owners, database, { schemaName: "conditions" }).owner.select(owner => ({
          items: owner.items.pluck("id"),
          linkedItems: owner.linkedItems.pluck("id"),
        }))
      })

      expect(selected).toEqual([{ items: [1], linkedItems: [2] }])
    })

    it("match a column of a composite type with a value", async () => {
      const size = defineType({ sqlType: "conditions.size", composite: true })
      const owner = declareTable("owner", {
        id: t.integer.primaryKey(),
      })
      const item = declareTable("item", {
        id: t.integer.primaryKey(),
        ownerId: t.integer.columnName("owner_id"),
        size: size.withOperators(equalityOperators),
      })
      const owners = defineSchema({ owner, item }).$relations({
        owner: {
          items: many(item, { from: "id", to: "ownerId", where: { size: "(1,2)" } }),
        },
      })

      const selected = await testTransaction(async () => {
        await database.script(`
          CREATE TYPE conditions.size AS (width integer, height integer);
          CREATE TABLE conditions.owner (id integer PRIMARY KEY);
          CREATE TABLE conditions.item (id integer PRIMARY KEY, owner_id integer, size conditions.size);
          INSERT INTO conditions.owner VALUES (1);
          INSERT INTO conditions.item VALUES (1, 1, '(1,2)'), (2, 1, '(2,1)');
        `)
        return bindSchema(owners, database, { schemaName: "conditions" }).owner.select(owner => ({
          items: owner.items.pluck("id"),
        }))
      })

      expect(selected).toEqual([{ items: [1] }])
    })
  })
})

describe("relation queries in the callbacks of values", () => {
  it("are scalar subqueries of get and pluck, correlated with the row, or EXISTS of a query of exists", () => {
    expect(schema.form.pluck(form => form.fields.count()).toSQL().text).toBe(
      'SELECT (SELECT count(*) AS "count" FROM "form_field" AS "form_field" WHERE "form_field"."form_id" = "form"."id") AS "value" FROM "form" AS "form"',
    )
    expect(schema.form.pluck(form => form.fields.exists()).toSQL().text).toBe(
      'SELECT EXISTS (SELECT FROM "form_field" AS "form_field" WHERE "form_field"."form_id" = "form"."id") AS "value" FROM "form" AS "form"',
    )
    expect(
      schema.field
        .where({ id: 1 })
        .get(field => field.form.get("name"))
        .toSQL().text,
    ).toBe(
      'SELECT (SELECT "form"."name" AS "name" FROM "form" AS "form" WHERE "form"."id" = "form_field"."form_id") AS "value" FROM "form_field" AS "form_field" WHERE "form_field"."id" = $1 LIMIT 1',
    )
  })

  it("are read by an aggregate from a derived source of the rows that it aggregates", () => {
    expect(schema.form.max(form => form.fields.count()).toSQL().text).toBe(
      'SELECT max("subquery"."value") AS "max" FROM (SELECT (SELECT count(*) AS "count" FROM "form_field" AS "form_field" WHERE "form_field"."form_id" = "form"."id") AS "value" FROM "form" AS "form") AS "subquery"',
    )
    expect(
      schema.field
        .orderBy({ id: "desc" })
        .stringAgg(field => field.form.get("name"), ",")
        .toSQL().text,
    ).toBe(
      'SELECT string_agg("subquery"."value", $1 ORDER BY "subquery"."$order1" DESC) AS "stringAgg" FROM (SELECT (SELECT "form"."name" AS "name" FROM "form" AS "form" WHERE "form"."id" = "form_field"."form_id") AS "value", "form_field"."id" AS "$order1" FROM "form_field" AS "form_field") AS "subquery"',
    )
  })

  it("sort by the projection of the value, which the statement evaluates once", () => {
    const query = schema.form
      .pluck(form => form.fields.count())
      .orderBy((_form, value) => desc(value))

    expect(query.toSQL().text).toBe(
      'SELECT (SELECT count(*) AS "count" FROM "form_field" AS "form_field" WHERE "form_field"."form_id" = "form"."id") AS "value" FROM "form" AS "form" ORDER BY 1 DESC',
    )
  })

  it("reject a query other than of one value", () => {
    const message = "An expression takes a query of one value"

    // @ts-expect-error A query of records is not of one value.
    expect(() => schema.field.take().get(field => field.form.select("id"))).toThrow(message)
    // @ts-expect-error A query of an array is not of one value.
    expect(() => schema.form.pluck(form => form.fields.pluck("id"))).toThrow(message)
    // @ts-expect-error A query of records is not of one value.
    expect(() => schema.form.max(form => form.fields)).toThrow(message)
  })

  it("are checked by a Db at any depth, as a nested query of a selection", () => {
    const { driver } = createRecordingDriver()
    const same = bindSchema(schema, createDatabase({ driver }))
    // The same tables and the same keys, but other relation definitions.
    const other = bindSchema(
      defineSchema({ form, field, option }).$relations({
        form: {
          fields: many(field, { from: "id", to: "formId" }),
        },
      }),
      createDatabase({ driver }),
    )
    const message = 'Relation "form.fields" is not part of the schema'

    expect(() => same.$compile(schema.form.pluck(form => form.fields.count()))).not.toThrow()
    expect(() => other.$compile(schema.form.pluck(form => form.fields.count()))).toThrow(message)
    expect(() => other.$compile(schema.form.max(form => form.fields.count()))).toThrow(message)
    const nested = schema.option.pluck(option => option.field.get(field => field.form.get("name")))
    // @ts-expect-error The schema of the Db lacks the relation.
    expect(() => other.$compile(nested)).toThrow(
      'Relation "option.field" is not part of the schema',
    )
  })

  it("keep the bound query of another Db out of the statement", () => {
    const { driver } = createRecordingDriver()
    const db = bindSchema(schema, createDatabase({ driver }))
    const other = bindSchema(schema, createDatabase({ driver }))

    expect(() => db.$compile(db.form.pluck(() => other.field.count()))).toThrow(
      "A query in an expression is bound to another Db",
    )
  })
})

describePostgres("in PostgreSQL", ({ database, testTransaction, useTestFixture }) => {
  useTestFixture(() =>
    database.script(`
      CREATE SCHEMA tenant_1;
      CREATE TABLE tenant_1.form (id integer, name text);
      CREATE TABLE tenant_1.form_field (id integer, form_id integer, label text, weight integer);
      CREATE TABLE tenant_1.field_option (id integer, field_id integer, value text);
      INSERT INTO tenant_1.form VALUES (1, 'Survey'), (2, 'Feedback'), (3, 'Empty');
      INSERT INTO tenant_1.form_field VALUES (1, 1, 'Name', 3), (2, 1, 'Email', 1), (3, 1, NULL, 2), (4, 2, 'Comment', 5);
      INSERT INTO tenant_1.field_option VALUES (1, 1, 'First'), (2, 1, 'Last'), (3, 4, 'Short');
      CREATE TABLE tenant_1.author (id integer, email text);
      CREATE TABLE tenant_1.biography (id integer, author_id integer, author_email text, text text);
      INSERT INTO tenant_1.author VALUES (1, 'ada@example.com'), (2, 'alan@example.com');
      INSERT INTO tenant_1.biography VALUES (1, 1, 'ada@example.com', 'Ada');
    `),
  )

  const db = bindSchema(schema, database, { schemaName: "tenant_1" })
  const forms = db.form.select("id").select(form => ({
    fields: form.fields.where(or({ label: "Name" }, { label: "Comment" })).select(field => ({
      label: field.label,
      weight: field.weight,
      options: field.options.pluck("value"),
    })),
    unlabeled: form.fields.where({ label: null }).pluck("id").take().optional(),
  }))

  it("selects the records of relations in the PostgreSQL schema of the Db, keeping parents without them", async () => {
    const rows = await testTransaction(() => db.$transaction(async () => await forms))

    expect(rows.toSorted((a, b) => a.id - b.id)).toEqual([
      {
        id: 1,
        fields: [
          {
            label: "Name",
            weight: { stars: 3 },
            options: expect.arrayContaining(["First", "Last"]),
          },
        ],
        unlabeled: 3,
      },
      {
        id: 2,
        fields: [{ label: "Comment", weight: { stars: 5 }, options: ["Short"] }],
        unlabeled: undefined,
      },
      { id: 3, fields: [], unlabeled: undefined },
    ])
  })

  it("returns ordered values of a helper on a table and its relation many", async () => {
    const labels = defineHelper(db.field, query =>
      query
        .where(field => field.id.gt(1))
        .orderBy({ id: "desc" })
        .pluck("label"),
    )
    const lastLabel = defineHelper(db.field, query =>
      query.orderBy({ id: "desc" }).get("label").optional(),
    )
    const query = db.form.orderBy("id").select("id", form => ({
      labels: form.fields.use(labels),
      last: form.fields.use(lastLabel),
    }))

    await testTransaction(async () => {
      expect(await db.field.select("id").use(labels)).toStrictEqual(["Comment", null, "Email"])
      expect(await query).toStrictEqual([
        { id: 1, labels: [null, "Email"], last: null },
        { id: 2, labels: ["Comment"], last: "Comment" },
        { id: 3, labels: [], last: undefined },
      ])
    })
  })

  // Orchid ORM confused a missing record and NULL of a value nested three levels deep: https://github.com/romeerez/orchid-orm/issues/830
  it("tells a missing related row from a NULL value at any depth and through a helper", async () => {
    const last = defineHelper(schema.field, field =>
      field.orderBy({ id: "desc" }).take().optional(),
    )
    const labels = db.form.orderBy("id").select(form => ({
      id: form.id,
      lastLabel: form.fields.orderBy({ id: "desc" }).get("label").optional(),
      lastHelped: form.fields.use(last).pluck("label"),
      fields: form.fields.orderBy("id").select(field => ({
        id: field.id,
        nextLabel: db.field
          .where(next => and(next.formId.eq(field.formId), next.id.gt(field.id)))
          .orderBy("id")
          .get("label")
          .optional(),
      })),
    }))

    expect(await testTransaction(async () => await labels)).toStrictEqual([
      {
        id: 1,
        lastLabel: null,
        lastHelped: null,
        fields: [
          { id: 1, nextLabel: "Email" },
          { id: 2, nextLabel: null },
          { id: 3, nextLabel: undefined },
        ],
      },
      {
        id: 2,
        lastLabel: "Comment",
        lastHelped: "Comment",
        fields: [{ id: 4, nextLabel: undefined }],
      },
      { id: 3, lastLabel: undefined, lastHelped: undefined, fields: [] },
    ])
  })

  // Orchid ORM unwrapped a relation value selected twice under one key twice: https://github.com/romeerez/orchid-orm/issues/792
  it("decodes a related value that a later selection replaces under its key once", async () => {
    const firstWeight = db.form.orderBy("id").select(form => ({
      id: form.id,
      weight: form.fields.orderBy("id").get("weight").optional(),
    }))
    const reselected = firstWeight.select(form => ({
      weight: form.fields.orderBy("id").get("weight").optional(),
    }))

    expect(await testTransaction(async () => await reselected)).toStrictEqual([
      { id: 1, weight: { stars: 3 } },
      { id: 2, weight: { stars: 5 } },
      { id: 3, weight: undefined },
    ])
  })

  it("selects the record of a relation one for each row, telling a record of NULL values from a missing one", async () => {
    const options = db.option.orderBy("id").select(option => ({
      id: option.id,
      field: option.field.select("label"),
      label: option.field.get("label"),
    }))

    const rows = await testTransaction(async () => {
      await database.script(
        "INSERT INTO tenant_1.field_option VALUES (4, 3, 'Other'), (5, 9, 'Orphan')",
      )
      return await options
    })

    expect(rows).toStrictEqual([
      { id: 1, field: { label: "Name" }, label: "Name" },
      { id: 2, field: { label: "Name" }, label: "Name" },
      { id: 3, field: { label: "Comment" }, label: "Comment" },
      { id: 4, field: { label: null }, label: null },
      { id: 5, field: null, label: undefined },
    ])
  })

  it("selects the record of a relation one by a unique key, and null without it", async () => {
    const authors = db.author.orderBy("id").select(author => ({
      id: author.id,
      biography: author.biography.select("text"),
    }))
    const biographies = db.biography.select(biography => ({
      author: biography.author.select("id"),
    }))

    const rows = await testTransaction(async () => [await authors, await biographies] as const)

    expect(rows).toStrictEqual([
      [
        { id: 1, biography: { text: "Ada" } },
        { id: 2, biography: null },
      ],
      [{ author: { id: 1 } }],
    ])
  })

  it("rejects a missing record of a required relation with the relation and the path of its field", async () => {
    const options = db.option.orderBy("id").select(option => ({
      field: option.field.select(field => ({
        form: field.form.select("name"),
      })),
    }))

    await testTransaction(async () => {
      await database.script(`
        INSERT INTO tenant_1.form_field VALUES (5, 9, 'Orphan', 1);
        INSERT INTO tenant_1.field_option VALUES (4, 5, 'Orphan');
      `)
      const rejection = Promise.resolve(options)
      await expect(rejection).rejects.toThrow(RequiredRelationError)
      await expect(rejection).rejects.toMatchObject({
        relation: "field.form",
        path: "[3].field.form",
      })
    })
  })

  it("rejects a missing record of a required relation after a filter and required with NotFoundError", async () => {
    const fields = db.field.select(field => ({
      form: field.form.where({ name: "Missing" }).required().select("name"),
    }))

    const rejection = testTransaction(async () => await fields)
    await expect(rejection).rejects.toThrow(NotFoundError)
    await expect(rejection).rejects.toMatchObject({ path: "[0].form" })
  })

  it("rejects several records of a relation one", async () => {
    const fields = db.field.select(field => ({
      form: field.form.select("name"),
    }))

    await testTransaction(async () => {
      await database.script("INSERT INTO tenant_1.form VALUES (1, 'Copy')")
      await expect(Promise.resolve(fields)).rejects.toMatchObject({ code: "21000" })
    })
  })

  it("nests relations one and many in each other", async () => {
    const fields = db.field.where({ id: 4 }).select(field => ({
      form: field.form.select(form => ({
        name: form.name,
        fields: form.fields.select(sibling => ({
          id: sibling.id,
          form: sibling.form.get("name"),
        })),
      })),
    }))

    expect(await testTransaction(async () => await fields)).toStrictEqual([
      { form: { name: "Feedback", fields: [{ id: 4, form: "Feedback" }] } },
    ])
  })

  it("nests relations without columns beside them, and sorts the records of each", async () => {
    const nested = db.form.orderBy("id").select(form => ({
      fields: form.fields.orderBy({ label: "desc nulls first" }).select(field => ({
        options: field.options.orderBy({ id: "desc" }).select("value"),
      })),
    }))

    expect(await testTransaction(async () => await nested)).toStrictEqual([
      {
        fields: [
          { options: [] },
          { options: [{ value: "Last" }, { value: "First" }] },
          { options: [] },
        ],
      },
      { fields: [{ options: [{ value: "Short" }] }] },
      { fields: [] },
    ])
  })

  // PostgreSQL assigns an aggregate whose arguments refer only to the sources of an enclosing query, such as of packed rows, to that query.
  it("keeps each related record when its fields or the order read only the parent", async () => {
    const names = db.form.orderBy("id").select(form => ({
      id: form.id,
      names: form.fields.select(() => ({ name: form.name })),
      sorted: form.fields.orderBy(() => form.name).select(),
      nested: form.fields.select(() => ({
        ownForm: db.form.where({ id: form.id }).select("name").take(),
      })),
    }))

    expect(await testTransaction(async () => await names)).toStrictEqual([
      {
        id: 1,
        names: [{ name: "Survey" }, { name: "Survey" }, { name: "Survey" }],
        sorted: [{}, {}, {}],
        nested: [
          { ownForm: { name: "Survey" } },
          { ownForm: { name: "Survey" } },
          { ownForm: { name: "Survey" } },
        ],
      },
      {
        id: 2,
        names: [{ name: "Feedback" }],
        sorted: [{}],
        nested: [{ ownForm: { name: "Feedback" } }],
      },
      { id: 3, names: [], sorted: [], nested: [] },
    ])
  })

  it("aggregates the related records in a query nested in them", async () => {
    const sums = db.form.where({ id: 1 }).select(form => ({
      fields: form.fields.select(field => ({
        options: db.option.where({ id: 1 }).select(() => ({ sum: sum(field.id) })),
      })),
    }))

    expect(await testTransaction(async () => await sums)).toEqual([
      { fields: [{ options: [{ sum: 6 }] }] },
    ])
  })

  it("sorts and paginates the records of a relation for each parent", async () => {
    const paginated = db.form.orderBy({ id: "desc" }).select(form => ({
      id: form.id,
      heaviest: form.fields.orderBy({ weight: "desc" }).limit(2).pluck("id"),
      labels: form.fields.orderBy({ label: "asc nulls first" }).offset(1).pluck("label"),
      second: form.fields.orderBy("id").offset(1).pluck("id").take().optional(),
    }))

    expect(await testTransaction(async () => await paginated)).toEqual([
      { id: 3, heaviest: [], labels: [], second: undefined },
      { id: 2, heaviest: [4], labels: [], second: undefined },
      { id: 1, heaviest: [1, 3], labels: ["Email", "Name"], second: 2 },
    ])
  })

  it("selects the related records of the rows of a page after an offset, also of a nested page after an offset", async () => {
    const pages = db.form
      .orderBy({ id: "desc" })
      .offset(2)
      .select(form => ({
        id: form.id,
        fields: form.fields
          .orderBy({ id: "desc" })
          .offset(1)
          .select(field => ({
            id: field.id,
            upper: field.label.upper(),
            options: field.options.orderBy("id").pluck("value"),
          })),
      }))
    const second = db.form
      .orderBy("id")
      .offset(1)
      .take()
      .select(form => ({
        id: form.id,
        labels: form.fields.orderBy("id").pluck("label"),
      }))

    expect(await testTransaction(async () => [await pages, await second])).toStrictEqual([
      [
        {
          id: 1,
          fields: [
            { id: 2, upper: "EMAIL", options: [] },
            { id: 1, upper: "NAME", options: ["First", "Last"] },
          ],
        },
      ],
      { id: 2, labels: ["Comment"] },
    ])
  })

  it("filters records by whether related records exist, also negated, of a query that a helper prepares, and of an independent query", async () => {
    const labeled = defineHelper(schema.field, (field, label: string) => field.where({ label }))
    const ids = (query: typeof db.form) => query.orderBy("id").pluck("id")

    const results = await testTransaction(async () => [
      await ids(db.form.where(form => form.fields.exists())),
      await ids(db.form.where(form => not(form.fields.exists()))),
      await ids(db.form.where(form => form.fields.use(labeled, "Comment").exists())),
      await ids(db.form.where(() => db.option.where({ value: "Short" }).exists())),
      await ids(db.form.where(() => db.option.where({ value: "Long" }).exists())),
      await db.field.where(field => field.form.get(form => form.name.eq("Feedback"))).pluck("id"),
    ])

    expect(results).toEqual([[1, 2], [3], [2], [1, 2, 3], [], [4]])
  })

  it("filters, updates, and deletes records by an object of the values of a related record, one record matching all of them", async () => {
    const ids = (query: typeof db.form) => query.orderBy("id").pluck("id")

    const results = await testTransaction(async () => [
      await ids(db.form.where({ fields: { label: "Name" } })),
      await ids(db.form.where({ fields: { label: "Name", id: 2 } })),
      await ids(db.form.where(and({ fields: { label: "Name" } }, { fields: { label: "Email" } }))),
      await ids(db.form.where({ fields: { label: null } })),
      await ids(db.form.where(not({ fields: { label: "Name" } }))),
      await ids(db.form.where(not({ fields: {} }))),
      await ids(db.form.where({ fields: { options: { value: "Short" } } })),
      await db.option
        .where({ field: { form: { name: "Survey" } } })
        .orderBy("id")
        .pluck("id"),
      await db.author.where({ biography: {} }).pluck("id"),
      await db.form.where({ fields: { label: "Comment" } }).update({ name: "Commented" }),
      await db.form.where({ name: "Commented" }).pluck("id"),
      await db.form.where(not({ fields: {} })).delete(),
      await ids(db.form),
    ])

    expect(results).toEqual([[1], [], [1], [1], [2, 3], [3], [2], [1, 2], [1], 1, [2], 1, [1, 2]])
  })

  it("compares with the value of a query of one value, NULL without its row, and replaces NULL with it", async () => {
    const results = await testTransaction(async () => [
      // The last field of each form.
      await db.field
        .where(field => field.id.eq(db.field.where({ formId: field.formId }).max("id")))
        .orderBy("id")
        .pluck("id"),
      await db.field.where({ formId: db.form.where({ name: "Feedback" }).get("id") }).pluck("id"),
      await db.field.where({ formId: db.form.where({ name: "Missing" }).get("id") }).pluck("id"),
      await db.form
        .where(form => form.id.in([db.field.find(4).get("formId"), 3]))
        .orderBy("id")
        .pluck("id"),
      await db.form.orderBy("id").select(form => ({
        label: form.fields.min("label").coalesce(db.form.find(form.id).get("name")),
      })),
    ])

    expect(results).toEqual([
      [3, 4],
      [4],
      [],
      [2, 3],
      [{ label: "Email" }, { label: "Comment" }, { label: "Empty" }],
    ])
  })

  it("applies operators to the value of a query, NULL without its row, in filters, sort keys, and selected fields", async () => {
    const results = await testTransaction(async () => [
      await db.form
        .where(form => form.fields.count().expr().gt(1))
        .orderBy("id")
        .pluck("id"),
      await db.field
        .where(field => field.form.get("name").expr().ilike("feed%"))
        .orderBy("id")
        .pluck("id"),
      // A form without fields and a field without a label, whose minimum is NULL.
      await db.form
        .where(form => form.fields.min("label").expr().isNull())
        .orderBy("id")
        .pluck("id"),
      // A sum and an average, whose values PostgreSQL types as `bigint` and `numeric`, which type the parameters.
      await db.form
        .where(form => form.fields.sum("id").expr().gte(4))
        .orderBy("id")
        .pluck("id"),
      await db.form
        .where(form => form.fields.avg("id").expr().gt(2.5))
        .orderBy("id")
        .pluck("id"),
      await db.form.orderBy(form => desc(form.fields.count().expr())).pluck("id"),
      // The sort key of the selected field is its projection.
      await db.form
        .select(form => ({
          total: form.fields.count().expr(),
        }))
        .orderBy((_, selected) => desc(selected.total))
        .limit(1),
      await db.form.orderBy("id").select(form => ({
        fieldCount: form.fields.count().expr(),
        several: form.fields.count().expr().gt(1),
        firstId: form.fields.min("id").expr(),
        hasFields: form.fields.exists().expr(),
        firstLabel: form.fields.orderBy("id").get("label").expr(),
      })),
    ])

    expect(results).toEqual([
      [1],
      [4],
      [3],
      [1, 2],
      [2],
      [1, 2, 3],
      [{ total: 3 }],
      [
        { fieldCount: 3, several: true, firstId: 1, hasFields: true, firstLabel: "Name" },
        { fieldCount: 1, several: false, firstId: 4, hasFields: true, firstLabel: "Comment" },
        { fieldCount: 0, several: false, firstId: null, hasFields: false, firstLabel: null },
      ],
    ])
  })

  it("filters by the values of a query with in, NULL among them matching no record", async () => {
    const results = await testTransaction(async () => [
      // The forms that have a field with options.
      await db.form
        .where(form => form.id.in(db.field.where(field => field.options.exists()).pluck("formId")))
        .orderBy("id")
        .pluck("id"),
      await db.field
        .where(field => field.label.in(db.field.where({ formId: 1 }).pluck("label")))
        .orderBy("id")
        .pluck("id"),
      // The fields of the first 2 forms by name.
      await db.field
        .where(field => field.formId.in(db.form.orderBy("name").limit(2).pluck("id")))
        .pluck("id"),
      await db.form.orderBy("id").select(form => ({
        withOptions: form.fields
          .where(field => field.id.in(db.option.pluck("fieldId")))
          .pluck("id"),
      })),
      await db.field
        .where(field => field.formId.in(db.form.where({ name: "Feedback" }).pluck("id")))
        .update({ label: "Note" })
        .pluck("label"),
    ])

    expect(results).toEqual([
      [1, 2],
      [1, 2],
      [4],
      [{ withOptions: [1] }, { withOptions: [4] }, { withOptions: [] }],
      ["Note"],
    ])
  })

  it("filters by queries in SQL fragments, as subqueries or as their values, also in a statement of SQL text", async () => {
    const results = await testTransaction(async () => [
      await db.form.where(form => sql`EXISTS ${form.fields.where({ label: null })}`).pluck("id"),
      await db.form.where(form => sql`NOT EXISTS (${form.fields})`).pluck("id"),
      await db.field
        .where(
          field => sql`${field.formId} = ANY ${db.form.where({ name: "Feedback" }).pluck("id")}`,
        )
        .pluck("id"),
      await db.form.where(form => sql`${form.fields.count()} > ${1}`).pluck("id"),
      await db.form.where(form => sql`NOT ${form.fields.exists()}`).pluck("id"),
      await db.$query`
        SELECT count(*) FROM ${db.field.where({ formId: 1 }).select("id", "label")} AS field (id, label)
        WHERE label IS NOT NULL
      `.get(t.integer),
    ])

    expect(results).toEqual([[1], [3], [4], [1], [3], 2])
  })

  it("selects whether related records exist for each row, also of a page after an offset, and a condition of get, null without its row", async () => {
    const labeled = defineHelper(schema.field, (field, label: string) => field.where({ label }))
    const query = db.form
      .orderBy("id")
      .select("id")
      .select(form => ({
        hasFields: form.fields.exists(),
        hasEmail: form.fields.use(labeled, "Email").exists(),
        empty: not(form.fields.exists()),
        emailLabeled: not(form.fields.use(labeled, "Email").get(field => field.label.isNull())),
      }))

    const results = await testTransaction(async () => [await query, await query.limit(1).offset(1)])

    expect(results).toEqual([
      [
        { id: 1, hasFields: true, hasEmail: true, empty: false, emailLabeled: true },
        { id: 2, hasFields: true, hasEmail: false, empty: false, emailLabeled: null },
        { id: 3, hasFields: false, hasEmail: false, empty: true, emailLabeled: null },
      ],
      [{ id: 2, hasFields: true, hasEmail: false, empty: false, emailLabeled: null }],
    ])
  })

  it("counts the records of a relation for each parent, also of a page", async () => {
    const counted = db.form.orderBy("id").select(form => ({
      id: form.id,
      fieldCount: form.fields.count(),
      labeledCount: form.fields.where(not({ label: null })).count(),
      pageCount: form.fields.orderBy("id").limit(2).offset(1).count(),
    }))

    expect(await testTransaction(async () => await counted)).toEqual([
      { id: 1, fieldCount: 3, labeledCount: 2, pageCount: 2 },
      { id: 2, fieldCount: 1, labeledCount: 1, pageCount: 0 },
      { id: 3, fieldCount: 0, labeledCount: 0, pageCount: 0 },
    ])
  })

  it("sorts by an aggregate of related records, by whether they exist, and by a value of a related record, also by a selected field of an aggregate of a page", async () => {
    const results = await testTransaction(async () => [
      await db.form.orderBy(form => form.fields.count()).pluck("id"),
      await db.form.orderBy(form => [desc(form.fields.exists()), desc(form.id)]).pluck("id"),
      await db.field.orderBy(field => field.form.get("name"), "id").pluck("id"),
      await db.form
        .select(form => ({
          id: form.id,
          fieldCount: form.fields.count(),
        }))
        .orderBy((_form, selected) => desc(selected.fieldCount))
        .offset(1),
    ])

    expect(results).toEqual([
      [3, 2, 1],
      [2, 1, 3],
      [4, 1, 2, 3],
      [
        { id: 2, fieldCount: 1 },
        { id: 3, fieldCount: 0 },
      ],
    ])
  })

  it("reverses the order of forms by field count or first field without reversing the fields", async () => {
    const byCount = db.form.orderBy(form => [form.fields.count(), form.id]).pluck("id")
    const byFirstField = db.form
      .orderBy(form => [form.fields.orderBy("id").get("id"), form.id])
      .select("id")
      .map(row => row.id)

    await testTransaction(async () => {
      // Forms 1 and 2 tie on count, and form 2 has both the lowest and the highest field ID.
      await database.script(`
        INSERT INTO tenant_1.form_field VALUES (0, 2, 'First', 1), (5, 2, 'Last', 1)
      `)
      expect(await reverseOrderBy(byCount)).toEqual([2, 1, 3])
      expect(await reverseOrderBy(byFirstField)).toEqual([3, 1, 2])
    })
  })

  it("aggregates the records of a relation for each parent by the type of their values, also of a page in the order of the relation, replacing NULL with a fallback", async () => {
    const aggregated = db.form.orderBy("id").select(form => ({
      id: form.id,
      heaviest: form.fields.max("weight"),
      totalWeight: form.fields.sum("weight"),
      averageWeight: form.fields.avg("weight"),
      labels: form.fields.orderBy({ weight: "desc" }).stringAgg("label", ", "),
      lightestLabels: form.fields.orderBy("weight").limit(2).stringAgg("label", ", "),
      hasUnlabeled: form.fields.some(field => field.label.isNull()),
      heaviestOrNone: form.fields.max("weight").coalesce({ stars: 0 }),
      lastFieldOrForm: form.fields.max("id").coalesce(form.id),
      formIdPerField: form.fields.sum(() => form.id),
    }))

    expect(await testTransaction(async () => await aggregated)).toEqual([
      {
        id: 1,
        heaviest: { stars: 3 },
        totalWeight: { stars: 6 },
        averageWeight: { stars: 2 },
        labels: "Name, Email",
        lightestLabels: "Email",
        hasUnlabeled: true,
        heaviestOrNone: { stars: 3 },
        lastFieldOrForm: 3,
        formIdPerField: 3,
      },
      {
        id: 2,
        heaviest: { stars: 5 },
        totalWeight: { stars: 5 },
        averageWeight: { stars: 5 },
        labels: "Comment",
        lightestLabels: "Comment",
        hasUnlabeled: false,
        heaviestOrNone: { stars: 5 },
        lastFieldOrForm: 4,
        formIdPerField: 2,
      },
      {
        id: 3,
        heaviest: null,
        totalWeight: null,
        averageWeight: null,
        labels: null,
        lightestLabels: null,
        hasUnlabeled: null,
        heaviestOrNone: { stars: 0 },
        lastFieldOrForm: 3,
        formIdPerField: null,
      },
    ])
  })

  it("counts the record of a relation one, and the records of a relation inside a page of nested rows", async () => {
    const fields = db.field.orderBy("id").select(field => ({
      id: field.id,
      formCount: field.form.count(),
      surveyCount: field.form.where({ name: "Survey" }).count(),
    }))
    const forms = db.form.orderBy("id").select(form => ({
      id: form.id,
      fields: form.fields
        .orderBy("id")
        .limit(1)
        .select(field => ({
          id: field.id,
          optionCount: field.options.count(),
        })),
    }))

    expect(await testTransaction(async () => [await fields, await forms])).toEqual([
      [
        { id: 1, formCount: 1, surveyCount: 1 },
        { id: 2, formCount: 1, surveyCount: 1 },
        { id: 3, formCount: 1, surveyCount: 1 },
        { id: 4, formCount: 1, surveyCount: 0 },
      ],
      [
        { id: 1, fields: [{ id: 1, optionCount: 2 }] },
        { id: 2, fields: [{ id: 4, optionCount: 1 }] },
        { id: 3, fields: [] },
      ],
    ])
  })

  describe("in the callbacks of values", () => {
    it("gives the value of a relation for each row, NULL without its row", async () => {
      const values = await testTransaction(async () => ({
        counts: await db.form.orderBy("id").pluck(form => form.fields.count()),
        filled: await db.form.orderBy("id").pluck(form => form.fields.exists()),
        name: await db.field.find(4).get(field => field.form.get("name")),
        first: await db.form.find(1).get(form => form.fields.orderBy("id").get("label")),
        missing: await db.form.find(3).get(form => form.fields.orderBy("id").get("label")),
        decoded: await db.form.find(2).get(form => form.fields.max("weight")),
      }))

      expect(values).toEqual({
        counts: [3, 1, 0],
        filled: [true, true, false],
        name: "Feedback",
        first: "Name",
        missing: null,
        decoded: { stars: 5 },
      })
    })

    it("aggregates the values of a relation over the rows of the query", async () => {
      const values = await testTransaction(async () => ({
        max: await db.form.max(form => form.fields.count()),
        sum: await db.form.sum(form => form.fields.count()),
        count: await db.form.count(form => form.fields.max("id")),
        distinct: await db.field.countDistinct(field => field.form.get("name")),
        every: await db.field.every(field => field.options.exists()),
        some: await db.field.some(field => field.options.exists()),
        joined: await db.field
          .orderBy({ id: "desc" })
          .stringAgg(field => field.form.get("name"), ","),
        page: await db.field
          .orderBy("id")
          .limit(2)
          .offset(1)
          .max(field => field.options.count()),
      }))

      expect(values).toEqual({
        max: 3,
        sum: 4,
        count: 2,
        distinct: 2,
        every: false,
        some: true,
        joined: "Feedback,Survey,Survey,Survey",
        page: 0,
      })
    })

    it("sorts and pages by the value, also of nested rows", async () => {
      const values = await testTransaction(async () => ({
        sorted: await db.form
          .pluck(form => form.fields.count())
          .orderBy((_form, value) => desc(value)),
        nested: await db.form.orderBy("id").select(form => ({
          byId: form.fields.orderBy({ id: "desc" }).pluck(field => field.options.count()),
          byValue: form.fields
            .pluck(field => field.options.count())
            .orderBy((_field, value) => desc(value)),
          page: form.fields
            .orderBy("id")
            .limit(1)
            .offset(1)
            .pluck(field => field.options.exists()),
          top: form.fields.max(field => field.options.count()),
        })),
      }))

      expect(values).toEqual({
        sorted: [3, 1, 0],
        nested: [
          { byId: [0, 0, 2], byValue: [2, 0, 0], page: [false], top: 2 },
          { byId: [1], byValue: [1], page: [], top: 1 },
          { byId: [], byValue: [], page: [], top: null },
        ],
      })
    })

    it("reads a relation at any depth of the callback", async () => {
      const optionCounts = await testTransaction(
        async () =>
          await db.form
            .orderBy("id")
            .pluck(form => form.fields.sum(field => field.options.count())),
      )

      expect(optionCounts).toEqual([2, 1, null])
    })

    it("gives a value or an aggregate of the records related to a record of a relation one, by nested callbacks of get", async () => {
      const query = db.option.orderBy("id").select("id", option => ({
        formName: option.field.get(field => field.form.get("name")),
        idSum: option.field.get(field => field.form.get(form => form.fields.sum("id"))),
      }))

      expect(await testTransaction(async () => await query)).toEqual([
        { id: 1, formName: "Survey", idSum: 6 },
        { id: 2, formName: "Survey", idSum: 6 },
        { id: 3, formName: "Feedback", idSum: 4 },
      ])
    })
  })

  describe("of tables and fields with long names", () => {
    // PostgreSQL keeps 63 bytes of an identifier: the ASCII name takes all of them, and the Cyrillic one takes 61 bytes in UTF-8, while kern-orm counts each of its characters as 4 bytes, the most in a server encoding.
    const tableNames = [`category_${"x".repeat(54)}`, "категория_товаров_каталога_лавки"]
    // Keys that differ only after 63 bytes, and a Cyrillic key of 72 bytes in UTF-8.
    const prefix = "k".repeat(63)
    const subcategoriesKey = "подкатегории".repeat(3)

    useTestFixture(() =>
      database.script(
        tableNames
          .map(
            name => `
              CREATE TABLE tenant_1."${name}" (id integer, parent_id integer);
              INSERT INTO tenant_1."${name}" VALUES (1, NULL), (2, 1), (3, 1), (4, 2);
            `,
          )
          .join(""),
      ),
    )

    it("selects the records of a relation of a table to itself into fields whose keys differ only after 63 bytes, sorted and paginated at any depth", async () => {
      const queries = tableNames.map(name => {
        const category = declareTable(name, {
          id: t.integer.primaryKey(),
          parentId: t.integer.nullable().columnName("parent_id"),
        })
        const tree = defineSchema({ category }).$relations({
          category: {
            parent: one(category, { from: "parentId", to: "id" }),
            children: many(category, { from: "id", to: "parentId" }),
          },
        })
        return bindSchema(tree, database, { schemaName: "tenant_1" })
          .category.where({ parentId: null })
          .select(category => ({
            [`${prefix}First`]: category.children
              .orderBy("id")
              .limit(2)
              .select(child => ({
                [`${prefix}Parent`]: child.parent.get("id"),
                [subcategoriesKey]: child.children.orderBy({ id: "desc" }).pluck("id"),
              })),
            [`${prefix}Descending`]: category.children.orderBy({ id: "desc" }).pluck("id"),
            [`${prefix}Count`]: category.children.count(),
          }))
      })

      const results = await testTransaction(() =>
        Promise.all(queries.map(async query => await query)),
      )

      for (const result of results) {
        expect(result).toStrictEqual([
          {
            [`${prefix}First`]: [
              { [`${prefix}Parent`]: 1, [subcategoriesKey]: [4] },
              { [`${prefix}Parent`]: 1, [subcategoriesKey]: [] },
            ],
            [`${prefix}Descending`]: [3, 2],
            [`${prefix}Count`]: 2,
          },
        ])
      }
    })
  })
})
