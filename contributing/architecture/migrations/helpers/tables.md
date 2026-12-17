# Tables, columns, and constraints

- `alterTable` drops, changes, and adds the columns and constraints of records in one `ALTER TABLE`, so that PostgreSQL can validate several `CHECK` constraints in a single scan of the table.
  A column with `initialDefault` adds a second `ALTER TABLE`, which changes only the catalog.
  - It writes the dropped constraints, the dropped columns, the changed columns, the added columns, and the added constraints in this order: a dropped constraint goes before a dropped column, since dropping a column drops its constraints, and dropping before adding replaces a constraint dropped and added under the same name.
  - PostgreSQL changes the types of columns after all drops and before it checks the added constraints, so an added constraint checks the new type, and `using` reads the values before its direction, also of a column that the direction drops but not of one that it adds.
  - Its rollback drops what it adds, changes back what it changes, and adds what it drops.
  - Both directions drop the entries of a record in reverse order and add them in order, since PostgreSQL drops them one by one and rejects dropping an entry that another depends on; an entry must follow the entries of its record it depends on.
    When a step adds or drops both a foreign key and the unique constraint that it references, both must be in `addConstraints` or `dropConstraints`, the unique constraint first, rather than the foreign key as `REFERENCES` in the definition of a column, since both directions drop constraints before columns.
  - It rejects an unknown change, empty changes, and a changed column that the step also drops or adds, which PostgreSQL rejects only when the step runs.
  - `addColumns`, `addConstraints`, and `changeColumns` call it with the changes of one kind, and `addColumn`, `addConstraint`, and `changeColumn` call them with a record of one entry.
  - It takes no renames, since PostgreSQL does not combine `RENAME` with other actions in one `ALTER TABLE`.
- A column that `addColumns`, `dropColumns`, and `alterTable` add, also on rollback, is its SQL definition or an object of the definition and `initialDefault`, whose value fills existing rows, and which the column does not keep as its default ([decision](../../../decisions/migrations/initial-default-of-added-columns.md)).
  - The action that adds the column gives `initialDefault` as its `DEFAULT`, and a second `ALTER TABLE` of the step drops the defaults of such columns, since PostgreSQL runs `DROP DEFAULT` before `ADD COLUMN`, when the new column does not yet exist.
  - Dropping the default reaches the inheriting tables, as any `ALTER TABLE` of a column does, also a column of the same name that an inheriting table had before the step, whose own default it drops.
  - PostgreSQL fills existing rows from the default of `ADD COLUMN` as it does for any added column, so `initialDefault` cannot read other columns, and the definition must give no default.
  - It rejects an unknown property of a column.
- `changeColumn` takes the states of a column before and after the change, which list the same of `type`, `notNull`, and `default`, so that a missing property never means a value; `using` of a state converts the values to its type.
  It builds one `ALTER TABLE` of the actions of the properties that differ.
  When the type changes, it drops a default that the states list before the type and sets it after, since PostgreSQL otherwise casts the old default to the new type and fails, such as `''` of `text` to `integer`.
  In one `ALTER TABLE`, PostgreSQL drops a default before it changes the type and sets one after, whatever the order of the actions.
  - `changeColumns` takes such a change of each column as a tuple of its states by its name, and writes the actions of the columns in turn into one `ALTER TABLE`, in the same order in both directions: PostgreSQL runs the actions of all columns by kind, rewrites the table at most once for all changes of type, and evaluates `using` on the values before the change, so it may read the other columns.
