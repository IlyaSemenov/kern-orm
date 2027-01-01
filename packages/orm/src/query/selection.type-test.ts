import { describe, expectTypeOf, test } from "bun:test"

import type { HelperFields, MergeSelection } from "./selection"
import type { EmptyRecord } from "./state"

describe("MergeSelection", () => {
  test("normalizes the fields of the first selection in each branch", () => {
    type Result = MergeSelection<EmptyRecord, { 0: string; label?: number } | { other: boolean }>
    type Open = MergeSelection<EmptyRecord, Record<`field_${string}`, number>>

    expectTypeOf<Result>().toEqualTypeOf<{ "0": string; label?: number } | { other: boolean }>()
    expectTypeOf<Open["field_id"]>().toEqualTypeOf<number | undefined>()
  })

  test("replaces overlapping fields in every branch of the previous records", () => {
    type Result = MergeSelection<
      { id: string; value: string } | { value: boolean },
      { value: number }
    >

    expectTypeOf<Result>().toEqualTypeOf<{ id: string; value: number } | { value: number }>()
  })

  test("merges each branch of the selection independently", () => {
    type Result = MergeSelection<{ id: string; name: string }, { id: number } | { name: boolean }>

    expectTypeOf<Result>().toEqualTypeOf<
      { id: number; name: string } | { id: string; name: boolean }
    >()
  })

  test("normalizes numeric keys in both records before replacing fields", () => {
    type Result = MergeSelection<{ 0: string } | { id: string }, { "0": number }>
    expectTypeOf<Result>().toEqualTypeOf<{ "0": number } | { id: string; "0": number }>()
    expectTypeOf<MergeSelection<{ "0": string }, { 0: number }>>().toEqualTypeOf<{ "0": number }>()
  })

  test("keeps input values and requiredness for optional replacements", () => {
    type Result = MergeSelection<{ id: string }, { id?: number; name?: string }>
    expectTypeOf<Result>().toEqualTypeOf<{ id: string | number | undefined; name?: string }>()
    expectTypeOf<MergeSelection<{ id?: string }, { id: number }>>().toEqualTypeOf<{ id: number }>()
    expectTypeOf<MergeSelection<{ id: string }, { id?: undefined }>>().toEqualTypeOf<{
      id: string | undefined
    }>()
  })

  test("includes both value types for overlapping template index signatures", () => {
    type Left = `left_${string}`
    type Right = `${string}_right`
    type Row = MergeSelection<Record<Left, number>, Record<Right, string>>
    expectTypeOf<Row[Left]>().toEqualTypeOf<number | string | undefined>()
    expectTypeOf<Row[Right]>().toEqualTypeOf<number | string | undefined>()
    expectTypeOf<Row["left_right"]>().toEqualTypeOf<number | string | undefined>()
  })

  test("tracks selected keys in the helper marker", () => {
    type Named = MergeSelection<HelperFields<never>, { name: string }>
    type Identified = MergeSelection<Named, { id: number; name: boolean }>

    expectTypeOf<Named[keyof HelperFields]["keys"]>().toEqualTypeOf<"name">()
    expectTypeOf<Identified[keyof HelperFields]["keys"]>().toEqualTypeOf<"name" | "id">()
    expectTypeOf<Omit<Identified, keyof HelperFields>>().toEqualTypeOf<{
      id: number
      name: boolean
    }>()
    expectTypeOf<Named extends HelperFields<never> ? true : false>().toEqualTypeOf<false>()
    expectTypeOf<Identified extends Named ? true : false>().toEqualTypeOf<false>()
  })
})
