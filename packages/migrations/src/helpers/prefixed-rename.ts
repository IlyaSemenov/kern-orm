// Rename of a table together with its objects that are named after it, which `renameTable` builds with `renamePrefixed`.

import { literal, sqlText, unsafeSql } from "kern-db"
import { checkIdentifierLength, maxIdentifierBytes } from "kern-db/builder"

import { quoteDollar } from "../sql"

/**
 * Builds the statement that renames table `from` of the target schema to `to`, and replaces the prefix `<from>_` with `<to>_` in the names of its constraints, indexes, sequences, and extended statistics.
 *
 * It reads the names from the catalog instead of taking a list of names: contributing/decisions/migrations/prefixed-names-of-a-renamed-table.md.
 *
 * - It finds the table in the target schema only, since the new name of a table of a later schema of the search path could find another table in an earlier one, which the opposite rename would then rename.
 * - It fails for an object with the prefix `<to>_` but not `<from>_`, which the opposite rename would rename too, and for a new name of an object that PostgreSQL would truncate.
 * - It keeps an inherited `CHECK` or `NOT NULL` constraint, which PostgreSQL renames only together with that of the parent table.
 * - It keeps the `NOT NULL` constraints of a table with partitions or inheriting tables, since PostgreSQL renames them there by the same name, while a table attached with constraints of its own keeps their names.
 *
 * It throws for a name of the table longer than 63 bytes in UTF-8: PostgreSQL would truncate `from` and find the table, and the opposite rename could not give that name back.
 */
export function buildPrefixedRename(from: string, to: string): string {
  checkIdentifierLength("a table", from)
  checkIdentifierLength("a table", to)
  const fromPrefix = literal(`${from}_`)
  const toPrefix = literal(`${to}_`)
  // The new name of one object may be the old name of another, or of the table, when one of the prefixes starts with the other.
  // Such names differ in length, so this order frees each name before it is taken: renaming `config` to `config_storage` renames `config_storage_a_check` before `config_a_check`.
  const order = unsafeSql(to.startsWith(from) ? "DESC" : "ASC")
  return `DO ${quoteDollar(sqlText`
DECLARE
  target pg_catalog.regclass := pg_catalog.format('%I.%I', pg_catalog.current_schema(), ${literal(from)})::pg_catalog.regclass;
  item record;
BEGIN
  FOR item IN
    WITH object AS (
      SELECT 'TABLE' AS kind, ${literal(from)} AS name, target::pg_catalog.text AS reference
      UNION ALL
      SELECT 'CONSTRAINT', con.conname::pg_catalog.text, NULL
      FROM pg_catalog.pg_constraint AS con
      WHERE con.conrelid = target
        AND con.contype IN ('c', 'n', 'p', 'u', 'x', 'f')
        AND NOT (con.contype IN ('c', 'n') AND con.coninhcount > 0)
        AND NOT (con.contype = 'n' AND EXISTS (SELECT FROM pg_catalog.pg_inherits WHERE inhparent = target))
      UNION ALL
      SELECT 'INDEX', index_class.relname::pg_catalog.text, index.indexrelid::pg_catalog.regclass::pg_catalog.text
      FROM pg_catalog.pg_index AS index
      JOIN pg_catalog.pg_class AS index_class ON index_class.oid = index.indexrelid
      WHERE index.indrelid = target
        -- PostgreSQL renames the index of a constraint with the constraint.
        -- A foreign key has in conindid the index that it references, which need not back a constraint.
        AND NOT EXISTS (
          SELECT FROM pg_catalog.pg_constraint AS con
          WHERE con.conindid = index.indexrelid AND con.contype IN ('p', 'u', 'x')
        )
      UNION ALL
      SELECT 'SEQUENCE', sequence.relname::pg_catalog.text, sequence.oid::pg_catalog.regclass::pg_catalog.text
      FROM pg_catalog.pg_depend AS depend
      JOIN pg_catalog.pg_class AS sequence ON sequence.oid = depend.objid AND sequence.relkind = 'S'
      WHERE depend.classid = 'pg_catalog.pg_class'::pg_catalog.regclass
        AND depend.refclassid = 'pg_catalog.pg_class'::pg_catalog.regclass
        AND depend.refobjid = target
        -- A sequence of a serial column or of OWNED BY, and that of an identity column.
        AND depend.deptype IN ('a', 'i')
      UNION ALL
      SELECT 'STATISTICS', statistic.stxname::pg_catalog.text, pg_catalog.format('%I.%I', namespace.nspname, statistic.stxname)
      FROM pg_catalog.pg_statistic_ext AS statistic
      JOIN pg_catalog.pg_namespace AS namespace ON namespace.oid = statistic.stxnamespace
      WHERE statistic.stxrelid = target
    )
    SELECT
      object.kind,
      object.name,
      object.reference,
      CASE
        WHEN object.kind = 'TABLE' THEN ${literal(to)}
        WHEN pg_catalog.starts_with(object.name, ${fromPrefix})
          THEN ${toPrefix} || pg_catalog.substr(object.name, pg_catalog.length(${fromPrefix}) + 1)
      END AS new_name
    FROM object
    WHERE object.kind = 'TABLE'
      OR pg_catalog.starts_with(object.name, ${fromPrefix})
      OR pg_catalog.starts_with(object.name, ${toPrefix})
    ORDER BY pg_catalog.length(object.name) ${order}
  LOOP
    IF item.new_name IS NULL THEN
      RAISE EXCEPTION 'Cannot rename table % to % with renamePrefixed: the name of its % % already starts with %, so undoing the rename would change it too; rename the table without renamePrefixed, and its objects in steps of their own', ${literal(from)}, ${literal(to)}, pg_catalog.lower(item.kind), item.name, ${toPrefix};
    END IF;
    IF pg_catalog.octet_length(item.new_name) > ${unsafeSql(String(maxIdentifierBytes))} THEN
      RAISE EXCEPTION 'Cannot rename % % to %: the name is longer than ${unsafeSql(String(maxIdentifierBytes))} bytes; rename the table without renamePrefixed, and its objects in steps of their own', pg_catalog.lower(item.kind), item.name, item.new_name;
    END IF;
    IF item.kind = 'CONSTRAINT' THEN
      -- The target gives the current name of the table, which the loop may have renamed already.
      EXECUTE pg_catalog.format('ALTER TABLE %s RENAME CONSTRAINT %I TO %I', target, item.name, item.new_name);
    ELSE
      EXECUTE pg_catalog.format('ALTER %s %s RENAME TO %I', item.kind, item.reference, item.new_name);
    END IF;
  END LOOP;
END
`)}`
}
