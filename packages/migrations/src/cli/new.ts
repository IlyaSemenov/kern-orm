// Command `new`: the module of the next migration, the SQL file that it runs, if any, and the list module of the migration modules of the directory.

import { mkdir, open, readdir, readFile, rm, writeFile } from "node:fs/promises"
import { basename, dirname, extname, isAbsolute, join, relative, sep } from "node:path"

import { moduleExtensions } from "../files"
import { compareMigrationNumbers, getMigrationNumber } from "../history"

/** Options of the list module that the command `new` writes. */
export interface MigrationListModuleOptions {
  /** Path of the module, absolute or relative to the working directory, or its `file:` URL. */
  readonly path: string | URL
  /** Whether import specifiers keep the extension of the migration modules, such as `./0001_create_form.ts`; `true` by default. */
  readonly extensions?: boolean
}

/** Options of `createMigration`, with resolved paths. */
export interface CreateMigrationOptions {
  readonly directory: string
  readonly listModule: { readonly path: string; readonly extensions: boolean } | undefined
  /** Returns the text of the module by its key, and whether it is the first migration of the history and the directory. */
  readonly template: (key: string, isFirst: boolean) => string
  /** SQL of the file `<key>.sql` beside the module, which the module of `template` runs; without it, there is no such file. */
  readonly sql?: string
}

/** Migration module of a directory. */
interface MigrationModule {
  readonly key: string
  readonly number: bigint
  readonly fileName: string
}

/** First line of the list module, by which `new` recognizes a module that it may write. */
const listModuleHeader = "// Written by the new command of kern-migrations"

/**
 * Text of a new migration module: `createTable` for the first migration and `addColumn` for a later one.
 *
 * Their names are blank, with comments that name them, and fail to load until they are filled in, so that a migration left as created never applies.
 */
export function getDefaultTemplate(_key: string, isFirst: boolean): string {
  return isFirst
    ? `import { createTable, defineMigration } from "kern-migrations"

export default defineMigration([
  createTable(/* table */ "", {
    id: "uuid PRIMARY KEY DEFAULT gen_random_uuid()",
  }),
])
`
    : `import { addColumn, defineMigration } from "kern-migrations"

export default defineMigration([
  addColumn(/* table */ "", /* column */ "", "text"),
])
`
}

/** Text of a migration module that runs the SQL file `<key>.sql` beside it and cannot be undone. */
export function getSqlFileTemplate(key: string): string {
  // Reading the file works on Node.js and Bun, while Node.js imports text only with an experimental flag.
  return `import { readFile } from "node:fs/promises"

import { defineMigration } from "kern-migrations"

export default defineMigration({
  up: async database => {
    const file = new URL("./${key}.sql", import.meta.url)
    await database.script(await readFile(file, "utf8"))
  },
  irreversible: true,
})
`
}

/**
 * Creates the module of the next migration named `name` in the directory, with its SQL file, if any, and then writes the list module, if any; returns the paths that it wrote, in this order.
 *
 * The number of the migration follows the greatest number of `keys` and of the modules of the directory, with as many digits as the key of that number.
 * It checks the list module and builds its text before it creates the migration, so that a list module written by hand or a module that the list cannot import fails without writing anything.
 * It writes the list from the modules of the directory listed again after it creates the migration, so that the list keeps a migration that another `new` has created meanwhile, and two migrations of one number fail.
 */
export async function createMigration(
  keys: readonly string[],
  name: string,
  options: CreateMigrationOptions,
): Promise<string[]> {
  const { directory, listModule } = options
  if (listModule !== undefined) {
    await checkListModule(listModule.path)
  }
  const modules = await listMigrationModules(directory)
  const existingKeys = [...keys, ...modules.map(module => module.key)]
  const key = getNextKey(existingKeys, name)
  const fileName = `${key}.ts`
  if (listModule !== undefined) {
    formatListModule(
      [...modules, { key, number: getMigrationNumber(key)!, fileName }],
      directory,
      listModule,
    )
  }
  await mkdir(directory, { recursive: true })
  const path = join(directory, fileName)
  const moduleText = options.template(key, existingKeys.length === 0)
  const paths = [path]
  if (options.sql === undefined) {
    await createFile(path, moduleText)
  } else {
    const sqlPath = join(directory, `${key}.sql`)
    await createFile(sqlPath, options.sql)
    try {
      await createFile(path, moduleText)
    } catch (error) {
      // Without its module, the file would make the next `new` of this name fail.
      await removeCreatedFile(sqlPath)
      throw error
    }
    paths.push(sqlPath)
  }
  if (listModule === undefined) {
    return paths
  }
  const text = formatListModule(await listMigrationModules(directory), directory, listModule)
  await mkdir(dirname(listModule.path), { recursive: true })
  await writeFile(listModule.path, text)
  paths.push(listModule.path)
  return paths
}

/** Creates the file `path` with `text`, rejecting when it exists, such as when another process has created it meanwhile; after a failed write, such as on a full disk, it tries to remove the file. */
async function createFile(path: string, text: string): Promise<void> {
  const file = await open(path, "wx")
  try {
    try {
      await file.writeFile(text)
    } finally {
      await file.close()
    }
  } catch (error) {
    await removeCreatedFile(path)
    throw error
  }
}

