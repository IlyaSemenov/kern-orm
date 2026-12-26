// Instantiations that one more query with joins or over the rows of queries adds to a consumer that already runs a query of each kind on other tables, as `queries.bench.ts` counts them for the other queries.

import { bench } from "@ark/attest"
import { and, count, cte, defineHelper, fixed, from, matches, unionAll } from "kern-orm"

import { storeDb, tenantDb } from "./fixture.ts"

const joinBrand = defineHelper(storeDb.product, product =>
  product.join({ brand: storeDb.brand }, columns => columns.$joined.brand.id.eq(columns.brandId)),
)
const joinForm = defineHelper(tenantDb.field, field =>
  field.join({ form: tenantDb.form }, columns => columns.$joined.form.id.eq(columns.formId)),
)

bench.baseline(async () => {
  await storeDb.product
    .use(joinBrand)
    .where(product => product.$joined.brand.name.eq("baseline"))
    .select("id")
  await storeDb.product
    .join({ brand: storeDb.brand }, product => product.$joined.brand.id.eq(product.brandId))
    .where(product => product.$joined.brand.name.eq("baseline"))
    .select("id", product => ({
      brand: product.$joined.brand.name,
    }))
  await storeDb.product
    .leftJoin({ brand: storeDb.brand }, product =>
      and(
        product.$joined.brand.id.eq(product.brandId),
        matches(product.$joined.brand, { name: "baseline" }),
      ),
    )
    .select("id", product => ({
      brand: product.$joined.brand.name,
    }))
  await storeDb.product
    .join({ brand: from(storeDb.brand.select("id")) }, product =>
      product.$joined.brand.id.eq(product.brandId),
    )
    .select("id")
  await storeDb.brand
    .leftJoin(brand => ({
      last: from(brand.products.orderBy({ id: "desc" }).limit(3).select("id", "name")),
    }))
    .where(brand => brand.$joined.last.name.eq("baseline"))
    .select("id", brand => ({
      product: brand.$joined.last.name,
    }))
  await from(
    storeDb.product.groupBy("brandId").select("brandId", () => ({
      products: count(),
    })),
  )
    .where(row => row.products.gt(1))
    .select("brandId")
  const totals = cte(
    storeDb.product.groupBy("brandId").select("brandId", () => ({
      products: count(),
    })),
  )
  await from(totals)
    .where(row => row.products.eq(from(totals).max("products")))
    .select("brandId", "products")
  await storeDb.brand
    .leftJoin({ totals }, brand => brand.$joined.totals.brandId.eq(brand.id))
    .select("id", brand => ({
      products: brand.$joined.totals.products,
    }))
  await unionAll(storeDb.brand.select("id", "name"), storeDb.supplier.select("id", "name"))
    .where(row => row.name.eq("baseline"))
    .orderBy("id")
  await unionAll(
    storeDb.product.select("id", "brandId", product => ({
      kind: fixed("product"),
      brand: product.brand.select("name"),
    })),
    storeDb.supplier.select("id", "name", () => ({
      kind: fixed("supplier"),
    })),
  )
    .where(row => row.id.eq("baseline"))
    .orderBy("id")
  await storeDb.brand
    .where(brand => brand.name.eq("baseline"))
    .select("id", brand => ({
      label: brand.name,
    }))
})

bench("query without a join", async () => {
  await tenantDb.field
    .where(field => field.label.eq("a"))
    .select("id", field => ({
      form: field.label,
    }))
}).types([743, "instantiations"])

bench("join", async () => {
  await tenantDb.field
    .join({ form: tenantDb.form }, field => field.$joined.form.id.eq(field.formId))
    .where(field => field.$joined.form.name.eq("a"))
    .select("id", field => ({
      form: field.$joined.form.name,
    }))
}).types([1014, "instantiations"])

