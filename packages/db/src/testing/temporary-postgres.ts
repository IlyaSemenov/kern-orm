// Test helper that starts an empty PostgreSQL server for a test run without a configured test database.

import type { ChildProcess } from "node:child_process"
import { spawn } from "node:child_process"
import { tmpdir } from "node:os"

/** Options of `startTemporaryPostgres`. */
export interface TemporaryPostgresOptions {
  /** Directory of the server programs `initdb` and `pg_ctl`; without it, they are looked up in `PATH`, by `pg_config --bindir`, and where the packages of Debian and Ubuntu install them. */
  binDir?: string
}

/** PostgreSQL server started by `startTemporaryPostgres`. */
export interface TemporaryPostgres extends AsyncDisposable {
  /**
   * Returns the URL that connects to `database` as a superuser, by default to `postgres`, the empty database of a new server.
   *
   * When `PGDATABASE` is set, Bun SQL connects to the database that it names instead, as with any URL; its `database` option prevents this.
   */
  getUrl(database?: string): string
  /** Stops the server, closing the connections that are still open to it, and deletes its files; it rejects and keeps the files when it cannot confirm that the server stopped, and repeated calls return the same promise. */
  stop(): Promise<void>
}

/**
 * Runs a server from its creation to the deletion of its files, in a process that outlives the test process.
 *
 * The end of its standard input stops the server: the operating system closes the pipe however the test process ends, also when it is killed, during the start too.
 * It prints `started <directory>` and closes its output once the server accepts connections, or prints why the start failed.
 * It exits with an error when the start fails, or when it cannot confirm that the server stopped; then it keeps the files.
 */
const serverScript = String.raw`
# Ctrl-C and task runners signal the processes of the tests, and the output may have no reader left.
trap '' HUP INT TERM PIPE
bin=$1
if [ -z "$bin" ]; then
  # Debian and Ubuntu keep the programs of each version outside of PATH, and pg_config may name a version whose server is not installed.
  for program in "$(command -v initdb)" "$(pg_config --bindir)/initdb" \
    $(ls /usr/lib/postgresql/*/bin/initdb | sort -t / -k 5,5nr)
  do
    if [ -x "$program" ] && [ -x "$(dirname "$program")/pg_ctl" ]; then
      bin=$(dirname "$program")
      break
    fi
  done
fi
if ! [ -x "$bin/initdb" ] || ! [ -x "$bin/pg_ctl" ]; then
  echo "the server programs initdb and pg_ctl are not found: install the PostgreSQL server, or pass their directory as binDir"
  exit 1
fi
dir=$(mktemp -d "$2/kern-postgres-XXXXXX" 2>&1) || {
  echo "$dir"
  exit 1
}
# The server binds its socket by a relative path, but clients connect by the full one, which macOS limits to 103 bytes and Linux to 107.
socket=$dir/data/.s.PGSQL.5432
if [ $(printf %s "$socket" | wc -c) -gt 103 ]; then
  echo "the path of the temporary directory is too long for a Unix socket: set TMPDIR to a shorter one than $2"
  rm -rf "$dir"
  exit 1
fi

# pg_ctl start may fail and still leave a server, whose files must not be deleted while it runs.
stop_server() {
  attempts=0
  while :; do
    "$bin/pg_ctl" status -D "$dir/data"
    # The only status that confirms that no server runs.
    [ $? -eq 3 ] && break
    attempts=$((attempts + 1))
    [ $attempts -gt 30 ] && return 1
    "$bin/pg_ctl" stop -m immediate -D "$dir/data" || sleep 1
  done >/dev/null 2>&1
  rm -rf "$dir"
}

# The root locale of ICU does not depend on the locale of the machine.
create_data() {
  "$bin/initdb" -D "$dir/data" -U postgres -A trust -E UTF8 --no-sync \
    --locale=C --locale-provider=icu --icu-locale=und || return
  # The server accepts connections without a password, so only through a socket in its data directory, which other users cannot open.
  cat >>"$dir/data/postgresql.conf" <<'CONF'
listen_addresses = ''
unix_socket_directories = '.'
port = 5432
fsync = off
synchronous_commit = off
full_page_writes = off
CONF
}
if ! create_data >"$dir/log" 2>&1; then
  cat "$dir/log"
  rm -rf "$dir"
  exit 1
fi
if ! "$bin/pg_ctl" start -w -D "$dir/data" -l "$dir/log" >>"$dir/log" 2>&1; then
  cat "$dir/log"
  stop_server || echo "The server may still run; its files are in $dir"
  exit 1
fi
echo "started $dir"
exec >/dev/null
read -r _
stop_server
`

/** Processes of the servers that run: garbage collection of a process would close its pipe, which stops the server while the tests keep only its URL. */
const running = new Set<ChildProcess>()

/**
 * Starts an empty PostgreSQL server in a temporary directory, from the server programs installed on the machine.
 *
 * The server stops and its files are deleted when the process that started it ends, also when it crashes or is killed, or earlier by `stop`.
 * It does not keep the process running.
 *
 * It works on Linux and macOS, not as root, and requires PostgreSQL built with ICU.
 */
export async function startTemporaryPostgres(
  options: TemporaryPostgresOptions = {},
): Promise<TemporaryPostgres> {
  if (process.getuid?.() === 0) {
    throw new Error(
      "Cannot start a temporary PostgreSQL server as root: the PostgreSQL server refuses to run as root, so run the tests as another user",
    )
  }
  const env: NodeJS.ProcessEnv = {}
  for (const [name, value] of Object.entries(process.env)) {
    // Settings of the developer's own server, such as PGDATA and PGPORT, would change the new one.
    if (!name.startsWith("PG")) {
      env[name] = value
    }
  }
  // On macOS, the server fails to start in an environment without a valid locale, such as of an IDE.
  env.LC_ALL = "C"
  const child = spawn("/bin/sh", ["-c", serverScript, "sh", options.binDir ?? "", tmpdir()], {
    // In a session of its own, Ctrl-C and the end of the terminal do not reach the server.
    detached: true,
    env,
    // An inherited stderr would keep a pipe of the test runner open until the server stops.
    stdio: ["pipe", "pipe", "ignore"],
  })
  running.add(child)
  const exited = new Promise<number | null>((resolve, reject) => {
    child.once("error", reject)
    child.once("exit", resolve)
  }).finally(() => running.delete(child))
  // Handled below, or by `stop`.
  exited.catch(() => {})

  let output = ""
  child.stdout.setEncoding("utf8")
  for await (const chunk of child.stdout) {
    output += chunk
  }
  const prefix = "started "
  if (!output.startsWith(prefix)) {
    await exited
    throw new Error(`Cannot start a temporary PostgreSQL server: ${output.trim()}`)
  }
  const directory = output.slice(prefix.length, -1)
  child.unref()

  const close = async () => {
    child.ref()
    child.stdin.end()
    if ((await exited) !== 0) {
      throw new Error(`Cannot stop the temporary PostgreSQL server in ${directory}`)
    }
  }
  let stopping: Promise<void> | undefined
  const stop = () => (stopping ??= close())
  return {
    getUrl(database = "postgres") {
      const host = encodeURIComponent(`${directory}/data`)
      // Clients read what the URL omits from `PG*` variables, such as PGPORT and PGSSLMODE.
      return `postgres://postgres@localhost:5432/${encodeURIComponent(database)}?host=${host}&port=5432&sslmode=disable`
    },
    stop,
    [Symbol.asyncDispose]: stop,
  }
}
