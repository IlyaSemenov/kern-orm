export type { Database, SqlFragment } from "kern-db"
export { identifier, joinSql, literal, sql, sqlText, unsafeSql } from "kern-db"

export type { MigrationDirection } from "./error"
export { MigrationError } from "./error"
export type { AdoptOrCreateOptions } from "./helpers/adopt-or-create"
export { adoptOrCreate } from "./helpers/adopt-or-create"
export type { ColumnChange, ColumnState } from "./helpers/column-changes"
export {
  addColumn,
  addColumns,
  changeColumn,
  changeColumns,
  dropColumn,
  dropColumns,
  renameColumn,
} from "./helpers/columns"
export {
  addConstraint,
  addConstraints,
  changeConstraint,
  dropConstraint,
  dropConstraints,
  renameConstraint,
} from "./helpers/constraints"
export { createEnum, dropEnum } from "./helpers/enums"
export type { ExtensionOptions } from "./helpers/extensions"
export { createExtension } from "./helpers/extensions"
export type { FunctionDefinition, FunctionParameter, FunctionParameters } from "./helpers/functions"
export {
  createFunction,
  defineFunction,
  dropFunction,
  recreateFunction,
  replaceFunction,
} from "./helpers/functions"
export type { IndexOptions, SingletonIndexOptions } from "./helpers/indexes"
export {
  createIndex,
  createSingletonIndex,
  dropIndex,
  dropSingletonIndex,
  renameIndex,
} from "./helpers/indexes"
export type { SequenceOptions, SequenceState } from "./helpers/sequences"
export { changeSequence, createSequence, dropSequence, renameSequence } from "./helpers/sequences"
export { combineSteps, invertStep } from "./helpers/step"
export type {
  ColumnDefinition,
  RenameTableOptions,
  TableChanges,
  TableOptions,
} from "./helpers/tables"
export { alterTable, createTable, dropTable, renameTable } from "./helpers/tables"
export type {
  TriggerDefinition,
  TriggerEvent,
  TriggerMode,
  TriggerModeChange,
  TriggerModesOptions,
  TriggerOptions,
} from "./helpers/triggers"
export {
  buildTriggerModesSql,
  changeTriggerModes,
  createTrigger,
  defineTrigger,
  dropTrigger,
  readTriggerModes,
} from "./helpers/triggers"
export type { ReplaceViewOptions, ViewDefinition, ViewOptions } from "./helpers/views"
export { createView, defineView, dropView, replaceView } from "./helpers/views"
export type {
  MigrationBaseline,
  MigrationBaselineOptions,
  MigrationHistory,
  MigrationHistoryOptions,
  MigrationLoader,
} from "./history"
export { defineMigrations } from "./history"
export type { MigrateOptions, MigrationStatus, RedoOptions, RollbackOptions } from "./migrate"
export { getMigrationStatus, migrate, redo, rollback } from "./migrate"
export type {
  IrreversibleMigrationStep,
  Migration,
  MigrationChange,
  MigrationDatabase,
  MigrationStep,
  ReversibleMigrationStep,
  SchemaAdoption,
} from "./migration"
export { defineMigration } from "./migration"
export type { SqlInput } from "./sql"
export type { MigrationTarget, MigrationTargetDb, MigrationTargetOptions } from "./target"
export { getTargetDatabase, isMigrationTarget } from "./target"
export type {
  DatabaseStructure,
  DescribeStructureOptions,
  StructureObject,
  StructureObjectKind,
} from "./verification/structure"
export { describeStructure } from "./verification/structure"
export type {
  AcceptDifference,
  ChangedObject,
  CheckStructureOptions,
  MissingObject,
  StructureDifference,
  UnexpectedObject,
} from "./verification/structure-check"
export { checkStructure, StructureMismatchError } from "./verification/structure-check"
