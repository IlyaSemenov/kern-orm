// Instantiations that one more query adds to a consumer that already runs a query of each kind on other columns: the cost of each further query of an application.
// The count in `.types([...])` is the one that `bun run --cwd benchmarks bench:types -u` wrote; a run prints the change from it.

import { bench } from "@ark/attest"
import type { DbOf } from "kern-orm"
import {
  aliasOf,
  avg,
  caseWhen,
  cast,
  coalesce,
  columnsOf,
  count,
  declareRows,
  defineHelper,
  desc,
  greatest,
  matches,
  max,
  min,
  not,
  rowsOf,
  stringAgg,
  sum,
} from "kern-orm"
import * as t from "kern-orm/types"

import { eventsDb, formsDb, formsSchema, settingsDb, storeDb, tenantDb } from "./fixture.ts"

// Code shared by several Dbs runs queries on a Db typed by the shared schema.
const sharedDb: DbOf<typeof formsSchema> = tenantDb

const withLabel = defineHelper(formsSchema.field, field => field.select("label"))
const withPositions = defineHelper(formsSchema.form, form =>
  form.select(columns => ({
    positions: columns.fields.pluck("position"),
  })),
)
const withName = defineHelper(formsSchema.form, form => form.select("name"))
const withFieldIds = defineHelper(formsSchema.form, form =>
  form.select(columns => ({
    fieldIds: columns.fields.pluck("id"),
  })),
)
const pluckLabels = defineHelper(formsSchema.field, field => field.pluck("label"))
const pluckNames = defineHelper(formsSchema.form, form => form.pluck("name"))
const withMappedLabel = defineHelper(formsSchema.field, field =>
  field.select("label").map(row => row.label.length),
)
const withMappedName = defineHelper(formsSchema.form, form =>
  form.select("name").map(row => row.name.length),
)
const withMappedField = defineHelper(formsSchema.form, form =>
  form.select("name").map(row => ({ ...row, length: row.name.length })),
)
const withNestedRecord = defineHelper(formsSchema.form, form =>
  form.select("name").map(row => ({ record: row, length: row.name.length })),
)

