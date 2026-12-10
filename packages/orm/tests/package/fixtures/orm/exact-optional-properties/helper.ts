// Helpers whose `map` may remove or replace a field, which the records of a query then have as an optional field, also with `exactOptionalPropertyTypes`.

import type { ResultOf } from "kern-orm"
import { declareTable, defineHelper, from } from "kern-orm"
import * as t from "kern-orm/types"

const form = declareTable("form", {
  name: t.text,
  published: t.boolean,
})

const withMaybeName = defineHelper(form, (query, visible: boolean) =>
  query.select("name").map(({ name, ...row }) => ({ ...row, ...(visible ? { name } : {}) })),
)

// The helper knows every key after it takes the record out of an object.
const withMaybeSlug = defineHelper(form, (query, slugged: boolean) =>
  query
    .map(row => ({
      wrapped: row,
    }))
    .map(({ wrapped }) => ({ ...wrapped, ...(slugged ? { slug: "a" } : {}) })),
)

export function readForms(flag: boolean) {
  const named = from(form).select("name", "published").use(withMaybeName, flag)
  const slugged = from(form)
    .select(columns => ({
      slug: columns.published,
    }))
    .use(withMaybeSlug, flag)

  const hidden: ResultOf<typeof named> = { published: true }
  // @ts-expect-error A record without the field that the helper does not select.
  const unpublished: ResultOf<typeof named> = { name: "a" }
  const kept: ResultOf<typeof slugged> = { slug: true }
  const replaced: ResultOf<typeof slugged> = { slug: "a" }

  return [hidden, unpublished, kept, replaced]
}
