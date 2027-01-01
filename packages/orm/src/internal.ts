// Types that TypeScript may reference in the declarations emitted for consumers.
// The types that only this entry point exports are not a public contract.
// The declarations of the entry points whose values have such types load it, as `tsdown.config.ts` describes.

export type * from "./index"
// The types of kern-db whose names the root declares itself: a consumer may be unable to resolve kern-db, as with pnpm.
export type {
  AnyType as AnyDbType,
  Type as DbType,
  TypeInput as DbTypeInput,
  TypeOutput as DbTypeOutput,
} from "kern-db"
export type {
  BaseOperators,
  ExpressionOperators,
  NonNullUntypedExpression,
  sqlValue,
  SqlValueSource,
  TypedExpression,
} from "./expression/expression"
export type {
  Operand,
  OperandMapping,
  OperandValue,
  SqlOperandValue,
} from "./expression/operators/comparison"
export type {
  BoundOperators,
  MergeOperators,
  NoOperators,
  NotASharedOperator,
  OperatorDefinitions,
  SharedOperator,
  UnsharedOperator,
} from "./expression/operators/definitions"
export type {
  ApplySignature,
  GenericOperator,
  GenericOperatorImplementation,
  GenericOperatorSignature,
} from "./expression/operators/generic"
export type { EqualityOperator, HasEquality } from "./expression/operators/equality"
export type {
  ArithmeticOperator,
  ArithmeticOperators,
  ExactArithmeticOperators,
} from "./expression/operators/arithmetic"
export type {
  AnyJsonContainmentMethod,
  ContainedJson,
  ContainingJson,
  JsonbGetSignature,
  JsonbOperators,
  JsonContainedInSignature,
  JsonContainmentMethod,
  JsonContainsMethod,
  JsonContainsSignature,
  JsonGetSignature,
  JsonGetTextSignature,
  JsonInput,
  JsonKey,
  JsonNullTestSignature,
  JsonOperators,
  JsonPart,
  JsonProperty,
  JsonShapeOf,
  JsonSignature,
  JsonText,
  NoJsonKeys,
  StoredJsonOperators,
  TransformedOperators,
} from "./expression/operators/json"
export type {
  JsonbRemoveSignature,
  JsonbSetSignature,
  JsonPath,
  JsonRemovePathCheck,
  JsonSetPathCheck,
  JsonSetValue,
  NoValueOfEachMember,
  NotARemovablePath,
  NotASettablePath,
} from "./expression/operators/json-change"
export type {
  JsonbHasKeySignature,
  JsonbHasKeysSignature,
  JsonObjectKey,
  NoObjectKeys,
} from "./expression/operators/json-keys"
export type { OrderingOperators } from "./expression/operators/ordering"
export type {
  SubstrSignature,
  TextConversionSignature,
  TextEndSignature,
  TextLengthSignature,
  TextOperators,
  TextSearchSignature,
} from "./expression/operators/text"
export type {
  DistanceOperator,
  DistanceSignature,
  VectorOperators,
} from "./expression/operators/vector"
export type { CombinedCondition, ConditionOperand } from "./expression/predicates"
export type { Fixed } from "./query/fixed"
export type {
  CaseBranch,
  CaseCondition,
  CaseValue,
  CastResult,
  FollowingOperand,
  NoEquality,
  NonNullExpression,
  NullSkippingResult,
  PositionList,
  TypedOperandInput,
  TypedOperandOperators,
} from "./expression/functions"
export type {
  AggregateExpression,
  ComputedAggregateExpression,
  ComputedOperandInput,
  ComputedOperandOutput,
  CountExpression,
  GroupAggregateExpression,
  GroupComputedAggregateExpression,
  GroupValue,
  UnfilteredAggregateOptions,
  UnfilteredStringAggOptions,
} from "./expression/aggregates"
export type {
  ComputedInput,
  ComputedMapping,
  ComputedOutput,
  ComputedResult,
  ComputedValue,
} from "./type/computed-value"
export type {
  ArrayTypeOperators,
  ArrayWithoutEqualityTypeOperators,
  ByteaTypeOperators,
  DateTypeOperators,
  EnumTypeOperators,
  ExactNumberTypeOperators,
  IntervalTypeOperators,
  JsonbTypeOperators,
  JsonTypeOperators,
  NetworkTypeOperators,
  NumberTypeOperators,
  TextTypeOperators,
  TimestampTypeOperators,
  TimestamptzTypeOperators,
  TimeTypeOperators,
  UuidTypeOperators,
  VectorTypeOperators,
} from "./type/operators"
export type { BaseType, ColumnTypesOf, UnmappedType, ValueMapping } from "./type/type"
export type {
  ConvertedScalarQuery,
  OperandUses,
  RequiredScalarQuery,
  ScalarQuery,
  TypedOperand,
  TypedScalarQuery,
  UpdateUses,
  ValuesQuery,
} from "./query/operand"
export type { BindingOf, SingletonInsertMany } from "./query/select"
export type {
  CoalescedState,
  ColumnAggregateState,
  ComputedColumnAggregateState,
  ComputedOperandAggregateState,
  FilteredStateRows,
  FoundQueryState,
  FoundState,
  GroupedState,
  OperandValueAggregateState,
  SelectedOperandType,
} from "./query/select-method-state"
export type {
  EmptyRecord,
  Grouped,
  InitialQueryState,
  QueryState,
  QueryValueType,
  SelectQueryState,
  SingletonQueryState,
  StateOf,
  TableQueryState,
} from "./query/state"
export type { CountValueType } from "./query/aggregate"
export type { ExistsValueType } from "./query/exists"
export type {
  BoundQueryCatch,
  BoundQueryFinally,
  BoundQueryRecover,
  BoundQueryThen,
} from "./query/binding"
export type {
  ConflictActionRequired,
  ConflictKeyRequired,
  ConflictTarget,
  InitialInsertState,
  InitialMutationState,
  InsertMutationState,
  MutationQuery,
  MutationQueryState,
} from "./query/mutation"
export type { ColumnValue, ConflictUpdateSet, UpdateSet } from "./query/values"
export type { AnyRecordQuery, RecordQuery, RecordQueryState, SelectionState } from "./query/record"
export type {
  AnyTransformedQuery,
  TransformedQuery,
  TransformedQueryState,
} from "./query/conversion"
export type { FilteredRows, QueryResult } from "./query/rows"
export type {
  ColumnRefs,
  ColumnShapeRefs,
  QueryContext,
  RelationRefs,
  ThroughRefs,
} from "./query/column-refs"
export type {
  InnerRefs,
  JoinCondition,
  JoinedRefs,
  JoinedState,
  JoinedTables,
  JoinedUses,
  JoinSource,
  JoinSourceCheck,
  LateralSourceCheck,
  LeftColumnRefs,
  LeftRefs,
  NotLateralSource,
  NotOneSource,
  NullableExpression,
  ObjectNeedsCondition,
  QueryJoinCondition,
} from "./query/join"
export type {
  AnyCommonTableExpression,
  CommonTableExpression,
  CteBinding,
  CteColumns,
  ExactColumns,
  exactColumns,
  SameColumnsRows,
} from "./query/cte"
export type {
  NotColumnFields,
  NotRecordSource,
  OperatorsOfEach,
  QueryRows,
  ReadTable,
  SourceColumns,
  SourceQueryCheck,
} from "./query/query-source"
export type {
  NotOneBinding,
  NotRecordsInUnion,
  NotColumnsOfUnion,
  NotUnionKeys,
  UnionCheck,
  UnionColumns,
  UnionState,
} from "./query/union"
export type { AliasedTable } from "./query/alias-of"
export type { RowsName } from "./query/rows-of"
export type { ColumnsRecord, IncludesPrimaryKey } from "./query/columns-of"
export type {
  EqValue,
  RelationValues,
  WhereCallback,
  WhereDefinedValues,
  WhereObject,
  WhereValues,
} from "./query/filters"
export type { ColumnRefKey, MatchCheck, MatchResult, NotAColumn } from "./query/matches"
export type { KeyCheck, NotAKey } from "./query/find"
export type {
  OrderColumnKey,
  OrderColumns,
  OrderFields,
  Ordering,
  OrderKey,
  OrderTerm,
  OrderTerms,
  SelectedRefs,
} from "./query/order"
export type { OnlyDeleted, SoftDeleteQuery } from "./query/derived/deleted-records"
export type { GroupTerms } from "./query/group"
export type { AnyHelper, Helper, HelperEffect } from "./query/helper"
export type {
  AmbiguousSelection,
  AppliedMember,
  ColumnFieldTypes,
  ExpressionInput,
  ExpressionValue,
  FieldsByName,
  FieldTypesAfterSelectionKeys,
  GroupedField,
  GroupedRecord,
  GroupOperandValue,
  GroupSelectionResult,
  HelperFieldKeys,
  HelperFields,
  MappedFieldTypes,
  MergeSelection,
  NestedQuery,
  ReadableFieldTypes,
  RecordFromSelectionKeys,
  ScalarColumnType,
  SelectedFieldTypes,
  Selection,
  SelectionFieldTypes,
  SelectionResult,
  SelectionUses,
  UnmarkedResult,
  UnmarkedValue,
  UntypedFieldMarker,
  VaryingFieldMarker,
} from "./query/selection"
export type { DbMutationState, DbQueryState } from "./execution/db"
export type {
  SchemaObject,
  SchemaObjects,
  SchemaPart,
  SchemaPartRelations,
  SchemaSequences,
  SchemaTables,
  SequenceEntries,
} from "./schema/schema"
export type { SequenceReference, SequenceValue } from "./schema/sequence"
export type {
  DeclaredRelations,
  JoinTable,
  ManyRelationKeys,
  MergeRelations,
  NoRelations,
  OneRelationKeys,
  Relation,
  RelationConstants,
  RelationDeclaration,
  RelationDeclarations,
  RelationKey,
  RelationKind,
  RequiredMember,
  SchemaContext,
  SchemaRelations,
  TableContext,
  TableRelations,
  ThroughKeys,
  UsableRelation,
  UsedRelation,
} from "./schema/relation"
export type { SqlTemplate } from "./expression/sql"
export type { ColumnAttributes, ColumnDefault, KeyKind, ToColumn } from "./table/column"
export type {
  AnyTableKeys,
  ColumnDefinitions,
  ColumnOperators,
  ColumnShape,
  ColumnValues,
  DeclaredRows,
  ComputedFunction,
  KeyColumns,
  ReadableColumn,
  ReadableColumns,
  readableColumns,
  ReadableKey,
  ReadableRecord,
  RowSource,
  SoftDeleteColumnRequired,
  TableKeys,
  ToColumns,
  ToRowColumns,
} from "./table/table"
export type { KeyPredicate, KeyTest, KeyTests } from "./table/unique-key"
