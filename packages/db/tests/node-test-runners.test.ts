// Runs the test helpers under node:test and Vitest themselves, whose timeouts, hooks, abort signals, and processes a single test cannot reproduce.

import { describe, expect, it } from "bun:test"
import { spawnSync } from "node:child_process"
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"

import { nodeCommand } from "../testing/runtimes"

const { DATABASE_URL } = process.env

/** Program of Vitest, which resolves the packages to their sources itself, by the configuration of the scenario. */
const vitestProgram = createRequire(import.meta.url)
  .resolve("vitest/package.json")
  .replace("package.json", "vitest.mjs")

/**
 * Runs a test runner in a directory of `runner/` and returns its report, its output, and the lines that its processes recorded: `lines` in order, and `processes` by process and connection.
 * A run that exits with 0 is rejected when `failing` is set, and a run that exits with another code is rejected otherwise.
 *
 * `getCommand` returns the command that writes the report to the file at `report`.
 */
function runScenario(
  directory: string,
  getCommand: (report: string) => string[],
  { failing = false } = {},
) {
  const files = mkdtempSync(join(tmpdir(), "kern-runner-"))
  const report = join(files, "report")
  const log = join(files, "log")
  const command = getCommand(report)
  try {
    const { status, signal, stdout, stderr, error } = spawnSync(command[0]!, command.slice(1), {
      cwd: fileURLToPath(new URL(`runner/${directory}`, import.meta.url)),
      encoding: "utf8",
      env: { ...process.env, LOG: log },
      // `spawnSync` blocks the event loop, so the timeout of the calling test cannot stop a runner that hangs.
      timeout: 30_000,
    })
    if (error || signal !== null || (status !== 0) !== failing) {
      const written = existsSync(report) ? readFileSync(report, "utf8") : ""
      throw new Error(
        `${command.join(" ")} ended with ${signal ?? status}:\n${stdout}${stderr}${written}`,
        {
          cause: error,
        },
      )
    }
    // Some scenarios record nothing.
    const entries = existsSync(log) ? readFileSync(log, "utf8").trim().split("\n") : []
    const lines: string[] = []
    const byProcess = new Map<number, string[]>()
    for (const entry of entries) {
      const { pid, text } = JSON.parse(entry) as { pid: number; text: string }
      lines.push(text)
      byProcess.set(pid, [...(byProcess.get(pid) ?? []), text])
    }
    return {
      report: readFileSync(report, "utf8"),
      output: stdout + stderr,
      lines,
      processes: [...byProcess.values()].map(groupLines),
    }
  } finally {
    rmSync(files, { recursive: true, force: true })
  }
}

/** Runs node:test with `args` in a directory of `runner/` and reports in TAP. */
const runNodeTest = (directory: string, args: string[], options?: { failing?: boolean }) =>
  runScenario(
    directory,
    report => [
      ...nodeCommand,
      ...["--test-reporter=tap", `--test-reporter-destination=${report}`],
      ...args,
    ],
    options,
  )

/** Runs Vitest in a directory of `runner/` with its default reporter and writes a JSON report to a file. */
const runVitest = (directory: string, options?: { failing?: boolean }) =>
  runScenario(
    directory,
    report => [
      "node",
      vitestProgram,
      "run",
      "--reporter=default",
      "--reporter=json",
      `--outputFile.json=${report}`,
    ],
    options,
  )

/** Returns the statements of the fixture of a test file or describe block with one test, each statement of its seed and test in a savepoint of its own. */
const getFileStatements = (testStatements: string[]) => [
  "SAVEPOINT kern_1",
  "SAVEPOINT kern_2",
  "SAVEPOINT kern_3",
  "file data",
  "RELEASE SAVEPOINT kern_3",
  "RELEASE SAVEPOINT kern_2",
  "SAVEPOINT kern_2",
  ...testStatements.flatMap(text => ["SAVEPOINT kern_3", text, "RELEASE SAVEPOINT kern_3"]),
  "ROLLBACK TO SAVEPOINT kern_2",
  "RELEASE SAVEPOINT kern_2",
  "ROLLBACK TO SAVEPOINT kern_1",
  "RELEASE SAVEPOINT kern_1",
]

/** Statements of a fixture whose seed never settles, closed after its before hook times out. */
const stuckStatements = [
  "SAVEPOINT kern_1",
  "SAVEPOINT kern_2",
  "SAVEPOINT kern_3",
  "stuck data",
  "RELEASE SAVEPOINT kern_3",
  "ROLLBACK TO SAVEPOINT kern_2",
  "RELEASE SAVEPOINT kern_2",
  "ROLLBACK TO SAVEPOINT kern_1",
  "RELEASE SAVEPOINT kern_1",
]

