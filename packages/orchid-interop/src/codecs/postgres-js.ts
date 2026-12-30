import { Adapter as PostgresJsAdapter } from "orchid-orm/postgres-js"

import type { OrchidCodecs } from "../codecs"
import { createCodecs } from "../codecs"
import { createPostgresJsRunner } from "../postgres-js"

export type { OrchidCodecs }

/** Creates the codecs with which Orchid queries of `createOrchidInterop` take the same parameters and return the same values as over `orchid-orm/postgres-js`, for its `codecs` option. */
export function postgresJsCodecs(): OrchidCodecs {
  return createCodecs({
    driverAdapter: PostgresJsAdapter,
    createRunner: createPostgresJsRunner,
  })
}
