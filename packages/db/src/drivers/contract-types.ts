// The types that the declarations of a driver and of its results name, which each entry point of a driver exports, so that a module that imports only this entry point emits its declarations; see contributing/decisions/packages/internal-entry-points.md.

export type {
  Connection,
  Driver,
  DriverColumn,
  DriverResult,
  ListenHandlers,
  ListenSubscription,
  SqlStatement,
  TextValue,
} from "../driver"
