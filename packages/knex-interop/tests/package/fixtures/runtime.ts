import objection from "objection"

import { connect, Item } from "./helper.ts"

const { database, knex } = connect()
const failure = new Error("rollback")
try {
  const result = await database.session(async () => {
    await database.script("CREATE TEMP TABLE kern_knex_package_item (id integer PRIMARY KEY)")
    let rejected: unknown
    await Item.transaction(async trx => {
      await Item.query(trx).insert({ id: 1 })
      await database.query`INSERT INTO kern_knex_package_item VALUES (2)`
      throw failure
    }).catch((error: unknown) => (rejected = error))
    const rolledBack = rejected === failure && (await Item.query().resultSize()) === 0
    await database.transaction(async () => {
      await Item.query().insert({ id: 1 })
      await knex("kern_knex_package_item").insert({ id: 2 })
    })
    const committed = (await Item.query().orderBy("id")).map(({ id }) => id)
    const unique = await Item.query()
      .insert({ id: 1 })
      .then(
        () => false,
        (error: unknown) => error instanceof objection.UniqueViolationError,
      )
    return { rolledBack, committed, unique }
  })
  await knex.destroy()
  console.log(JSON.stringify(result))
} finally {
  await database.close()
}
