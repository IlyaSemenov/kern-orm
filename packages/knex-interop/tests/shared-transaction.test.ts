// Objection on the database that `createOrchidInterop` creates, in one transaction with Orchid ORM and kern-orm.
// The test belongs to this package, since its adapter takes a database, while the adapter of Orchid creates its own.

import { afterAll, beforeAll, describe, expect, test } from "bun:test"

import { createKnexInterop } from "@kern-orm/knex-interop"
import { createOrchidInterop } from "@kern-orm/orchid-interop"
import { bindSchema, declareTable, defineSchema } from "kern-orm"
import * as t from "kern-orm/types"
import { Model } from "objection"
import { createBaseTable } from "orchid-orm"
import pg from "pg"

const BaseTable = createBaseTable()
class OrchidItemTable extends BaseTable {
  override readonly table = "kern_knex_shared"
  override columns = this.setColumns(t => ({
    name: t.text().primaryKey(),
  }))
}
class ObjectionItem extends Model {
  static override tableName = "kern_knex_shared"
  static override idColumn = "name"
  declare name: string
}
const schema = defineSchema({
  item: declareTable("kern_knex_shared", {
    name: t.text.primaryKey(),
  }),
})

const { DATABASE_URL } = process.env

describe.skipIf(!DATABASE_URL)("Orchid ORM, Objection, and kern-orm", () => {
  const connect = async () => {
    const { database, orchid } = await createOrchidInterop(
      { connection: { databaseURL: DATABASE_URL } },
      { item: OrchidItemTable },
    )
    const knex = createKnexInterop(database, { types: pg.types })
    return { database, orchid, knex, db: bindSchema(schema, database) }
  }
  let connected: Awaited<ReturnType<typeof connect>>
  beforeAll(async () => {
    connected = await connect()
    ObjectionItem.knex(connected.knex)
  })
  afterAll(async () => {
    await connected?.database.close()
  })

  /** Inserts and reads a row with each library, in the transaction of the context. */
  async function insertWithAll() {
    const { db, orchid } = connected
    await orchid.item.create({ name: "orchid" })
    await ObjectionItem.query().insert({ name: "objection" })
    await db.item.insert({ name: "kern" })
    const names = ["kern", "objection", "orchid"]
    expect(await orchid.item.order("name").pluck("name")).toEqual(names)
    expect((await ObjectionItem.query().orderBy("name")).map(({ name }) => name)).toEqual(names)
    expect(await db.item.orderBy("name").pluck("name")).toEqual(names)
  }

  test.each([
    ["Orchid", (callback: () => Promise<void>) => connected.orchid.$transaction(callback)],
    ["Objection", (callback: () => Promise<void>) => ObjectionItem.transaction(callback)],
    ["kern-orm", (callback: () => Promise<void>) => connected.db.$transaction(callback)],
  ])("share a transaction of %s", async (_, transaction) => {
    const { database, db, orchid } = connected
    await database.session(async () => {
      await database.script("CREATE TEMP TABLE kern_knex_shared (name text PRIMARY KEY)")
      try {
        const failure = new Error("rollback")
        await expect(
          Promise.resolve(
            transaction(async () => {
              await insertWithAll()
              throw failure
            }),
          ),
        ).rejects.toBe(failure)
        expect(await db.item.select("name")).toEqual([])

        await transaction(async () => {
          await insertWithAll()
          await expect(
            Promise.resolve(
              ObjectionItem.transaction(async () => {
                await orchid.item.all().delete()
                throw failure
              }),
            ),
          ).rejects.toBe(failure)
        })
        expect(await db.item.pluck("name")).toHaveLength(3)
      } finally {
        await database.script("DROP TABLE kern_knex_shared")
      }
    })
  })
})