bench.baseline(async () => {
  await tenantDb.form.where({ name: "baseline" }).pluck("id")
  // Another table and other fields, as for the references below.
  await storeDb.$query`SELECT`.select({
    brand: columnsOf(aliasOf(storeDb.brand, "b"), ["id"]).nullable(),
    total: t.integer,
  })
  rowsOf(declareRows({ label: t.text }), "b").label.eq("baseline")
  await tenantDb.field.where(field => field.label.eq("baseline")).pluck("id")
  await tenantDb.field.whereDefined({ label: "baseline" }).pluck("id")
  await tenantDb.field.orderBy("position").after({ position: 0 }).pluck("id")
  // Another table, since reading the references instantiates the columns of the table, which the other benchmarks count.
  await storeDb.brand.where(brand => matches(brand, { name: "baseline" })).pluck("id")
  await tenantDb.field.pluck(field => field.label.lower())
  await eventsDb.event.where({ actor: "baseline" }).pluck("id")
  await storeDb.stock.where(stock => stock.quantity.sub(1).gt(0)).pluck("id")
  await tenantDb.field.find("baseline").get(field => field.label.lower())
  await tenantDb.field.where({ label: "baseline" }).max(field => field.label.lower())
  await tenantDb.field.pluck(field => field.answers.count())
  await tenantDb.field.where({ label: "baseline" }).max(field => field.answers.count())
  await tenantDb.field.select(field => ({
    total: count(),
    last: max(field.position),
  }))
  await tenantDb.field.select(field => ({
    labelled: count({ filter: field.label.eq("baseline") }),
    labels: stringAgg(field.label, ", ", { orderBy: field.position }),
  }))
  await tenantDb.field
    .groupBy("position")
    .having(() => count().gt(0))
    .pluck("position")
  await tenantDb.field
    .select(field => ({
      position: field.position,
      positions: count(),
    }))
    .groupBy("position")
    .having((_field, selected) => selected.positions.gt(0))
  // Other aggregate functions than those of the benchmarks of groups, which `sum` and `max` of other benchmarks would otherwise share.
  await tenantDb.field.groupBy("label").select(field => ({
    label: field.label,
    first: min(field.label),
    average: avg(field.position),
  }))
  await tenantDb.field.groupBy("label").pluck(field => avg(field.position))
  await tenantDb.field.distinctOn("position").pluck("position")
  await tenantDb.field.select("position").distinctOn((_field, selected) => selected.position)
  await formsDb.$execute(
    formsSchema.form
      .where({ name: "baseline" })
      .select("id", "published")
      .select(form => ({
        heading: form.name,
      }))
      .take(),
  )
  await sharedDb.$execute(
    formsSchema.form
      .where({ name: "baseline" })
      .select("id", "published")
      .select(form => ({
        heading: form.name,
      }))
      .take(),
  )
  await tenantDb.$execute(
    formsSchema.form
      .where({ name: "baseline" })
      .select("name")
      .select(form => ({
        fields: form.fields.select("id"),
      })),
  )
  await tenantDb.$execute(
    formsSchema.field
      .where({ label: "baseline" })
      .select("label")
      .select(field => ({
        form: field.form.select("id"),
      })),
  )
  await tenantDb.$execute(
    formsSchema.field
      .where({ label: "baseline" })
      .select("label")
      .select(field => ({
        form: field.form.where({ name: "baseline" }).select("id"),
      })),
  )
  await tenantDb.field.select("label", field => ({
    isFirst: field.position.eq(0),
  }))
  await tenantDb.field.find("baseline").select("label")
  await tenantDb.field.findBy({ id: "baseline" }).select("label")
  await tenantDb.field.where({ label: "baseline" }).count()
  await tenantDb.field.where({ label: "baseline" }).max("position")
  await tenantDb.field.where({ label: "baseline" }).min("label").coalesce("baseline")
  await tenantDb.field.pluck(field => coalesce(field.position, 1))
  await tenantDb.field.select(field => ({
    value: greatest(field.answers.count(), field.position),
  }))
  await tenantDb.field.pluck(field => cast(field.position, t.text))
  await tenantDb.field.pluck(field => caseWhen(t.integer, [[field.label.eq("baseline"), 1]], 0))
  await tenantDb.field.where({ label: "baseline" }).exists()
  await tenantDb.field.where({ answers: { value: "baseline" } }).pluck("id")
  await tenantDb.field
    .where(field => field.answers.where({ value: "baseline" }).exists())
    .pluck("id")
  await tenantDb.field.where(field => not(field.answers.exists())).pluck("id")
  await tenantDb.field
    .where({ label: tenantDb.answer.where({ value: "baseline" }).get("value") })
    .pluck("id")
  await tenantDb.field.where(field => field.position.lt(field.answers.count())).pluck("id")
  await storeDb.brand.where(brand => brand.products.count().expr().gt(1)).pluck("id")
  await storeDb.supplier.orderBy(supplier => desc(supplier.email)).pluck("name")
  await storeDb.supplier.orderBy(() => desc(storeDb.review.count())).pluck("email")
  await storeDb.supplier
    .select("id", supplier => ({
      baseline: supplier.email,
    }))
    .orderBy({ baseline: "desc" }, "id")
    .after({ baseline: "baseline", id: "baseline" })
  await storeDb.product.orderBy(product => product.brand.get("name"), "id")
  await storeDb.supplier.where(supplier => supplier.id.in(["baseline"])).pluck("name")
  await storeDb.review
    .where(review => review.id.in(storeDb.supplier.where({ email: "baseline" }).pluck("id")))
    .pluck("productId")
  await tenantDb.$execute(
    formsSchema.field
      .where({ label: "baseline" })
      .select("label")
      .select(field => ({
        hasForm: field.form.exists(),
      })),
  )
  await tenantDb.field
    .where({ label: "baseline" })
    .select("id")
    .map(field => field.id)
  await tenantDb.field
    .where({ label: "baseline" })
    .pluck("id")
    .transform(ids => ids.length)
  await tenantDb.field.select(field => ({
    answerIds: field.answers.pluck("id").map(id => id.length),
  }))
  await tenantDb.field
    .where({ label: "baseline" })
    .select("id")
    .map(field => field.id)
    .where({ position: 1 })
  await tenantDb.field.use(withMappedLabel)
  await tenantDb.field
    .insert({ id: "baseline", formId: "baseline", position: 1, label: "baseline" })
    .use(withMappedLabel)
  await tenantDb.field
    .find("baseline")
    .delete()
    .transform(count => count === 1)
  await tenantDb.field.select("id").use(withLabel)
  await tenantDb.field.use(pluckLabels)
  await tenantDb.field
    .insert({ id: "baseline", formId: "baseline", position: 1, label: "baseline" })
    .use(withLabel)
  await tenantDb.form.select("published").use(withPositions)
  await tenantDb.$select({
    ids: tenantDb.form.pluck("id"),
    positions: tenantDb.field.pluck("position"),
  })
  await tenantDb.field
    .insert({ id: "baseline", formId: "baseline", position: 1, label: "baseline" })
    .get("id")
  await tenantDb.field
    .insert({ id: "baseline", formId: "baseline", position: 1, label: "baseline" })
    .onConflict("id")
    .doNothing()
    .get("id")
  await tenantDb.field
    .insert({ id: "baseline", formId: "baseline", position: 1, label: "baseline" })
    .onConflict("id")
    .doSelect()
    .get("id")
  await tenantDb.field
    .insert({ id: "baseline", formId: "baseline", position: 1, label: "baseline" })
    .onConflict("id")
    .merge("label")
  await tenantDb.field
    .insert({ id: "baseline", formId: "baseline", position: 1, label: "baseline" })
    .onConflict("id")
    .update((field, excluded) => ({
      label: excluded.label,
      position: field.position,
    }))
  await tenantDb.field
    .find("baseline")
    .upsert({ formId: "baseline", position: 1, label: "baseline" })
    .get("id")
  await settingsDb.settings.get("theme")
  await settingsDb.settings.upsert({ theme: "baseline" }).get("theme")
  await tenantDb.field.find("baseline").update({ label: "baseline" }).select("label", "position")
  await tenantDb.field.find("baseline").update({
    label: tenantDb.answer.min("value").coalesce("baseline"),
  })
  await tenantDb.field.find("baseline").update(field => ({
    label: field.label.lower(),
  }))
  await tenantDb.field
    .find("baseline")
    .delete()
    .get(field => field.label.lower())
  await tenantDb.$execute(formsSchema.field.where({ label: "baseline" }).delete().pluck("label"))
  await storeDb.customer
    .where({ email: "baseline" })
    .select("email")
    .select(customer => ({
      addresses: customer.addresses.select("street"),
      orders: customer.orders.select("id").select(order => ({
        address: order.address.select("city"),
        lines: order.lines.select("id").select(line => ({
          variant: line.variant.select("weight").select(variant => ({
            prices: variant.prices.select("amount"),
            stocks: variant.stocks.select("id").select(stock => ({
              warehouse: stock.warehouse.select("name"),
            })),
            product: variant.product.select("description").select(product => ({
              brand: product.brand.select("id"),
              category: product.category.select("id").select(category => ({
                parent: category.parent.select("id"),
              })),
            })),
          })),
        })),
      })),
    }))
  await storeDb.$transaction(async () => storeDb.brand.where({ name: "baseline" }).pluck("id"))
  await storeDb.$transaction(() => storeDb.brand.where({ name: "baseline" }).pluck("id"))
})