/** Returns the lines of a test process, which uses one connection: the fixture of the run around the fixtures of its test files. */
const getProcessLines = (...files: string[][]) => ({
  1: [
    "BEGIN",
    "SAVEPOINT kern_1",
    "SAVEPOINT kern_2",
    "migrate",
    "RELEASE SAVEPOINT kern_2",
    "RELEASE SAVEPOINT kern_1",
    ...files.flat(),
    "ROLLBACK",
    "release",
  ],
})

/** Returns the outcomes of the tests of `defineTimeoutTests` in both describe blocks of a scenario, where the test that times out has the outcome `timedOut`. */
const getTimeoutOutcomes = (timedOut: string) =>
  ["in a fixture", "without a fixture"].flatMap(block => [
    `${block} > passes: passed`,
    `${block} > times out: ${timedOut}`,
    `${block} > runs after the timed-out test: passed`,
  ])

/** Lines that a scenario of `defineTimeoutTests` records: the statements that each connection completed, and the errors of the later query of the timed-out tests. */
const timeoutLines = {
  // The fixture of the first describe block.
  1: [
    "BEGIN",
    "SAVEPOINT kern_1",
    "RELEASE SAVEPOINT kern_1",
    "SAVEPOINT kern_1",
    "SAVEPOINT kern_2",
    "SELECT 'passes'",
    "RELEASE SAVEPOINT kern_2",
    "ROLLBACK TO SAVEPOINT kern_1",
    "RELEASE SAVEPOINT kern_1",
    "SAVEPOINT kern_1",
    "SAVEPOINT kern_2",
    "SELECT set_config('kern.test', 'timed out', true)",
    "RELEASE SAVEPOINT kern_2",
    "SAVEPOINT kern_2",
    // The rollback waits for the query of the timed-out test.
    "SELECT pg_sleep(1)",
    "ROLLBACK TO SAVEPOINT kern_2",
    "RELEASE SAVEPOINT kern_2",
    "ROLLBACK TO SAVEPOINT kern_1",
    "RELEASE SAVEPOINT kern_1",
    "SAVEPOINT kern_1",
    "SAVEPOINT kern_2",
    "SELECT current_setting('kern.test', true)",
    "RELEASE SAVEPOINT kern_2",
    "ROLLBACK TO SAVEPOINT kern_1",
    "RELEASE SAVEPOINT kern_1",
    "ROLLBACK",
    "release",
  ],
  // The tests of the second describe block, each in a transaction on its own connection.
  2: [
    "BEGIN",
    "SAVEPOINT kern_1",
    "SELECT 'passes'",
    "RELEASE SAVEPOINT kern_1",
    "ROLLBACK",
    "release",
  ],
  3: [
    "BEGIN",
    "SAVEPOINT kern_1",
    "SELECT set_config('kern.test', 'timed out', true)",
    "RELEASE SAVEPOINT kern_1",
    "SAVEPOINT kern_1",
    "SELECT pg_sleep(1)",
    "ROLLBACK TO SAVEPOINT kern_1",
    "RELEASE SAVEPOINT kern_1",
    "ROLLBACK",
    "release",
  ],
  4: [
    "BEGIN",
    "SAVEPOINT kern_1",
    "SELECT current_setting('kern.test', true)",
    "RELEASE SAVEPOINT kern_1",
    "ROLLBACK",
    "release",
  ],
  late: [
    "Cannot execute a query: its transaction is already finished",
    "Cannot execute a query: its transaction is already finished",
  ],
}

/** Groups the lines that a process of the scenario recorded by their prefix: the connection of a statement, or `late`. */
function groupLines(lines: string[]) {
  const groups: Record<string, string[]> = {}
  for (const line of lines) {
    const separator = line.indexOf(": ")
    const group = (groups[line.slice(0, separator)] ??= [])
    group.push(line.slice(separator + 2))
  }
  return groups
}

