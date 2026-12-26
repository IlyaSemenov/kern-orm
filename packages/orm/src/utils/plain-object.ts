/** Tells whether the object `value` is a plain object, of this or another realm, rather than an instance of a class or an array. */
export function isPlainObject(value: object): boolean {
  const prototype: unknown = Object.getPrototypeOf(value)
  return prototype === null || Object.getPrototypeOf(prototype) === null
}
