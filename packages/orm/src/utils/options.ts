/**
 * Names of the options of type `Options`, as own keys, for `rejectUnknownOptions`; of any options by default.
 *
 * Declare them with `satisfies KnownOptions<Options>`, so that an object that lacks an option of the type, or has another one, does not compile.
 */
export type KnownOptions<Options extends object = Record<string, unknown>> = {
  readonly [K in keyof Options]-?: true
}

/**
 * Rejects a key of `options` that is not among `known`, such as a misspelled one, which would otherwise have no effect; `subject` names what takes the options in the error, such as `table "form"`.
 *
 * An option of `undefined` is as good as absent, but its key must be known too.
 */
export function rejectUnknownOptions(
  subject: string,
  options: object | undefined,
  known: KnownOptions,
): void {
  if (options === undefined) {
    return
  }
  for (const key of Object.keys(options)) {
    if (!Object.hasOwn(known, key)) {
      throw new TypeError(`${subject} has no option ${JSON.stringify(key)}`)
    }
  }
}
