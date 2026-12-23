// A test transaction around each test with its hooks, which takes the signal of the test.

import { afterAll, aroundEach } from "vitest"

import { database } from "../../postgres"

import { testTransaction } from "./helpers"

afterAll(() => database.close())

aroundEach((runTest, { signal }) => testTransaction(runTest, { signal }))
