# Command line

- `runMigrationCli(target, history, options)` runs the command of the arguments of the process, or of `args`, on a target: `migrate [count]`, `rollback [count | all]`, `redo [count]`, `status`, and `new <name>`, named as the functions they call.
- It is a function that a script of the project calls, so that the project runs it with its own runtime and module resolution, such as path aliases, rather than a binary that loads the configuration of the project.
  A project adds commands of its own by handling its arguments before the call and passing the rest in `args`.
- It does not close the database or the driver of the target: the script that created them owns them.
  It never rejects: it prints an error to stderr and sets `process.exitCode` to 1, so that the script closes them after it.
  - A usage error prints its message with a hint to `--help`; arguments without a command print the usage to stderr.
  - An error of a command prints whole with `console.error`, with its stack, `cause`, and the fields of a PostgreSQL error, such as `detail`.
- `migrate`, `rollback`, and `redo` print a line for each key that the call resolves to, also for each key of a baseline, and `status` a line for each key of the status: the keys of `applied` and `pending` of [`getMigrationStatus`](applying.md) in the order of their numbers, and then those of `unknown` ([decision](../../decisions/migrations/replaced-keys-on-the-command-line.md)).
  `status` lists the applied keys of the target rather than the keys that the history loads, so that it shows the replaced keys without modules.
- `--schema` sets the PostgreSQL schema of the target.
  Otherwise, the command line reads `$schemaName` of a `Db` once, before the command, and passes the call the `Database` of the target with that `schemaName`, so that the call does not read it again.
  When the function of the schema throws, such as of the current tenant, which a command line has no context for, the error names `--schema`.
- `new <name>` creates the module of the next migration in `directory`, and never overwrites a file.
  - `<name>` has only letters, digits, `_`, and `-`, so that it makes a key, a file name on every file system, and an import specifier.
  - Its number follows the greatest number of the keys of the history, including the keys that a [baseline](../migrations.md#histories) replaces, and of the migration modules of the directory, with as many digits as the key of that number.
  - The migration modules of a directory are its files of `.ts`, `.mts`, `.js`, or `.mjs` whose name without the extension is a key, so that `index.ts` and migration tests `<key>.migration-test.ts` are not; two modules of one number are an error.
  - The default template is `createTable` for the first migration of the history and the directory, and `addColumn` for a later one, the most common changes; their names are blank, which fail to load until they are filled in, so that a migration left as created never applies.
- With `listModule`, `new` also writes a module whose default export is the loaders of the migration modules of the directory by key, for `defineMigrations` on runtimes without `import.meta.glob`, such as Node.js and Bun.
  - Its import specifiers are relative to the list module, which may be inside the directory or outside it.
    They keep the extensions of the module files, which Node.js requires, unless `extensions` is `false`, for projects that import without extensions through a bundler.
  - A specifier with `#`, `?`, or `%` is an error rather than escaped: Node.js reads a specifier as a URL, and Bun and bundlers read it as a path.
  - `new` writes only a list module that starts with its header line, whatever its line endings, so that it never overwrites a module written by hand; a project creates the list with that line before its first migration, since its script imports the list, and adds the line to a list written by hand to let `new` write it.
  - The list module must not be named as a migration, whose module it would replace.
  - The list module and the migration modules must be on the same Windows drive, since a module on another drive has no relative specifier.
  - `new` checks the list module and builds its text before it creates the migration, so that these errors write nothing.
    It writes the list from the modules of the directory listed again after it creates the migration, so that the list keeps a migration that another `new` has created meanwhile, and two migrations of one number fail.
