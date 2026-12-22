// The versions of Knex and Objection that the tests run on.

import { describe } from "bun:test"

import type { Database } from "kern-db"
import type { Knex } from "knex"
import Knex3 from "knex-3"
// @ts-expect-error -- Knex publishes no types of its internal modules.
import PgTransaction3 from "knex-3/lib/dialects/postgres/execution/pg-transaction.js"
// @ts-expect-error -- Knex publishes no types of its internal modules.
import PgClient3 from "knex-3/lib/dialects/postgres/index.js"
import * as objection3 from "objection"
import * as objection4 from "objection-4"

import type { KnexInteropOptions } from "./interop"
import { createInterop } from "./interop"
import type { KnexInternals } from "./knex-internals"
import { installedKnex } from "./knex-internals"

/** Pair of versions of Knex and Objection that an application uses together. */
export interface TestedVersion {
  /** Creates a native instance of the version, to compare with. */
  Knex: KnexInternals["Knex"]
  /** Objection, typed as its version 3, whose API the tests use. */
  objection: typeof objection3
  /** `createKnexInterop` over the Knex of the version. */
  createKnex: (database: Database, options?: KnexInteropOptions) => Knex
}

const knex3 = {
  Knex: Knex3,
  PgClient: PgClient3,
  PgTransaction: PgTransaction3,
} as unknown as KnexInternals

/** Creates the tested version of `internals` and `objection`. */
function createVersion(internals: KnexInternals, objection: unknown): TestedVersion {
  return {
    Knex: internals.Knex,
    objection: objection as typeof objection3,
    createKnex: (database, options = {}) => createInterop(internals, database, options),
  }
}

/** Declares a block of tests for each tested pair of versions of Knex and Objection. */
export function describeVersions(name: string, body: (version: TestedVersion) => void): void {
  describe(`${name} on Knex 2.5.1 and Objection 3.0.1`, () =>
    body(createVersion(installedKnex, objection3)))
  describe(`${name} on Knex 3.3.0 and Objection 4.4.6`, () =>
    body(createVersion(knex3, objection4)))
}
