# Hex of `bytea` by the native methods alone

When the minimum Node.js version has `toHex` and `fromHex` of `Uint8Array`, which Node.js 25 added, convert the hex of `bytea` (`packages/db/src/type/builtins/bytea.ts`) by them alone, without `Buffer` ([decision](../contributing/decisions/types/hex-of-bytea.md)).