bench("bound query", async () => {
  await tenantDb.form.where({ published: true }).pluck("name")
}).types([274, "instantiations"])

bench("select of two column keys", async () => {
  await tenantDb.form.select("id", "name")
}).types([182, "instantiations"])

bench("select of a column key and a callback", async () => {
  await tenantDb.form.select("id", form => ({
    isSurvey: form.name.eq("Survey"),
  }))
}).types([462, "instantiations"])

bench("select of a column key followed by one of a callback", async () => {
  await tenantDb.form.select("id").select(form => ({
    isSurvey: form.name.eq("Survey"),
  }))
}).types([504, "instantiations"])

bench("filter of a callback", async () => {
  await tenantDb.form.where(form => form.name.eq("x")).pluck("name")
}).types([285, "instantiations"])

bench("filter of matches", async () => {
  await tenantDb.form.where(form => matches(form, { name: "x" })).pluck("name")
}).types([607, "instantiations"])

bench("filter of whereDefined", async () => {
  await tenantDb.form.whereDefined({ name: undefined }).pluck("name")
}).types([199, "instantiations"])

bench("filter of a computed column", async () => {
  await eventsDb.event.where({ kind: "created" }).pluck("title")
}).types([405, "instantiations"])

bench("select of all columns and a computed column", async () => {
  await eventsDb.event.select("*", "kind")
}).types([606, "instantiations"])

