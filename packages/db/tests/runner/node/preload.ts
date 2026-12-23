// Fixture for one test file process, loaded with --import.

import { run } from "../recorded-database"

import { useTestFixture } from "./helpers"

useTestFixture(() => run("migrate"))
