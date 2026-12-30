import { expect, test } from "bun:test"

import { Adapter as PostgresJsAdapter } from "orchid-orm/postgres-js"
import type { Sql } from "postgres"

import { postgresJsCodecs } from "./codecs/postgres-js"
import { createOrchidInterop } from "./interop"

/** Runs `run` while Orchid throws instead of opening a pool. */
function runWithoutPool<T>(run: () => T): T {
  const configure = PostgresJsAdapter.configure
  PostgresJsAdapter.configure = () => {
    throw new Error("configured a pool")
  }
  try {
    return run()
  } finally {
    PostgresJsAdapter.configure = configure
  }
}

test("rejects a call without codecs before it opens a pool", async () => {
  const rejection = runWithoutPool(() =>
    // @ts-expect-error the codecs are required
    createOrchidInterop({ connection: {} }),
  )
  await expect(rejection).rejects.toBeInstanceOf(TypeError)
  await expect(rejection).rejects.toThrow(
    /postgresJsCodecs\(\) of @kern-orm\/orchid-interop\/codecs\/postgres-js .* nodePostgresCodecs\(\) of @kern-orm\/orchid-interop\/codecs\/node-postgres/,
  )
})

test.each([
  {
    option: "schema",
    value: "public",
    message: "connection.schema; use the schema option of the Orchid instance",
  },
  {
    option: "setConfig",
    value: { statement_timeout: "1000" },
    message: "connection.setConfig; set the settings in connection.connection",
  },
  { option: "connectRetry", value: true, message: "connection.connectRetry" },
  { option: "types", value: {}, message: "connection.types" },
])(
  "rejects the connection option $option before it opens a pool",
  async ({ option, value, message }) => {
    // createOrchidInterop checks the options and configures the client before its first await.
    const rejection = runWithoutPool(() =>
      createOrchidInterop({ connection: { [option]: value }, codecs: postgresJsCodecs() }),
    )
    await expect(rejection).rejects.toEqual(
      new TypeError(`The Kern Orchid adapter does not support ${message}`),
    )
  },
)

test("keeps the error of a failed initialization when closing the pool fails too", async () => {
  const configure = PostgresJsAdapter.configure
  const initialization = new Error("startup query failed")
  const cleanup = new Error("end failed")
  // The client never connects: its startup query and its end fail with the errors of the test.
  PostgresJsAdapter.configure = options => {
    const client = configure(options) as Sql
    client.unsafe = (() => ({ execute: () => Promise.reject(initialization) })) as never
    client.end = () => Promise.reject(cleanup)
    return client
  }
  let rejection: Promise<unknown>
  try {
    // createOrchidInterop configures the client before its first await.
    rejection = createOrchidInterop({ connection: {}, codecs: postgresJsCodecs() }).then(
      () => undefined,
      (error: unknown) => error,
    )
  } finally {
    PostgresJsAdapter.configure = configure
  }
  const error = await rejection
  expect(error).toBeInstanceOf(SuppressedError)
  expect((error as SuppressedError).error).toBe(cleanup)
  expect((error as SuppressedError).suppressed).toBe(initialization)
})
