// Runtime checks of the options of the migrator: contributing/conventions/argument-checks.md.

/**
 * Names of all the options of type `Options`, as own keys, for `checkOptions`.
 *
 * TypeScript allows extra keys in a variable, so pass an object literal, or declare the variable with `satisfies KnownOptions<Options>`.
 */
export type KnownOptions<Options extends object> = {
  readonly [K in keyof Options]-?: true
}

/**
 * Throws `TypeError` if `options` has a key that is not among `known`, such as a misspelled one, which would otherwise have no effect.
 *
 * The error names what takes the options by `subject`, such as `migrate`.
 *
 * An option of `undefined` is as good as absent, but its key must be known too.
 */
export function checkOptions<Options extends object>(
  subject: string,
  options: Options,
  known: KnownOptions<NoInfer<Options>>,
): void {
  for (const key of Object.keys(options)) {
    if (!Object.hasOwn(known, key)) {
      throw new TypeError(`${subject} has no option ${JSON.stringify(key)}`)
    }
  }
}

/** Throws `TypeError` for a value of option `name` that is set but is not a non-empty string, such as a name of a schema. */
export function checkNameOption(name: string, value: unknown): void {
  if (value !== undefined && (typeof value !== "string" || value === "")) {
    throw new TypeError(`${name} must be a string that is not empty`)
  }
}
