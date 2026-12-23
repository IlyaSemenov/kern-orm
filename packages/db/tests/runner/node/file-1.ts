// A test file with its own fixture.

import { test } from "node:test"

import { run } from "../recorded-database"

import { testTransaction, useTestFixture } from "./helpers"

useTestFixture(() => run("file data"))

test("runs in the fixture of its file", () => testTransaction(() => run("test")))