/** Reads the outcome of each test, and of each describe block whose hook failed, from the TAP output of node:test, as `<blocks> > <test>: <outcome>`: `passed` or the type of the failure. */
function readTapOutcomes(tap: string): string[] {
  const points: { name: string; outcome: string; isBlock: boolean }[] = []
  let path: string[] = []
  for (const line of tap.split("\n")) {
    const subtest = /^( *)# Subtest: (.+)$/.exec(line)
    const point = /^( *)(not )?ok \d+ - (.+)$/.exec(line)
    const detail = /^ +(type|failureType): '(\w+)'$/.exec(line)
    // Each level is indented by 4 spaces.
    if (subtest) {
      path = [...path.slice(0, subtest[1]!.length / 4), subtest[2]!]
    } else if (point) {
      const name = [...path.slice(0, point[1]!.length / 4), point[3]!].join(" > ")
      points.push({ name, outcome: point[2] ? "failed" : "passed", isBlock: false })
    } else if (detail?.[1] === "type") {
      points.at(-1)!.isBlock = detail[2] === "suite"
    } else if (detail) {
      points.at(-1)!.outcome = detail[2]!
    }
  }
  return points
    .filter(({ outcome, isBlock }) => !isBlock || outcome === "hookFailed")
    .map(({ name, outcome }) => `${name}: ${outcome}`)
}

/** Reads the outcome of each test from the JSON report of Vitest, as `<blocks> > <test>: <outcome>`: its status, or the first lines of its errors for a failed test. */
function readVitestOutcomes(report: {
  testResults: {
    assertionResults: {
      ancestorTitles: string[]
      title: string
      status: string
      failureMessages: string[]
    }[]
  }[]
}): string[] {
  return report.testResults.flatMap(({ assertionResults }) =>
    assertionResults.map(({ ancestorTitles, title, status, failureMessages }) => {
      const outcome =
        status !== "failed"
          ? status
          : failureMessages
              .map(message => message.split("\n", 1)[0]!.replace(/^Error: /, ""))
              .join("; ")
      return `${[...ancestorTitles, title].join(" > ")}: ${outcome}`
    }),
  )
}

// Only the `test:node` script runs these scenarios, since both runners use Node.js.
const describeOnNode = describe.skipIf(!!process.versions.bun)