bench("select and order of a computed column", async () => {
  await eventsDb.event.orderBy("kind").select("title", "kind")
}).types([291, "instantiations"])

bench("find", async () => {
  await tenantDb.form.find("x").select("name")
}).types([240, "instantiations"])

bench("findBy", async () => {
  await tenantDb.form.findBy({ id: "x" }).select("name")
}).types([253, "instantiations"])

bench("query of a singleton table", async () => {
  await settingsDb.settings.get("locale")
}).types([118, "instantiations"])

bench("forUpdate", async () => {
  await tenantDb.form.find("x").select("name").forUpdate()
}).types([278, "instantiations"])

bench("count", async () => {
  await tenantDb.form.where({ name: "x" }).count()
}).types([132, "instantiations"])

bench("aggregate of a column", async () => {
  await tenantDb.form.where({ name: "x" }).max("name")
}).types([113, "instantiations"])

bench("aggregate with a fallback", async () => {
  await tenantDb.form.where({ name: "x" }).max("name").coalesce("x")
}).types([185, "instantiations"])

bench("function of a column", async () => {
  await tenantDb.form.pluck(form => coalesce(form.name, "x"))
}).types([249, "instantiations"])

bench("case conversion of a column", async () => {
  await tenantDb.form.pluck(form => form.name.lower())
}).types([188, "instantiations"])

bench("get of a callback", async () => {
  await tenantDb.form.find("x").get(form => form.name.lower())
}).types([298, "instantiations"])

bench("aggregate of a callback", async () => {
  await tenantDb.form.where({ name: "x" }).max(form => form.name.lower())
}).types([205, "instantiations"])

bench("value of an aggregate of a relation", async () => {
  await tenantDb.form.pluck(form => form.fields.count())
}).types([413, "instantiations"])

bench("aggregate of an aggregate of a relation", async () => {
  await tenantDb.form.where({ name: "x" }).max(form => form.fields.count())
}).types([457, "instantiations"])

bench("function of an aggregate of a relation and a value", async () => {
  await tenantDb.form.select(form => ({
    value: greatest(form.fields.count(), 1),
  }))
}).types([621, "instantiations"])

bench("cast of a column", async () => {
  await tenantDb.form.pluck(form => cast(form.name, t.integer))
}).types([275, "instantiations"])

bench("case of two branches", async () => {
  await tenantDb.form.pluck(form =>
    caseWhen(
      t.text,
      [
        [form.name.eq("x"), "a"],
        [form.published, form.name],
      ],
      "b",
    ),
  )
}).types([455, "instantiations"])

bench("count function", async () => {
  await tenantDb.form.select(() => ({
    total: count(),
  }))
}).types([189, "instantiations"])

bench("aggregate function of a column", async () => {
  await tenantDb.form.select(form => ({
    last: max(form.name),
  }))
}).types([227, "instantiations"])

bench("count function with a filter", async () => {
  await tenantDb.form.select(form => ({
    published: count({ filter: form.published }),
  }))
}).types([265, "instantiations"])

bench("stringAgg of a column in an order", async () => {
  await tenantDb.form.select(form => ({
    names: stringAgg(form.name, ", ", { orderBy: form.id }),
  }))
}).types([213, "instantiations"])

bench("operator of an aggregate function of an operator", async () => {
  await tenantDb.form.select(form => ({
    positive: sum(form.name.length()).gt(0),
  }))
}).types([479, "instantiations"])

bench("aggregate function of an aggregate of a relation", async () => {
  await tenantDb.form.select(form => ({
    most: max(form.fields.count()),
  }))
}).types([589, "instantiations"])

bench("groupBy of a column", async () => {
  await tenantDb.form.groupBy("name").select("name")
}).types([163, "instantiations"])

bench("groupBy of a selected field", async () => {
  await tenantDb.form
    .select(form => ({
      bucket: form.name.length(),
      total: count(),
    }))
    .groupBy((_form, selected) => selected.bucket)
}).types([549, "instantiations"])

bench("having of an aggregate", async () => {
  await tenantDb.form
    .groupBy("name")
    .having(() => count().gt(1))
    .pluck("name")
}).types([355, "instantiations"])

