// Checks the inferred query results through the emitted declaration of `app.ts`, and applies the published helpers to its Dbs.

import { expectTypeOf, test } from "bun:test"

import { publishedCards, selectFormCard } from "acme-forms"
import { from, type ResultOf } from "kern-orm"

import type { getSharedCards, renamePublished } from "../declarations/app.js"
import {
  formsWithEmail,
  note,
  plainDb,
  plainForms,
  saasCards,
  saasDb,
  tenantCards,
  tenantDb,
  tenantsWithCards,
  usersWithCards,
} from "../declarations/app.js"

interface Card {
  id: number
  title: string
  fields: { id: number; title: string }[]
  fieldCount: number
}

interface TenantCard extends Card {
  usedBy: { email: string }[]
}

interface SaasCard extends Card {
  usedBy: { subdomain: string }[]
}

test("applies the helpers of a package in two schemas with different relations", () => {
  expectTypeOf<ResultOf<typeof selectFormCard>>().toEqualTypeOf<Card>()
  expectTypeOf<ResultOf<typeof tenantCards>>().toEqualTypeOf<TenantCard>()
  expectTypeOf<ResultOf<typeof saasCards>>().toEqualTypeOf<SaasCard>()
})

test("applies the helpers to the records of a relation", () => {
  expectTypeOf<ResultOf<typeof usersWithCards>>().toEqualTypeOf<{ email: string; forms: Card[] }>()
  expectTypeOf<ResultOf<typeof tenantsWithCards>>().toEqualTypeOf<{
    subdomain: string
    forms: Card[]
  }>()
})

test("reads the joined rows, the expressions, and the custom type of a package", () => {
  expectTypeOf<ResultOf<typeof formsWithEmail>>().toEqualTypeOf<{ id: number; total: number }>()

  const notes = from(note)
    .where(note => note.title.icontains("draft"))
    .select("title")
  expectTypeOf<ResultOf<typeof notes>>().toEqualTypeOf<{ title: string | null }>()
})

test("applies the helpers around an update", () => {
  expectTypeOf<Awaited<ReturnType<typeof renamePublished>>>().toEqualTypeOf<Card[]>()
})

test("runs the queries and the functions of the package on the Db of each schema", () => {
  expectTypeOf<Awaited<ReturnType<typeof getSharedCards>>>().toEqualTypeOf<{
    tenant: Card[]
    saas: Card[]
    tenantForm: Card | undefined
    saasForm: Card | undefined
  }>()
})

test("requires the relations used by a published query or helper", () => {
  expectTypeOf(tenantDb.$execute(publishedCards)).toEqualTypeOf<Promise<Card[]>>()
  // @ts-expect-error The schema has no relations.
  void plainDb.$execute(publishedCards)

  const cards = tenantDb.form.use(selectFormCard)
  expectTypeOf<ResultOf<typeof cards>>().toEqualTypeOf<Card>()
  // @ts-expect-error The schema has no relations.
  void plainDb.form.use(selectFormCard)

  expectTypeOf<ResultOf<typeof plainForms>>().toEqualTypeOf<{ id: number }>()
})

test("keeps the added relations of the two schemas separate", () => {
  const tenantForms = tenantDb.form.select(form => ({
    usedBy: form.usedBy.select("email"),
  }))
  expectTypeOf<ResultOf<typeof tenantForms>>().toEqualTypeOf<{ usedBy: { email: string }[] }>()
  // @ts-expect-error The tenant schema has the users of a form.
  tenantDb.form.select(form => ({ usedBy: form.usedBy.select("subdomain") }))

  const saasForms = saasDb.form.select(form => ({
    usedBy: form.usedBy.select("subdomain"),
  }))
  expectTypeOf<ResultOf<typeof saasForms>>().toEqualTypeOf<{ usedBy: { subdomain: string }[] }>()
  // @ts-expect-error The SaaS schema has the tenants of a form.
  saasDb.form.select(form => ({ usedBy: form.usedBy.select("email") }))
})
