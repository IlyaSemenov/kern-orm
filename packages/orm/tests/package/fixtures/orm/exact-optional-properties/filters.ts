// Filters by values that may be `undefined`, which `where` rejects and `whereDefined` takes with `exactOptionalPropertyTypes`.

import { declareTable, from } from "kern-orm"
import * as t from "kern-orm/types"

const form = declareTable("form", {
  name: t.text,
  published: t.boolean,
})

export function searchForms(name: string | undefined, params: { published?: boolean }) {
  // @ts-expect-error A value that may be undefined.
  void from(form).where({ name })

  return from(form).where(params).whereDefined({ name, published: undefined }).whereDefined(params)
}
