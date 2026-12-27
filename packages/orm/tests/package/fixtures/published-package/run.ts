// Creates the tables of `app.ts` in PostgreSQL at DATABASE_URL and runs its queries, all in one transaction, which it rolls back, and prints the results.

import {
  database,
  formsWithEmail,
  getSharedCards,
  plainForms,
  renamePublished,
  saasCards,
  saasDb,
  tenantCards,
  tenantDb,
  tenantsWithCards,
  usersWithCards,
} from "./app.ts"

const formTables = (schemaName: string) => `
  CREATE SCHEMA ${schemaName};
  CREATE TABLE ${schemaName}.form (id integer PRIMARY KEY, name text NOT NULL, published boolean NOT NULL);
  CREATE TABLE ${schemaName}.form_field (id integer PRIMARY KEY, "formId" integer NOT NULL, position integer NOT NULL, label text NOT NULL);
`

// Error that rolls the transaction back, which the catch tells from an unexpected failure.
const rollback = new Error("Roll back the tables")
try {
  await database
    .transaction(async () => {
      await database.script(`
        ${formTables("kern_package_tenant")}
        CREATE TABLE kern_package_tenant.user (id integer PRIMARY KEY, email text NOT NULL);
        CREATE TABLE kern_package_tenant.form_user ("formId" integer NOT NULL, "userId" integer NOT NULL);
        ${formTables("kern_package_saas")}
        CREATE TABLE kern_package_saas.tenant (id integer PRIMARY KEY, subdomain text NOT NULL);
        CREATE TABLE kern_package_saas.form_tenant ("formId" integer NOT NULL, "tenantId" integer NOT NULL);
      `)
      await tenantDb.form.insertMany([
        { id: 1, name: "Survey", published: true },
        { id: 2, name: "Draft", published: false },
        { id: 3, name: "Order", published: false },
      ])
      await tenantDb.field.insertMany([
        { id: 1, formId: 1, position: 2, label: "Email" },
        { id: 2, formId: 1, position: 1, label: "Name" },
        // Draft has an Email field but fewer fields than Survey; Order has as many fields as Survey but no Email field.
        { id: 3, formId: 2, position: 1, label: "Email" },
        { id: 4, formId: 3, position: 1, label: "Item" },
        { id: 5, formId: 3, position: 2, label: "Amount" },
      ])
      await tenantDb.user.insertMany([
        { id: 11, email: "ann@example.com" },
        { id: 12, email: "bob@example.com" },
      ])
      // Bob uses only the draft.
      await tenantDb.formUser.insertMany([
        { formId: 1, userId: 11 },
        { formId: 2, userId: 11 },
        { formId: 2, userId: 12 },
      ])
      await saasDb.form.insert({ id: 1, name: "Template", published: true })
      await saasDb.tenant.insertMany([
        { id: 21, subdomain: "acme" },
        { id: 22, subdomain: "unused" },
      ])
      await saasDb.formTenant.insert({ formId: 1, tenantId: 21 })

      console.log(
        JSON.stringify({
          plainForms: await plainForms,
          tenantCards: await tenantCards,
          saasCards: await saasCards,
          usersWithCards: await usersWithCards,
          tenantsWithCards: await tenantsWithCards,
          formsWithEmail: await formsWithEmail,
          shared: await getSharedCards(1),
          renamed: await renamePublished("Renamed"),
        }),
      )
      throw rollback
    })
    .catch((error: unknown) => {
      if (error !== rollback) {
        throw error
      }
    })
} finally {
  await database.close()
}
