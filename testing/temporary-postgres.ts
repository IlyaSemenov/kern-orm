// Tools of the tests of `startTemporaryPostgres`: the server programs of the machine, and what servers leave after a run.

import { spawn, spawnSync } from "node:child_process"
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { setTimeout as sleep } from "node:timers/promises"

/** Directory of the server programs of the machine, where `startTemporaryPostgres` looks for them, or an empty string. */
const serverBinDir = spawnSync(
  "/bin/sh",
  [
    "-c",
    `for program in "$(command -v initdb)" "$(pg_config --bindir)/initdb" $(ls /usr/lib/postgresql/*/bin/initdb | sort -t / -k 5,5nr); do
      dir=$(dirname "$program")
      if [ -x "$program" ] && [ -x "$dir/pg_ctl" ]; then echo "$dir"; break; fi
    done`,
  ],
  { encoding: "utf8" },
).stdout.trim()

/** Tells whether the tests can start a server; in CI they always run, so that a machine without the server programs fails them. */
export const canStartPostgres =
  !!process.env.CI || (serverBinDir !== "" && process.getuid?.() !== 0)

/** Creates a directory for the files of servers, to pass as `TMPDIR`; its short path fits into the address of a socket. */
export function createServerRoot(): string {
  return mkdtempSync("/tmp/kern-test-")
}

/**
 * Creates the directory `bin` in `root` with server programs to pass as `binDir`, and returns its path.
 *
 * They run the programs of the machine after the shell code of `programs`, which may call the program of the machine as `$real`.
 */
export function createBinDir(root: string, programs: { initdb?: string; pg_ctl?: string }): string {
  const binDir = join(root, "bin")
  mkdirSync(binDir)
  for (const name of ["initdb", "pg_ctl"] as const) {
    const code = `#!/bin/sh\nreal='${serverBinDir}/${name}'\n${programs[name] ?? ""}\nexec "$real" "$@"\n`
    writeFileSync(join(binDir, name), code, { mode: 0o755 })
  }
  return binDir
}

/** Returns what the servers started with `root` as `TMPDIR` have left: the directories of their files, and whether a server runs. */
export function findServers(root: string): { directories: string[]; running: boolean } {
  // The command of a server names its directory.
  const { status, stdout } = spawnSync("ps", ["-A", "-ww", "-o", "args="], { encoding: "utf8" })
  if (status !== 0) {
    throw new Error("Cannot list the processes with ps")
  }
  return {
    directories: readdirSync(root).filter(name => name.startsWith("kern-postgres-")),
    running: stdout.includes(`${root}/kern-postgres-`),
  }
}

/** Deletes `root` with the files of its servers, after stopping those that a failed test has left; it throws and keeps the files when one still runs. */
export function removeServerRoot(root: string): void {
  for (const name of findServers(root).directories) {
    const data = join(root, name, "data")
    spawnSync(join(serverBinDir, "pg_ctl"), ["stop", "-m", "immediate", "-D", data])
  }
  if (findServers(root).running) {
    throw new Error(`A server still runs in ${root}`)
  }
  rmSync(root, { recursive: true, force: true })
}

/**
 * Ways to end a process that starts a server, with the outcome that `runServerProcess` expects.
 *
 * After it has printed `The server works`, the process ends itself in one of the first four ways, which `END` names.
 * In the others, the server programs kill the process `TEST_PID` while they run.
 */
export const processEnds: [end: string, outcome: string][] = [
  ["passes", "works, exits with 0"],
  ["fails", "works, exits with 1"],
  ["is interrupted", "works, ends with SIGINT"],
  ["is killed", "works, ends with SIGKILL"],
  ["is killed during initdb", "ends with SIGKILL"],
  ["is killed during the start of the server", "ends with SIGKILL"],
]

/**
 * Runs `cmd`, which starts a server and ends in the way `end` of `processEnds` with its `outcome`, and returns what the server has left, waiting up to 10 seconds until nothing is left.
 *
 * A process that ends in another way than `outcome` rejects with its output; one that hangs is ended with SIGTERM.
 * The process gets `END`, and `BIN_DIR` to pass as `binDir`; it leads a process group of its own, which it may interrupt.
 */
export async function runServerProcess(cmd: string[], cwd: string, end: string, outcome: string) {
  const root = createServerRoot()
  try {
    const kill = 'kill -9 "$TEST_PID"'
    const binDir = createBinDir(root, {
      initdb: end === "is killed during initdb" ? kill : "",
      pg_ctl:
        end === "is killed during the start of the server" ? `[ "$1" = start ] && ${kill}` : "",
    })
    const child = spawn(cmd[0]!, cmd.slice(1), {
      cwd,
      detached: true,
      env: { ...process.env, BIN_DIR: binDir, END: end, TMPDIR: root },
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 30_000,
    })
    let output = ""
    child.stdout.on("data", chunk => (output += chunk))
    child.stderr.on("data", chunk => (output += chunk))
    const ending = await new Promise<string>((resolve, reject) => {
      child.once("error", reject)
      child.once("close", (code, signal) =>
        resolve(signal === null ? `exits with ${code}` : `ends with ${signal}`),
      )
    })
    const actual = output.includes("The server works") ? `works, ${ending}` : ending
    if (actual !== outcome) {
      throw new Error(`Expected a process that ${outcome}, but it ${actual}:\n${output}`)
    }
    let servers = findServers(root)
    for (let i = 0; i < 100 && (servers.running || servers.directories.length > 0); i++) {
      await sleep(100)
      servers = findServers(root)
    }
    return servers
  } finally {
    removeServerRoot(root)
  }
}