bench("leftJoin", async () => {
  await tenantDb.field
    .leftJoin({ form: tenantDb.form }, field => field.$joined.form.id.eq(field.formId))
    .where(field => field.$joined.form.name.eq("a"))
    .select("id", field => ({
      form: field.$joined.form.name,
    }))
}).types([1106, "instantiations"])

bench("leftJoin by a condition of matches", async () => {
  await tenantDb.field
    .leftJoin({ form: tenantDb.form }, field =>
      and(field.$joined.form.id.eq(field.formId), matches(field.$joined.form, { published: true })),
    )
    .where(field => field.$joined.form.name.eq("a"))
    .select("id", field => ({
      form: field.$joined.form.name,
    }))
}).types([1535, "instantiations"])

bench("three joins", async () => {
  await storeDb.orderLine
    .join({ order: storeDb.order }, line => line.$joined.order.id.eq(line.orderId))
    .join({ customer: storeDb.customer }, line =>
      line.$joined.customer.id.eq(line.$joined.order.customerId),
    )
    .leftJoin({ variant: storeDb.variant }, line => line.$joined.variant.id.eq(line.variantId))
    .select("id", line => ({
      customer: line.$joined.customer.name,
      sku: line.$joined.variant.sku,
    }))
}).types([1749, "instantiations"])

bench("helper of a join", async () => {
  await tenantDb.field
    .use(joinForm)
    .where(field => field.$joined.form.name.eq("a"))
    .select("id", field => ({
      form: field.$joined.form.name,
    }))
}).types([1993, "instantiations"])

bench("join of the rows of a query", async () => {
  await tenantDb.field
    .join({ form: from(tenantDb.form.where({ published: true }).select("id", "name")) }, field =>
      field.$joined.form.id.eq(field.formId),
    )
    .where(field => field.$joined.form.name.eq("a"))
    .select("id", field => ({
      form: field.$joined.form.name,
    }))
}).types([1986, "instantiations"])

bench("leftJoin of a callback", async () => {
  await tenantDb.form
    .leftJoin(form => ({
      last: from(form.fields.orderBy({ id: "desc" }).limit(3).select("id", "label")),
    }))
    .where(form => form.$joined.last.label.eq("a"))
    .select("id", form => ({
      label: form.$joined.last.label,
    }))
}).types([2391, "instantiations"])

bench("query over the rows of a query", async () => {
  await from(
    tenantDb.field.groupBy("formId").select("formId", () => ({
      total: count(),
    })),
  )
    .where(row => row.total.gt(1))
    .select("formId", "total")
}).types([1961, "instantiations"])

bench("two reads of the rows of cte", async () => {
  const totals = cte(
    tenantDb.field.groupBy("formId").select("formId", () => ({
      total: count(),
    })),
  )
  await from(totals)
    .where(row => row.total.eq(from(totals).max("total")))
    .select("formId", "total")
}).types([2306, "instantiations"])

bench("leftJoin of the rows of cte", async () => {
  const totals = cte(
    tenantDb.field.groupBy("formId").select("formId", () => ({
      total: count(),
    })),
  )
  await tenantDb.form
    .leftJoin({ totals }, form => form.$joined.totals.formId.eq(form.id))
    .select("id", form => ({
      fields: form.$joined.totals.total,
    }))
}).types([2388, "instantiations"])

bench("query over the rows of two queries", async () => {
  await unionAll(
    tenantDb.field.select("id", field => ({
      text: field.label,
    })),
    tenantDb.answer.select("id", answer => ({
      text: answer.value,
    })),
  )
    .where(row => row.text.eq("a"))
    .orderBy("id")
}).types([3428, "instantiations"])

bench("query over the rows of two queries with different fields", async () => {
  await unionAll(
    tenantDb.field.select("id", "label", field => ({
      kind: fixed("field"),
      form: field.form.select("name"),
    })),
    tenantDb.answer.select("id", "value", () => ({
      kind: fixed("answer"),
    })),
  )
    .where(row => row.id.eq("a"))
    .orderBy("id")
}).types([3919, "instantiations"])