bench("having of a selected field", async () => {
  await tenantDb.form
    .select(form => ({
      name: form.name,
      total: count(),
    }))
    .groupBy("name")
    .having((_form, selected) => selected.total.gt(1))
}).types([826, "instantiations"])

bench("aggregate functions after groupBy", async () => {
  await tenantDb.form.groupBy("name").select(form => ({
    name: form.name,
    total: sum(form.name.length()),
    last: max(form.name),
  }))
}).types([519, "instantiations"])

bench("groupBy after a select of aggregate functions", async () => {
  await tenantDb.form
    .select(form => ({
      name: form.name,
      total: sum(form.name.length()),
      last: max(form.name),
    }))
    .groupBy("name")
}).types([653, "instantiations"])

bench("pluck of an aggregate function after groupBy", async () => {
  await tenantDb.form.groupBy("name").pluck(form => sum(form.name.length()))
}).types([469, "instantiations"])

bench("distinctOn of a column", async () => {
  await tenantDb.form.distinctOn("name").orderBy("name").select("id")
}).types([190, "instantiations"])

bench("distinctOn of a selected field", async () => {
  await tenantDb.form
    .select(form => ({
      bucket: form.name.length(),
      id: form.id,
    }))
    .distinctOn((_form, selected) => selected.bucket)
}).types([398, "instantiations"])

bench("exists", async () => {
  await tenantDb.form.where({ name: "x" }).exists()
}).types([132, "instantiations"])

bench("filter of an object of a relation", async () => {
  await tenantDb.form.where({ fields: { position: 1 } }).pluck("name")
}).types([205, "instantiations"])

bench("filter of exists of filtered records of a relation", async () => {
  await tenantDb.form.where(form => form.fields.where({ position: 1 }).exists()).pluck("name")
}).types([536, "instantiations"])

bench("filter of exists of a relation", async () => {
  await tenantDb.form.where(form => not(form.fields.exists())).pluck("name")
}).types([519, "instantiations"])

bench("filter of a value of a query", async () => {
  await tenantDb.field
    .where({ formId: tenantDb.form.where({ name: "x" }).get("id") })
    .pluck("label")
}).types([449, "instantiations"])

bench("filter of a list", async () => {
  await tenantDb.form.where(form => form.id.in(["x", "y"])).pluck("name")
}).types([320, "instantiations"])

bench("filter of the values of a query", async () => {
  await tenantDb.field
    .where(field => field.formId.in(tenantDb.form.where({ name: "x" }).pluck("id")))
    .pluck("label")
}).types([312, "instantiations"])

bench("comparison with an aggregate of a relation", async () => {
  await tenantDb.field.where(field => field.label.eq(field.answers.min("value"))).pluck("label")
}).types([496, "instantiations"])

bench("comparison of an aggregate of a relation", async () => {
  await tenantDb.form.where(form => form.fields.count().expr().gt(3)).pluck("name")
}).types([533, "instantiations"])

bench("order of a callback", async () => {
  await tenantDb.form.orderBy(form => desc(form.name)).pluck("name")
}).types([233, "instantiations"])

bench("order by an aggregate of a relation", async () => {
  await tenantDb.form.orderBy(form => desc(form.fields.count())).pluck("name")
}).types([376, "instantiations"])

bench("order by a relation and a column", async () => {
  await tenantDb.field.orderBy(field => field.form.get("name"), "position")
}).types([313, "instantiations"])

bench("order by a relation and a column in two calls", async () => {
  await tenantDb.field.orderBy(field => field.form.get("name")).orderBy("position")
}).types([313, "instantiations"])

bench("order by a selected field", async () => {
  await tenantDb.field
    .select("id", field => ({
      name: field.label,
    }))
    .orderBy({ name: "desc" }, "id")
}).types([572, "instantiations"])

bench("rows after the values of sort keys", async () => {
  await tenantDb.form.orderBy("name").after({ name: "x" }).pluck("name")
}).types([249, "instantiations"])

bench("rows after the value of a selected field", async () => {
  await tenantDb.field
    .select("id", field => ({
      name: field.label,
    }))
    .orderBy("name", "id")
    .after({ name: "x", id: "a" })
}).types([1056, "instantiations"])

bench("map of records", async () => {
  await tenantDb.form
    .where({ published: true })
    .select("id", "name")
    .map(form => form.name)
}).types([456, "instantiations"])

bench("filter after map of records", async () => {
  await tenantDb.form
    .select("id", "name")
    .map(form => form.name)
    .where({ published: true })
}).types([565, "instantiations"])

