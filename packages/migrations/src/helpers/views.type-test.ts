import { describe, test } from "bun:test"

import type { MigrationStep } from "../migration"

import type { ViewDefinition } from "./views"
import { createView, defineView, replaceView } from "./views"

describe("defineView", () => {
  test("gives a definition that the helpers take, as they take one written as an object", () => {
    const publicForm = defineView("public_form", "SELECT id FROM form", { securityInvoker: true })
    const written: ViewDefinition = {
      name: "public_form",
      query: "SELECT id, name FROM form",
      options: {},
    }

    void (createView(publicForm) satisfies MigrationStep)
    void (replaceView(publicForm, written) satisfies MigrationStep)
    void (publicForm.options.securityInvoker satisfies boolean | undefined)
  })

  test("rejects an unknown option and an invalid value of an option", () => {
    // @ts-expect-error A view has no such option, which would leave the view without the misspelled one.
    defineView("public_form", "SELECT id FROM form", { securityInvokr: true })
    // @ts-expect-error A check option is local or cascaded.
    defineView("public_form", "SELECT id FROM form", { checkOption: "none" })
  })
})

describe("replaceView", () => {
  test("takes the options of the view in its definitions rather than in its own options", () => {
    const publicForm = defineView("public_form", "SELECT id FROM form")

    // @ts-expect-error The options of the view belong to its definitions.
    replaceView(publicForm, publicForm, { securityInvoker: true })
  })
})