/** Removes a file that this call has created, ignoring a failure, so that the caller rejects with the error that made it remove the file. */
async function removeCreatedFile(path: string): Promise<void> {
  try {
    await rm(path, { force: true })
  } catch {}
}

/**
 * Lists the migration modules of `directory` in the order of their numbers, and none of a missing directory.
 *
 * A module is a file with the extension of a module whose name without the extension is a key, such as `0001_create_form.ts`; other files, such as `index.ts` and migration tests `*.migration-test.ts`, are not.
 * It rejects two modules of one key or one number, such as of two branches that took one number.
 */
export async function listMigrationModules(directory: string): Promise<MigrationModule[]> {
  let entries
  try {
    entries = await readdir(directory, { withFileTypes: true })
  } catch (error) {
    if (Reflect.get(Object(error), "code") === "ENOENT") {
      return []
    }
    throw error
  }
  const modules: MigrationModule[] = []
  for (const entry of entries) {
    const extension = extname(entry.name)
    if (!entry.isFile() || !moduleExtensions.has(extension)) {
      continue
    }
    const key = entry.name.slice(0, -extension.length)
    const number = getMigrationNumber(key)
    if (number !== undefined) {
      modules.push({ key, number, fileName: entry.name })
    }
  }
  // File names order modules of one number, so that the error names them in the same order on every file system.
  modules.sort(
    (left, right) =>
      compareMigrationNumbers(left.number, right.number) ||
      (left.fileName < right.fileName ? -1 : left.fileName > right.fileName ? 1 : 0),
  )
  for (let index = 1; index < modules.length; index++) {
    const previous = modules[index - 1]!
    const module = modules[index]!
    if (previous.number === module.number) {
      throw new Error(
        `Migrations ${previous.fileName} and ${module.fileName} have the same number: give each migration its own number`,
      )
    }
  }
  return modules
}

/** Returns the key of the migration named `name` that follows the greatest number of `keys`, such as `0010_add_form_slug` after `0009_create_tag`, or `0001_…` without keys. */
function getNextKey(keys: readonly string[], name: string): string {
  let last: { key: string; number: bigint } | undefined
  for (const key of keys) {
    const number = getMigrationNumber(key)
    if (number !== undefined && (last === undefined || number > last.number)) {
      last = { key, number }
    }
  }
  if (last === undefined) {
    return `0001_${name}`
  }
  const digits = last.key.indexOf("_")
  return `${String(last.number + 1n).padStart(digits, "0")}_${name}`
}

/**
 * Rejects a list module that `new` must not write: one named as a migration module, which would replace the migration of its key, and one that exists without the header line, so that `new` never overwrites a module written by hand.
 *
 * It reads the header line without the `\r` of a line ending converted to CRLF, such as by a checkout on Windows.
 */
async function checkListModule(path: string): Promise<void> {
  const fileName = basename(path)
  if (
    getMigrationNumber(fileName.slice(0, fileName.length - extname(fileName).length)) !== undefined
  ) {
    throw new Error(
      `Cannot write the list of migrations to ${path}: name it other than a migration, such as index.ts`,
    )
  }
  let text: string
  try {
    text = await readFile(path, "utf8")
  } catch (error) {
    if (Reflect.get(Object(error), "code") === "ENOENT") {
      return
    }
    throw error
  }
  const firstLine = text.split("\n", 1)[0]!
  if (firstLine.replace(/\r$/, "") !== listModuleHeader) {
    throw new Error(
      `Cannot write the list of migrations to ${path}: the new command writes only a module that starts with the line "${listModuleHeader}"; add the line at the top of the module to let the command write it`,
    )
  }
}

/**
 * Formats the list module: the default export of the loaders of `modules` by key, with import specifiers relative to the list module.
 *
 * It rejects a specifier with `#`, `?`, or `%` rather than escaping it, since Node.js reads a specifier as a URL, and Bun and bundlers read it as a path.
 * It rejects a module that has no relative path from the list module, such as on a different Windows drive.
 */
function formatListModule(
  modules: readonly MigrationModule[],
  directory: string,
  listModule: { readonly path: string; readonly extensions: boolean },
): string {
  const lines = [listModuleHeader, "export default {"]
  for (const module of modules) {
    const fileName = listModule.extensions
      ? module.fileName
      : module.fileName.slice(0, -extname(module.fileName).length)
    const relativePath = relative(dirname(listModule.path), join(directory, fileName))
    // On Windows, `relative` returns the absolute path of a module on another drive.
    if (isAbsolute(relativePath)) {
      throw new Error(
        `Cannot import ${relativePath} from the list of migrations at ${listModule.path}: put the list module on the drive of the migrations`,
      )
    }
    const path = relativePath.split(sep).join("/")
    const specifier = path.startsWith("../") ? path : `./${path}`
    if (/[#?%]/.test(specifier)) {
      throw new Error(
        `Cannot import ${specifier} from the list of migrations: an import specifier must not have #, ?, or %`,
      )
    }
    lines.push(`  ${JSON.stringify(module.key)}: () => import(${JSON.stringify(specifier)}),`)
  }
  lines.push("}", "")
  return lines.join("\n")
}
