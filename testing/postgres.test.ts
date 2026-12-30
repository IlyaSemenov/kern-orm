import { expect, it } from "bun:test"

import * as t from "kern-db/types"

import { describePooledPostgres, serverVersion } from "./postgres"

describePooledPostgres("test server", ({ database }) => {
  // Otherwise tests that the server can run would be skipped, or tests that it cannot would fail for an unclear reason.
  it("has the version of POSTGRES_VERSION", async () => {
    const version = await database.query`
      SELECT current_setting('server_version_num')::integer / 10000
    `.get(t.integer)

    expect(version).toBe(serverVersion)
  })
})