bench("transform of values", async () => {
  await tenantDb.form
    .where({ published: true })
    .pluck("name")
    .transform(names => names.length)
}).types([352, "instantiations"])

bench("relation many of map", async () => {
  await tenantDb.form.where({ id: "x" }).select(form => ({
    fields: form.fields.pluck("label").map(label => label.length),
  }))
}).types([656, "instantiations"])

bench("helper of map", async () => {
  await tenantDb.form.use(withMappedName)
}).types([1057, "instantiations"])

bench("helper of map that keeps the fields of a query", async () => {
  await tenantDb.form.select("id").use(withMappedField)
}).types([1742, "instantiations"])

bench("helper of map that nests the record of a query", async () => {
  await tenantDb.form.select("id").use(withNestedRecord)
}).types([1073, "instantiations"])

bench("insert with a helper of map", async () => {
  await tenantDb.form.insert({ id: "x", name: "x", published: true }).use(withMappedName)
}).types([1280, "instantiations"])

bench("transform of the number of the rows", async () => {
  await tenantDb.form
    .find("x")
    .delete()
    .transform(count => count > 0)
}).types([301, "instantiations"])

bench("helper", async () => {
  await tenantDb.form.select("id").use(withName)
}).types([1201, "instantiations"])

bench("helper of relations", async () => {
  await tenantDb.form.select("id").use(withFieldIds)
}).types([1337, "instantiations"])

bench("helper of pluck", async () => {
  await tenantDb.form.use(pluckNames)
}).types([959, "instantiations"])

bench("insert with a helper", async () => {
  await tenantDb.form.insert({ id: "x", name: "x", published: true }).use(withName)
}).types([1263, "instantiations"])

bench("unbound query", async () => {
  await formsDb.$execute(
    formsSchema.form
      .where({ id: "x" })
      .select("id", "name")
      .select(form => ({
        title: form.name,
      }))
      .take(),
  )
}).types([791, "instantiations"])

bench("unbound query on DbOf", async () => {
  await sharedDb.$execute(
    formsSchema.form
      .where({ id: "x" })
      .select("id", "name")
      .select(form => ({
        title: form.name,
      }))
      .take(),
  )
}).types([791, "instantiations"])

bench("relation many", async () => {
  await tenantDb.$execute(
    formsSchema.form
      .where({ id: "x" })
      .select("id")
      .select(form => ({
        fields: form.fields.select("label", "position"),
      })),
  )
}).types([839, "instantiations"])

bench("relation one", async () => {
  await tenantDb.$execute(
    formsSchema.field
      .where({ id: "x" })
      .select("id")
      .select(field => ({
        form: field.form.select("name", "published"),
      })),
  )
}).types([744, "instantiations"])

bench("exists of a relation", async () => {
  await tenantDb.$execute(
    formsSchema.form
      .where({ id: "x" })
      .select("id")
      .select(form => ({
        hasFields: form.fields.exists(),
      })),
  )
}).types([837, "instantiations"])

bench("filtered relation one", async () => {
  await tenantDb.$execute(
    formsSchema.field
      .where({ id: "x" })
      .select("id")
      .select(field => ({
        form: field.form.where({ published: true }).select("name", "published"),
      })),
  )
}).types([929, "instantiations"])

bench("root query of a deep relation graph", async () => {
  await storeDb.customer.where({ name: "x" }).select("name")
}).types([236, "instantiations"])

// Nests 6 levels of relations, from orders down to the parent category, with sibling relations on the way.
bench("query of a deep relation graph", async () => {
  await storeDb.customer
    .where({ name: "x" })
    .select("name")
    .select(customer => ({
      addresses: customer.addresses.select("city"),
      orders: customer.orders.select("placed").select(order => ({
        address: order.address.select("street"),
        lines: order.lines.select("quantity").select(line => ({
          variant: line.variant.select("sku").select(variant => ({
            prices: variant.prices.select("currency", "amount"),
            stocks: variant.stocks.select("quantity").select(stock => ({
              warehouse: stock.warehouse.select("city"),
            })),
            product: variant.product.select("name").select(product => ({
              brand: product.brand.select("name"),
              category: product.category.select("name").select(category => ({
                parent: category.parent.select("name"),
              })),
            })),
          })),
        })),
      })),
    }))
}).types([3548, "instantiations"])