describeOnNode("node:test", () => {
  it("runs a fixture of the run from --import and a fixture of each file", () => {
    const { processes } = runNodeTest("node", [
      "--import",
      "./preload.ts",
      "--test",
      "file-1.ts",
      "file-2.ts",
    ])

    expect(processes).toEqual([
      getProcessLines(getFileStatements(["test"])),
      getProcessLines(getFileStatements(["test"])),
    ])
  }, 60_000)

  it("runs the fixtures of describe blocks in one process with --test-isolation=none", () => {
    const { processes } = runNodeTest("node/isolation-none", [
      "--import",
      "../preload.ts",
      "--test",
      "--test-isolation=none",
      "file-1.ts",
      "file-2.ts",
    ])

    expect(processes).toEqual([
      getProcessLines(getFileStatements(["test"]), getFileStatements(["test"])),
    ])
  }, 60_000)

  it("closes a fixture whose seed never settles after its before hook times out", () => {
    const { report, processes } = runNodeTest(
      "node/stuck-seed",
      ["--import", "../preload.ts", "--test", "file-1.ts", "file-2.ts"],
      { failing: true },
    )

    expect(readTapOutcomes(report)).toEqual([
      "with a stuck fixture > never runs: cancelledByParent",
      "with a stuck fixture: hookFailed",
      "with the next fixture > runs in the fixture of its describe block: passed",
      "never runs: hookFailed",
    ])
    // The test files run in parallel processes, in any order.
    expect(processes).toHaveLength(2)
    expect(processes).toEqual(
      expect.arrayContaining([
        getProcessLines(stuckStatements, getFileStatements(["test"])),
        // The after hook of --import runs first and closes the fixture of the file while it still opens.
        getProcessLines(stuckStatements),
      ]),
    )
  }, 60_000)

  it("runs each test of a wrapped test function in a test transaction that the signal of the test rolls back", () => {
    const { report, lines, processes } = runNodeTest("node", ["--test", "wrapped-test.ts"], {
      failing: true,
    })

    expect(readTapOutcomes(report)).toEqual([
      "without a fixture > times out: testTimeoutFailure",
      "without a fixture > runs after the timed-out test: passed",
      "without a fixture > is skipped # SKIP: passed",
      "with a fixture > runs in the fixture of its describe block: passed",
    ])
    expect(processes).toEqual([
      {
        1: [
          "BEGIN",
          "SAVEPOINT kern_1",
          "timed out",
          "RELEASE SAVEPOINT kern_1",
          "ROLLBACK",
          "release",
        ],
        2: ["BEGIN", "SAVEPOINT kern_1", "next", "RELEASE SAVEPOINT kern_1", "ROLLBACK", "release"],
        3: [
          "BEGIN",
          "SAVEPOINT kern_1",
          "SAVEPOINT kern_2",
          "file data",
          "RELEASE SAVEPOINT kern_2",
          "RELEASE SAVEPOINT kern_1",
          "SAVEPOINT kern_1",
          "SAVEPOINT kern_2",
          "test",
          "RELEASE SAVEPOINT kern_2",
          "ROLLBACK TO SAVEPOINT kern_1",
          "RELEASE SAVEPOINT kern_1",
          "ROLLBACK",
          "release",
        ],
      },
    ])
    // The signal of the timed-out test rolls back its transaction before the next test starts.
    expect(lines.indexOf("1: ROLLBACK")).toBeLessThan(lines.indexOf("2: BEGIN"))
  }, 60_000)

  it.skipIf(!DATABASE_URL)(
    "rolls back a test that times out while its query runs once the query completes, with t.signal",
    () => {
      const { report, processes } = runNodeTest("node", ["--test", "timeout.ts"], {
        failing: true,
      })

      expect(readTapOutcomes(report)).toEqual(getTimeoutOutcomes("testTimeoutFailure"))
      expect(processes).toEqual([timeoutLines])
    },
    60_000,
  )

  it.skipIf(!DATABASE_URL)(
    "runs each handler of an in-process server in the context of the test or fixture seed that sent the request",
    () => {
      const { report } = runNodeTest("node", ["--test", "in-process-server.ts"], { failing: true })

      expect(readTapOutcomes(report)).toEqual([
        "in a fixture > shares uncommitted changes with a handler in both directions: passed",
        "in a fixture > rolls back the changes of the handlers of the previous test: passed",
        "in a fixture > runs a transaction of a handler: passed",
        "in a fixture > runs a query of a handler that has read the body of its request: passed",
        "in a fixture > runs a request sent inside a transaction in that transaction: passed",
        "in a fixture > refuses a request without the ID of a context: passed",
        "in a fixture > keeps the headers of a request: passed",
        "in a fixture > passes without awaiting a request that the server holds: passed",
        "in a fixture > keeps the request of the previous test out of its own transaction: passed",
        "in a fixture > times out: testTimeoutFailure",
        "in a fixture > keeps the requests of the timed-out test out of its own transaction: passed",
        "without a fixture > runs the requests of concurrent test transactions each in its own: passed",
        "without a fixture > runs a request of a test that commits in the database of the test: passed",
      ])
    },
    60_000,
  )

  it.skipIf(!DATABASE_URL)(
    "runs the driver contract",
    () => {
      const { report } = runNodeTest("node", ["--test", "driver-contract.ts"])

      expect(report).toMatch(/^# pass [1-9]/m)
      expect(report).toContain("\n# skipped 0\n")
    },
    60_000,
  )
})

describeOnNode("Vitest", () => {
  it("runs each test with its hooks in a test transaction of aroundEach", () => {
    const { processes } = runVitest("vitest")

    expect(processes).toEqual([
      getProcessLines(getFileStatements(["before each", "test"])),
      getProcessLines(getFileStatements(["before each", "test"])),
    ])
  }, 60_000)

  it("closes a fixture whose seed never settles after its before hook times out", () => {
    const { report, output, processes } = runVitest("vitest/stuck-seed", { failing: true })

    expect(readVitestOutcomes(JSON.parse(report))).toEqual([
      "with a stuck fixture > never runs: skipped",
      "with the next fixture > runs in the fixture of its describe block: passed",
    ])
    expect(output).toContain("Hook timed out in 50ms")
    expect(processes).toEqual([getProcessLines(stuckStatements, getFileStatements(["test"]))])
  }, 60_000)

  it.skipIf(!DATABASE_URL)(
    "rolls back a test that times out while its query runs once the query completes, with the signal of aroundEach",
    () => {
      const { report, processes } = runVitest("vitest/postgres", { failing: true })

      expect(readVitestOutcomes(JSON.parse(report))).toEqual(
        // The test fails with its timeout, and so does its test transaction, with the reason of the signal.
        getTimeoutOutcomes(
          "TestTimeoutError: Test timed out in 300ms.; TestTimeoutError: Test timed out in 300ms.",
        ),
      )
      expect(processes).toEqual([timeoutLines])
    },
    60_000,
  )
})
