/** Tells whether `T` is `any`: only `any` turns `1 & T` into a type that `0` extends. */
export type IsAny<T> = 0 extends 1 & T ? true : false

// TypeScript infers the parameter of a union of functions as the intersection of theirs.
/**
 * Argument that every function of the union `F` takes, such as `"a"` for `((value: string) => void) | ((value: "a" | null) => void)`.
 *
 * To get the values that fit every member of a union, such as of the columns of `flag ? form.name : form.published`, distribute over it into functions of the value of each member, so that unions within one value stay intact.
 */
export type ArgumentOfEach<F> = [F] extends [(value: infer V) => void] ? V : never

/** Flattens an intersection of object types into one object type, so that editors show its fields; `any` stays `any`. */
export type Simplify<T> = IsAny<T> extends true ? T : { [K in keyof T]: T[K] } & {}

/** Keys of every member of a union `T`, whereas `keyof` of a union gives only those that all its members have. */
export type KeysOfEach<T> = T extends unknown ? keyof T : never

/** Tells whether `T` is a union of several types. */
export type IsUnion<T, Whole = T> = T extends unknown ? ([Whole] extends [T] ? false : true) : false

// A type without properties, `{}`, takes any value, such as a string or an object of other keys, while TypeScript rejects a value that has none of the properties of a type whose properties are all optional.
/** Key that no object has, for an optional property of a type of objects that may have no other keys. */
export declare const noKey: unique symbol
