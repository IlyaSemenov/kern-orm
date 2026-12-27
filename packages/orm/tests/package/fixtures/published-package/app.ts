// An application that adds its own tables and relations to those of the package `acme-forms`, in two schemas over one database, and applies the helpers of the package.
// `form.usedBy` gives the users of a form in the tenant schema, and the tenants that copied it in the SaaS schema.

import {
  field,
  fieldTotals,
  form,
  formsSchema,
  getFormCard,
  hasField,
  joinFieldTotals,
  labelText,
  onlyPublished,
  publishedCards,
  selectFormCard,
} from "acme-forms"
import { bindSchema, createDatabase, declareTable, defineSchema, from, many } from "kern-orm"
import { postgresJsDriver } from "kern-orm/db/postgres-js"
import * as t from "kern-orm/types"
import postgres from "postgres"

const user = declareTable("user", {
  id: t.integer.primaryKey(),
  email: t.text,
})

const formUser = declareTable("form_user", {
  formId: t.integer,
  userId: t.integer,
})

const tenant = declareTable("tenant", {
  id: t.integer.primaryKey(),
  subdomain: t.text,
})

const formTenant = declareTable("form_tenant", {
  formId: t.integer,
  tenantId: t.integer,
})

export const tenantSchema = defineSchema(formsSchema, { user, formUser }).$relations({
  form: {
    usedBy: many(user, {
      from: "id",
      through: { table: formUser, from: "formId", to: "userId" },
      to: "id",
    }),
  },
  user: {
    forms: many(form, {
      from: "id",
      through: { table: formUser, from: "userId", to: "formId" },
      to: "id",
    }),
  },
})

export const saasSchema = defineSchema(formsSchema, { tenant, formTenant }).$relations({
  form: {
    usedBy: many(tenant, {
      from: "id",
      through: { table: formTenant, from: "formId", to: "tenantId" },
      to: "id",
    }),
  },
  tenant: {
    forms: many(form, {
      from: "id",
      through: { table: formTenant, from: "tenantId", to: "formId" },
      to: "id",
    }),
  },
})

export const database = createDatabase({
  driver: postgresJsDriver(postgres(process.env.DATABASE_URL ?? "")),
})
export const tenantDb = bindSchema(tenantSchema, database, { schemaName: "kern_package_tenant" })
export const saasDb = bindSchema(saasSchema, database, { schemaName: "kern_package_saas" })

/** `Db` of the tables of the package without their relations, which `selectFormCard` needs. */
export const plainDb = bindSchema(defineSchema({ form, field }), database, {
  schemaName: "kern_package_tenant",
})

export const plainForms = plainDb.form.use(onlyPublished).orderBy("id").select("id")

export const tenantCards = tenantDb.form
  .select(form => ({
    usedBy: form.usedBy.orderBy("id").select("email"),
  }))
  .use(onlyPublished)
  .use(selectFormCard)
  .orderBy("id")

export const saasCards = saasDb.form
  .select(form => ({
    usedBy: form.usedBy.orderBy("id").select("subdomain"),
  }))
  .use(onlyPublished)
  .use(selectFormCard)
  .orderBy("id")

export const usersWithCards = tenantDb.user.orderBy("id").select("email", user => ({
  forms: user.forms.use(onlyPublished).use(selectFormCard).orderBy("id"),
}))

export const tenantsWithCards = saasDb.tenant.orderBy("id").select("subdomain", tenant => ({
  forms: tenant.forms.use(onlyPublished).use(selectFormCard).orderBy("id"),
}))

/** Forms with the maximum field count that have a field label with "email", ignoring case. */
export const formsWithEmail = tenantDb.form
  .use(joinFieldTotals)
  .where(form => hasField(form, "EMAIL"))
  .where(form => form.$joined.fieldTotals.total.eq(from(fieldTotals).max("total")))
  .orderBy(form => [form.$joined.fieldTotals.total, form.id])
  .select("id", form => ({
    total: form.$joined.fieldTotals.total,
  }))

/** Table of the application that reuses the custom type of the package. */
export const note = declareTable("note", {
  title: labelText.nullable(),
})

/** Renames the published forms of the tenant and returns their cards. */
export function renamePublished(name: string) {
  return tenantDb.form.use(onlyPublished).update({ name }).use(selectFormCard)
}

/** Runs the query and the function of the package on both Dbs. */
export async function getSharedCards(id: number) {
  return {
    tenant: await tenantDb.$execute(publishedCards),
    saas: await saasDb.$execute(publishedCards),
    tenantForm: await getFormCard(tenantDb, id),
    saasForm: await getFormCard(saasDb, id),
  }
}