bench("$select", async () => {
  await tenantDb.$select({
    names: tenantDb.form.pluck("name"),
    labels: tenantDb.field.pluck("label"),
  })
}).types([514, "instantiations"])

bench("insert", async () => {
  await tenantDb.form.insert({ id: "x", name: "x", published: true }).get("id")
}).types([645, "instantiations"])

bench("insert with onConflict", async () => {
  await tenantDb.form
    .insert({ id: "x", name: "x", published: true })
    .onConflict("id")
    .doNothing()
    .get("id")
}).types([765, "instantiations"])

bench("insert with doSelect", async () => {
  await tenantDb.form
    .insert({ id: "x", name: "x", published: true })
    .onConflict("id")
    .doSelect()
    .get("id")
}).types([767, "instantiations"])

bench("insert with merge", async () => {
  await tenantDb.form
    .insert({ id: "x", name: "x", published: true })
    .onConflict("id")
    .merge("name", "published")
}).types([692, "instantiations"])

bench("insert with update of a callback", async () => {
  await tenantDb.form
    .insert({ id: "x", name: "x", published: true })
    .onConflict("id")
    .update((form, excluded) => ({
      name: excluded.name,
      published: form.published,
    }))
}).types([915, "instantiations"])

bench("upsert", async () => {
  await tenantDb.form.find("x").upsert({ name: "x", published: true }).get("id")
}).types([566, "instantiations"])

bench("upsert of a singleton table", async () => {
  await settingsDb.settings.upsert({ locale: "x" }).get("id")
}).types([151, "instantiations"])

bench("update", async () => {
  await tenantDb.form.find("x").update({ name: "x" }).select("id", "name")
}).types([417, "instantiations"])

bench("update of a value of a query", async () => {
  await tenantDb.form.find("x").update({
    name: tenantDb.field.min("label").coalesce("x"),
  })
}).types([335, "instantiations"])

bench("update of a callback", async () => {
  await tenantDb.form.find("x").update(form => ({
    name: form.name.lower(),
  }))
}).types([304, "instantiations"])

bench("update of an increment", async () => {
  await tenantDb.field.find("x").update(field => ({
    position: field.position.add(1),
  }))
}).types([197, "instantiations"])

bench("update of an aggregate of a relation", async () => {
  await tenantDb.form.find("x").update(form => ({
    name: form.fields.min("label").coalesce("x"),
  }))
}).types([930, "instantiations"])

bench("delete with get of a callback", async () => {
  await tenantDb.form
    .find("x")
    .delete()
    .get(form => form.name.lower())
}).types([308, "instantiations"])

bench("unbound delete", async () => {
  await tenantDb.$execute(formsSchema.form.where({ name: "x" }).delete().pluck("id"))
}).types([248, "instantiations"])

bench("transaction of an async callback", async () => {
  await tenantDb.$transaction(async () => tenantDb.form.where({ published: true }).pluck("name"))
}).types([280, "instantiations"])

bench("transaction of a callback that returns a query", async () => {
  await tenantDb.$transaction(() => tenantDb.form.where({ published: true }).pluck("name"))
}).types([412, "instantiations"])

bench("query of SQL text of fields of types", async () => {
  await tenantDb.$query`SELECT`.select({
    id: t.uuid,
    name: t.text,
  })
}).types([87, "instantiations"])

bench("columns of a table", () => {
  columnsOf(tenantDb.form, "*")
}).types([54, "instantiations"])

bench("comparison of a column of an alias of a table", () => {
  aliasOf(tenantDb.form, "f").name.eq("Survey")
}).types([31, "instantiations"])

bench("comparison of a column of named rows", () => {
  rowsOf(declareRows({ name: t.text, claimId: t.bigint }), "s").name.eq("Survey")
}).types([72, "instantiations"])

bench("nullable columns of some columns of a table", () => {
  columnsOf(aliasOf(tenantDb.field, "d"), ["id", "label"]).nullable()
}).types([178, "instantiations"])

bench("query of SQL text of the columns of two tables", async () => {
  await tenantDb.$query`SELECT`.select({
    form: columnsOf(aliasOf(tenantDb.form, "f"), "*"),
    field: columnsOf(aliasOf(tenantDb.field, "d"), "*").nullable(),
    total: t.integer,
  })
}).types([216, "instantiations"])
