# Parameters and SQL fragments

The parameters and SQL fragments of the ORM (`expression/sql.ts`) are [expressions](expressions.md), whose templates also interpolate tables, named rows, and queries; the database layer has [fragments of its own](#sql-fragments-of-the-database-layer), which these templates take too.

- PostgreSQL infers the type of every parameter from the statement text.
  `param` with a type casts its parameter to the cast type of the type, which omits type parameters such as the scale of `numeric(10,2)`, so that the operators of the type apply even where nothing else types the parameter, and type parameters do not constrain its value.
  The cast to an enum named without a schema names the [PostgreSQL schema of the statement](../schemas.md).
  `param(type, value)` creates a typed constant expression that queries can select; kern-orm exports no constants of other types than the Boolean `TRUE` and `FALSE`.
  `param` with an expression adds no cast, since operator definitions use it beside that expression, which types it, unless its type is [composite](expressions.md).
  It returns a value that is already an expression, such as an operand of a generic operator, as it is, keeping its type, if it has one, and the nullability of its TypeScript type.
  A query of one value, such as an operand of a generic operator, becomes an expression with the runtime type of the first argument; types give it as a raw expression when the first argument is raw, and otherwise as an `AnyExpression` of the value of the query, which is `NULL` without its row whatever that type ([queries](../queries/filters.md#queries-in-expressions)).
  The parameter of a plain value can be `NULL` only when the type of the expression can encode that value as `NULL`, whatever the nullability of the expression, such as of `coalesce`.
  A compared value stays without a cast, since the expression it is compared with types it, unless its type is composite, and so does a value interpolated into `sql`.
- A parameter without a type is encoded by its JavaScript type, by the rule of the [database layer](#sql-fragments-of-the-database-layer): it takes a string, a number, a bigint, a Boolean, `null`, a `Date`, or a `Uint8Array`, and JSON and arrays take `param` with a type.
  - `sql`, and so `$query` and `$script`, reject any other value when the template is created, so that the error points at the template.
  - The compiler rejects it in a parameter node of any origin when the statement compiles.
- A string pattern of `like` and `ilike`, or a string that `contains` and the other searches of text take, is PostgreSQL text and is never encoded with the type of the expression, which `transform` can give another representation; an expression keeps its own encoding.
- Raw SQL fragments keep interpolations as nodes; parameters are numbered only when the complete statement is compiled, across nested queries, in the order of the text apart from the definitions of [`WITH`](../sql.md#with).
- `sql` interpolates a query of a table without clauses, such as `db.form`, as the name of its table, which the compiler qualifies with the PostgreSQL schema of the table or of the statement and checks against the tables of a `Db`, as an occurrence of the table.
  - The name of a table of a query bound to a `Db` compiles only in a statement of that `Db`, as a nested query does.
  - A [sequence](../schemas.md) of a schema or a `Db`, such as `db.formNumberSeq`, interpolates as its name in the same way.
- `aliasOf` of `query/alias-of.ts` creates a table of SQL text under an alias, of a table of a `Db`, such as `db.job`, or of the declaration of a table or view, and rejects another query of the table, as `columnsOf` does, a table of `aliasOf`, and declared rows.
  - `sql` interpolates it as the name of its table, as it interpolates the table, followed by `AS` and the quoted alias, by the alias of the node of the name, for `FROM`, `JOIN`, `UPDATE`, `DELETE FROM`, and `INSERT INTO`, which requires `AS`; a statement that takes no alias of a table, such as `TRUNCATE`, must interpolate the table itself.
  - Its property of each column, by the key of the column, is an expression of the type of the column, which has the operators of the type, typed as the reference of the callbacks of queries, `ColumnRefs`, and compiles as the physical name of the column qualified by the quoted alias, such as `"r"."run_at"`.
    It is an `aliasColumn` node rather than a fragment of `identifier`, which takes parentheses as an operand, since a fragment may be any SQL.
  - Its own properties are the references alone, under the keys of the columns, and it has no method, so that a column takes any key; its table and alias are in a private field of its class, which tells it apart, also from a definition whose columns have the keys by which a definition is told, and makes its type nominal, so that types reject a spread of its references.
  - `columnsOf` takes it for the columns of the table qualified by its alias, as their prefix by default ([columns of records](../sql-queries.md#columns-of-records)).
- `rowsOf` of `query/rows-of.ts` creates [declared rows](../schemas.md) under the name that SQL text gives them, such as those of a common table expression or of a derived table, as a function of its own rather than by `aliasOf`, which renders the name of a declared table or view with the alias ([decision](../../decisions/sql-queries/rows-of-sql-text.md)).
  - `sql` interpolates it as the quoted name alone, an `alias` node, without a PostgreSQL schema, wherever the text writes the name: where it defines it, such as `WITH ${s} AS (...)` and `(...) AS ${s}`, and where it reads it, such as `FROM ${s}`.
    The text must write the same identifier at each of these places, which interpolating the value at each of them guarantees: a name that the text writes without quotes is folded to lowercase, and the interpolated name is quoted.
  - Its property of each column is an expression of the type of the column, as that of a table of `aliasOf` is, whose node is an `aliasColumn` node of the physical name that the declared rows hold; `NamedRows` types the properties by `ColumnShapeRefs` of the columns, which `ColumnRefs` of a table is of its columns.
  - Several named rows of one declaration are independent, such as the name of a common table expression and its alias in `FROM ${returned} AS ${r}`.
  - Its class, `RowsName`, and `AliasedTable` extend one class of `query/aliased-source.ts` that holds the node and creates the references, which is not exported from the package, and each has a member of its own for types only, so that `NamedRows` and `TableAlias` are not assignable to each other: a function typed by one of them reads its parameter as rows or as a table, which interpolate differently.
    The member of `RowsName` does not name the declared rows, so a parameter typed by `NamedRows` of declared rows takes the rows of every declaration that has, under the key of each of their columns, a reference assignable to the reference to that column, such as rows of more columns, or of a column of `text` where it requires one of `varchar`.
  - Nothing checks the declared columns against the text, and `columnsOf` rejects declared rows and named rows, in types and at runtime ([backlog](../../../backlog/columns-of-declared-rows-in-results.md)).
- `columnNameOf` of `query/column-name-of.ts` creates a fragment of `identifier` of the physical name of a column of a table of `aliasOf` or of rows of `rowsOf`, without the alias, for the places where PostgreSQL takes the name of a column alone, such as the column list of `INSERT`, a target of `SET`, the columns of `ON CONFLICT`, and the name after `AS` that gives the rows of a common table expression a column ([decision](../../decisions/sql-queries/bare-names-of-columns.md)).
  - It reads the name from the `aliasColumn` node of the reference and rejects a value of any other node at runtime, such as a reference of the callbacks of queries or `j.id.add(1)`, since types do not tell such a reference from another expression.
    An expression that simplifies to the reference, such as `and(TRUE, j.active)`, keeps its node and gives its name, as it is the column.
- `sql` interpolates another query of a table, of any rows and value, as a query in an expression, which keeps its `Db` ([queries](../queries/filters.md#queries-in-expressions)): a query of one value is its value, as an operand is, and another query its statement in parentheses, `(SELECT ...)`, which the text reads, such as with `EXISTS` or `IN` or in `FROM`.
  - The text must name the columns of a subquery in `FROM` after its alias, in the order of the fields of the query other than fixed fields, such as `AS form (field_count)`, rather than by the SQL names of its projections, which differ from the keys of long fields.
    So a query that selects a [varying field of a union](../queries/sources.md#varying-fields) is rejected, since SQL has an encoded value of it, or none when it is fixed in each query.
  - PostgreSQL 18 parses a subquery in further parentheses as a subquery, such as in `EXISTS ((SELECT 1))`, `1 IN ((SELECT 1 UNION SELECT 2))`, `1 = ANY ((SELECT 1 UNION SELECT 2))`, and `FROM ((SELECT 1))`, so the text may put the query in parentheses of its own.
  - A query of `exists` is `EXISTS` of its rows rather than its statement, `(SELECT EXISTS (...))`, which PostgreSQL evaluates as a subquery for each row of a condition instead of joining the rows as a semi-join.
  - It rejects a query of `$select`, a [query of `map` or `transform`](../queries/results.md#converting-results), a mutation, and a query of SQL text.
- `identifier` creates a fragment of a quoted name without parameters, so that the template of a script takes it.
  - It is an expression of the fragment of `identifier` of the [database layer](#sql-fragments-of-the-database-layer), which quotes the names.
  - Several names make a qualified name, such as of a schema and a table, each quoted and joined by dots.
  - It quotes each name whole and never splits it at dots, which a quoted name may contain.
  - It does not qualify the name with the PostgreSQL schema of the statement, since the name may be of any object, such as a column; a table of a `Db` interpolates as the table.
  - It requires at least one name, and every name must be a non-empty string, since PostgreSQL rejects an empty name; it checks them when it is called.
  - It takes no `undefined` for a missing schema, such as `$schemaName` of a `Db` without one, so that a name never loses its schema silently.
  - It is a function of its own, as `sql` and `param` are ([decision](../../decisions/expressions/identifier-function.md)).
- `unsafeSql` creates a fragment of its text as it is, without parameters, so that the template of a script takes it.
  - It is an expression of the fragment of `unsafeSql` of the [database layer](#sql-fragments-of-the-database-layer), which checks that the text is a string, so the caller answers for the text.
  - It takes parentheses as an operand, as a fragment of `identifier` does, since the text may be any SQL.
- `joinSql` joins items into one raw node, separated by `, ` or by a separator, an expression such as a fragment of `sql`, or a fragment of the database layer.
  - An item is what the template of `sql` interpolates, through the same function.
  - It copies the text and the values of a raw node of an item or of the separator into the node, which interpolation leaves without parentheses anyway, so that a list does not nest a node per item.
  - The result is a raw expression, including when every item has a type.
  - It rejects an empty array, as `joinSql` of the [database layer](#sql-fragments-of-the-database-layer) does.

## SQL fragments of the database layer

- `sql`, `joinSql`, `identifier`, `literal`, `unsafeSql`, and `param` of the database layer (`sql/fragment.ts`) create a `SqlFragment`: text with parameters, quoted names, literals, and nested fragments, without expressions, operators, or a type of its value.
  `kern-db` exports them, and `kern-orm/db` re-exports them; both and the root of `kern-orm` export the types `SqlFragment` and `SqlValue`: the templates of `query` of a `Database` and of `queryOn` take a `SqlValue`, and the template of `script` of a `Database` takes only a `SqlFragment`.
- `sqlText` of the database layer renders SQL text without parameters at once, as a function of one fragment or as a template tag that takes only fragments, keeping `$1` in the text of the template, such as in the body of a function, rather than taking it for a parameter ([decision](../../decisions/migrations/sql-scripts.md)).
  - It renders a fragment with a binder that rejects every parameter, at any depth, and renders the fragments of the tag in place, without a fragment of the template.
  - It tells the strings of a template by their shape, an array with `raw` and one string more than the fragments, and rejects at runtime a string and an array of another shape, which would otherwise pass for them, a second argument of the function, and a value interpolated into the tag, which its types also reject.
  - It and `sql` reject a template with an invalid escape sequence, whose string JavaScript gives a tag as `undefined`, so that no fragment renders it.
  - `kern-db` exports it, and `kern-orm/db` re-exports it.
- The template of `sql` takes a fragment, which stays SQL, and the value of a parameter without a type: a string, a number, a bigint, a Boolean, `null`, a `Date`, or a `Uint8Array`.
  - Its types reject any other value, such as an object, an array, or an expression of the ORM, and it rejects them when it is created, with an error that names no ORM: only a type tells how PostgreSQL reads an object or an array.
  - JSON and arrays take `param` with a type.
- `joinSql` joins items into one fragment, separated by `, ` or by a separator fragment.
  - An item is what the template of `sql` takes: a fragment stays SQL, and another value becomes a parameter, also with its check when it is called.
  - It copies the text and the values of the separator and of each fragment into one fragment, so that rendering does not recurse into a fragment per item; the values keep the parameter of a `param` as the same object, which a statement binds once.
  - It rejects an empty array when it is called, since PostgreSQL rejects an empty list in most places of a list, such as `VALUES` and `IN` ([decision](../../decisions/expressions/join-sql-function.md)).
- `literal` creates a fragment of the SQL literal of a value, without parameters, for the places where PostgreSQL takes no parameter, such as the values of `ALTER`, `COMMENT`, and `SET`, and the template of a script ([decision](../../decisions/expressions/literal-and-unsafe-sql.md)).
  - It takes the values that a parameter takes without a type, and writes the literal when it is called, so the fragment has the value as it is then, and an error points at the call.
  - A string is a quoted literal with its quotes doubled, and one with a backslash an escape string with its backslashes doubled, `E'...'`, as `quote_literal` of PostgreSQL writes it, so that the literal keeps its value whatever `standard_conforming_strings` is.
    It rejects a string with a NUL character, which PostgreSQL takes neither in text nor in a statement, and takes any other string as a parameter does, also one with a lone surrogate, which a driver replaces when it encodes the statement or the parameter.
  - A `Date` is the quoted literal of its ISO text and a `Uint8Array` of its hex, the texts of their parameters, which PostgreSQL types by the place of the literal as it types a parameter; it rejects an invalid `Date`.
  - A number and a bigint are their digits without quotes, since places such as `RESTART WITH` take only a numeric constant, a Boolean is `TRUE` or `FALSE`, and `null` is `NULL`.
    It rejects a number that is not finite, which has no numeric constant, and an integer number beyond the safe integers, whose digits may differ from those that the code wrote and which takes a bigint.
  - A negative number is its minus and its digits, without parentheses, which the places of a numeric constant reject, so a template must put a number in parentheses of its own in an expression: after a minus, the minus of the number would start a comment, and a cast binds tighter than it.
  - A template must interpolate the fragment in place of a value: inside a quoted string, a dollar-quoted string, or a comment of the template, a value can end what surrounds it.
    It must separate the fragment from a word before it, such as by a space after a keyword, since the `E` of an escape string would continue the word.
- `unsafeSql` creates a fragment of its text as it is, without parameters, such as of a type with its modifiers or of a comment; it checks only that the text is a string, so the caller answers for the text, which must hold no input of a user.
- `param` takes a type, also of the ORM, and the values that the type accepts, and casts its parameter to its cast type, as `param` of the ORM does.
  - The cast is in parentheses, since text after it could continue its type name, such as a subscript `[1]` after `integer[]`.
- The [columns of a record](../sql-queries.md#columns-of-records) are a fragment of a class of their own, `SqlColumns`, which extends `SqlFragment`, so that every template takes them as a fragment.
- The text and the values of a fragment and the fields of columns are private, and no entry point exports their classes as values, so that a minor version can change how a fragment holds them.
  The layer reads them by static methods of the classes, which code outside `kern-db` cannot reach, and `kern-db/builder` exports `isSqlFragment` to recognize a fragment.
- A fragment is immutable and holds the values of its parameters by reference: rendering encodes them with `encodeParameter` (`sql/parameter.ts`), which also encodes the parameters of the ORM, and rejects `undefined` and a value that a parameter does not take without a type, so a fragment created without these functions cannot pass one.
- `renderFragment` renders a fragment into SQL text with a `ParameterBinder`, which takes each parameter in the order of the text and returns its placeholder, so that the code that compiles the statement numbers the parameters.
  - A binder takes the parameter of `param` with a key, the same object wherever a statement repeats the fragment, so that it can bind the parameter once.
  - `compileFragment` compiles a fragment as a statement of its own, and `sqlText` as SQL text, which rejects every parameter.
  - `compileFragment` binds the parameter of a `param` fragment once, under one placeholder wherever the statement repeats the fragment, since its cast types it the same at every place; it binds another value at each place, since PostgreSQL types it by its place.
    It looks the key up by the identity of the fragment, so two calls of `param` with the same value are two parameters, and it keeps the first `param` apart and creates a map of the others at the second, so that a statement of at most one `param` creates no map ([decision](../../decisions/sql/parameters-of-casts.md)).
- The ORM interpolates a fragment of the layer into `sql`, and so into `$query` and `$script`, as a `fragment` node, which the compiler renders with its compile context as the binder.
  - Its parameters are numbered with those of the statement, and the statement binds the parameter of its `param` once, as that of a cast node ([SQL generation](../sql.md#statements)), so a template gives the same statement through `$query` as through `query` of a `Database`.
  - Only these templates and `joinSql` take a fragment: an operand of an operator or a function takes an expression.
- Interpolation goes one way between the fragments of both packages: the templates of the ORM take a fragment of the layer, and those of the layer take no expression, whose tables, queries, and aliases the compiler of the ORM resolves ([decision](../../decisions/expressions/fragments-of-both-packages.md)).
  - `SqlPart` of the root of `kern-orm` is the type of an expression or a fragment of the layer, as the separator of `joinSql` is, so that a function of hand-written SQL that interpolates a part takes the fragments of both packages.
    It is not another value that a template interpolates as SQL, such as a table of a `Db`, a table of `aliasOf`, or a sequence: such a function takes a fragment of `sql` that interpolates the value.
  - Each function of fragments of the root, `sql`, `joinSql`, `identifier`, `unsafeSql`, and `param`, returns an expression; the import of these functions from the root is a convention of an application, and interpolation holds whichever package built a fragment.
  - `literal` of the layer has no expression at the root, so a template of the ORM takes it as a fragment of the layer.
