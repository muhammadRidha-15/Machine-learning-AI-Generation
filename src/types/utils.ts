/**
 * Utility Types for Improved Type Safety
 */

/** Extract value types from an object */
export type ValueOf<T> = T[keyof T]

/** Make all properties readonly deeply */
export type ReadonlyDeep<T> = {
  readonly [K in keyof T]: T[K] extends object ? ReadonlyDeep<T[K]> : T[K]
}

/** Non-empty array */
export type NonEmptyArray<T> = [T, ...T[]]

/** Extract const values as union type */
export type ConstValues<T> = T[keyof T]
