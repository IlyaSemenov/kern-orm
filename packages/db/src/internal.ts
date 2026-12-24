// Types that TypeScript may reference in the declarations emitted for consumers, and that the root does not export.
// The types that only this entry point exports are not a public contract.
// The declarations of the root load it, as `tsdown.config.ts` describes, and `kern-orm` and `kern-orm/db` export its types too; see contributing/decisions/packages/internal-entry-points.md.

export type {
  AcceptedNull,
  AcceptedValues,
  AnyDerivableType,
  AnySqlColumns,
  AnySqlQuery,
  BaseDerivableType,
  DerivableTypeWithParameters,
  GuaranteedColumnKeys,
  HasColumnsKey,
  InitialSqlQueryState,
  IsIndexKey,
  MappedResult,
  MappedType,
  NullableColumnsArguments,
  NullableColumnsOptions,
  OneRow,
  OneValueRows,
  ParameterMapping,
  PickSelectedColumns,
  PresenceKey,
  ResultByRows,
  ResultMode,
  ResultRows,
  SqlColumn,
  SqlColumnsField,
  SqlColumnsOptions,
  SqlColumnsRecord,
  typeValues,
  UntypedValue,
  ValueRows,
} from "./builder"
export type { NotSynchronous } from "./utils/synchronous"
export type { DecodedFields, FieldTypes, SqlQueryResult, SqlQueryState } from "./sql/query"
