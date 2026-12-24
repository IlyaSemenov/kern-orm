// Instantiations that one more query with joins adds to a consumer that already runs a query of each kind on other tables, as `queries.bench.ts` counts them for the other queries.

import { bench } from "@ark/attest"
import { and, matches } from "kern-orm"

import { storeDb, tenantDb } from "./fixture.ts"

bench.baseline(async () => {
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
}).types([813, "instantiations"])

bench("join", async () => {
  await tenantDb.field
    .join({ form: tenantDb.form }, field => field.$joined.form.id.eq(field.formId))
    .where(field => field.$joined.form.name.eq("a"))
    .select("id", field => ({
      form: field.$joined.form.name,
    }))
}).types([1146, "instantiations"])

bench("leftJoin", async () => {
  await tenantDb.field
    .leftJoin({ form: tenantDb.form }, field => field.$joined.form.id.eq(field.formId))
    .where(field => field.$joined.form.name.eq("a"))
    .select("id", field => ({
      form: field.$joined.form.name,
    }))
}).types([1475, "instantiations"])

bench("leftJoin by a condition of matches", async () => {
  await tenantDb.field
    .leftJoin({ form: tenantDb.form }, field =>
      and(field.$joined.form.id.eq(field.formId), matches(field.$joined.form, { published: true })),
    )
    .where(field => field.$joined.form.name.eq("a"))
    .select("id", field => ({
      form: field.$joined.form.name,
    }))
}).types([2088, "instantiations"])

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
}).types([1691, "instantiations"])
