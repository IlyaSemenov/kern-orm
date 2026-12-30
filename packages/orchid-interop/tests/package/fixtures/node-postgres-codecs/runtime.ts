import { createOrchidInterop } from "@kern-orm/orchid-interop"

import { codecs } from "./helper.ts"

const { database, createOrchid } = await createOrchidInterop({
  connection: { databaseURL: process.env.DATABASE_URL! },
  codecs,
})
try {
  const { rows } = await createOrchid({}).$query`SELECT ${'{"x":1}'}::jsonb AS value`
  console.log(JSON.stringify(rows[0]))
} finally {
  await database.close()
}
