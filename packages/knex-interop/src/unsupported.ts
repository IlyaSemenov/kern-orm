/** Error of a feature of Knex that would need a connection or a transaction of its own rather than those of the Kern database. */
export function createUnsupportedError(feature: string): TypeError {
  return new TypeError(`The Kern Knex client does not support ${feature}`)
}
