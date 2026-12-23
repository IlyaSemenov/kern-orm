import { createKnexInterop } from "@kern-orm/knex-interop"
import { createDatabase } from "kern-db"
import { postgresJsDriver } from "kern-db/postgres-js"
import { Model } from "objection"
import postgres from "postgres"

export class Item extends Model {
  static override tableName = "kern_knex_package_item"
  declare id: number
}

export function connect() {
  const database = createDatabase({
    driver: postgresJsDriver(postgres(process.env.DATABASE_URL!, { max: 1 })),
  })
  const knex = createKnexInterop(database, {
    types: { getTypeParser: () => Number },
    knex: { debug: false },
  })
  // @ts-expect-error the database has the connections
  void (() => createKnexInterop(database, { knex: { connection: "postgres://localhost" } }))
  Item.knex(knex)
  return { database, knex }
}
