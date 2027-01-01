// The matrix of docs/orm/comparison.md: kern-orm against other TypeScript ORMs and query builders for PostgreSQL, maintained as contributing/conventions/documentation/user-documentation/comparison-matrices.md describes.

import { defineMatrix } from "vitepress-comparison"

import { version } from "../../../packages/orm/package.json"

import { backlog, research } from "./links"

const drizzle = "https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6"
const kysely = "https://github.com/kysely-org/kysely/blob/v0.29.8"
const prisma = "https://www.prisma.io/docs/orm/v7"
const orchid =
  "https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd"

export const ormMatrix = defineMatrix({
  projects: [
    { id: "kern", name: "kern-orm", version },
    { id: "drizzle", name: "Drizzle ORM", version: "1.0.0-rc.6", url: "https://orm.drizzle.team/" },
    { id: "kysely", name: "Kysely", version: "0.29.8", url: "https://kysely.dev/" },
    { id: "prisma", name: "Prisma ORM", version: "7.10.1", url: "https://www.prisma.io/orm" },
    {
      id: "orchid",
      name: "Orchid ORM",
      version: "1.78.47",
      url: "https://orchid-orm.netlify.app/",
    },
  ],
  groups: [
    {
      id: "queries",
      title: "Queries",
      features: [
        {
          id: "typed-selections",
          title: "Typed selections",
          description:
            "Select the columns and expressions that a query needs, with the type of each record inferred from them.",
          cells: {
            kern: { status: "supported", href: "/orm/queries/selecting#fields" },
          },
        },
        {
          id: "records-by-key",
          title: "Records by a unique key",
          description:
            "Find a record by its primary key or another unique key, also of several columns.",
          cells: {
            kern: { status: "supported", href: "/orm/queries/selecting#record-by-key" },
          },
        },
        {
          id: "single-values",
          title: "Values instead of records",
          description:
            "Get one value, such as an identifier, or the values of a column, instead of records.",
          cells: {
            kern: { status: "supported", href: "/orm/queries/selecting#one-value" },
          },
        },
        {
          id: "existence",
          title: "Whether rows exist",
          description: "Check whether any rows match, without returning them, with `EXISTS`.",
          cells: {
            kern: { status: "supported", href: "/orm/queries/selecting#whether-rows-exist" },
          },
        },
        {
          id: "distinct-rows",
          title: "Distinct rows",
          description: "Leave out duplicate rows with `DISTINCT`.",
          cells: {
            kern: { status: "supported", href: "/orm/queries/selecting#distinct-rows" },
          },
        },
        {
          id: "first-row-of-each-group",
          title: "First row of each group",
          description: "Keep the first row of each group of keys with `DISTINCT ON`.",
          research: research("queries.md#the-first-row-of-each-group"),
          cells: {
            kern: { status: "supported", href: "/orm/queries/selecting#first-row-of-each-group" },
            drizzle: {
              status: "supported",
              note: "`selectDistinctOn`.",
              href: `${drizzle}/drizzle-orm/src/pg-core/db.ts#L189-L191`,
            },
            kysely: {
              status: "supported",
              note: "`distinctOn`.",
              href: `${kysely}/src/query-builder/select-query-builder.ts#L413`,
            },
            orchid: {
              status: "supported",
              note: "`distinct` takes the columns of `DISTINCT ON`.",
              href: `${orchid}/docs/src/guide/query-methods.md#distinct`,
            },
          },
        },
        {
          id: "queries-at-once",
          title: "Independent queries in one statement",
          description:
            "Read the results of independent queries, such as a page of records and the number of users, by one statement.",
          cells: {
            kern: { status: "supported", href: "/orm/queries/selecting#several-queries-at-once" },
          },
        },
        {
          id: "results-converted-in-code",
          title: "Results converted in code",
          description:
            "Convert each record of a query, or its whole result, by a function, such as to a class or a formatted value.",
          research: research("results.md#map-of-a-null-value"),
          cells: {
            kern: { status: "supported", href: "/orm/queries/selecting#results-converted-in-code" },
            orchid: {
              status: "supported",
              note: "`map` converts each record, and `transform` the whole result.",
              href: `${orchid}/docs/src/guide/query-methods.md#map`,
            },
          },
        },
        {
          id: "no-records",
          title: "Queries known to find nothing",
          description:
            "Mark a query as empty, such as for a user without permissions, so that reading its records runs no statement.",
          research: research("queries.md#a-query-known-to-find-no-records"),
          cells: {
            kern: { status: "supported", href: "/orm/queries/filtering#no-records" },
            orchid: {
              status: "supported",
              note: "`none`.",
              href: `${orchid}/docs/src/guide/query-methods.md#none`,
            },
          },
        },
        {
          id: "joins",
          title: "Joins",
          description:
            "Join other tables to the rows of a query, and select and filter by their columns.",
          research: research("queries.md#joins-of-tables"),
          cells: {
            kern: {
              status: "supported",
              note: "`join` and `leftJoin` of tables and of queries wrapped in `from`, including `LATERAL`.",
              href: "/orm/queries/joins",
            },
            drizzle: {
              status: "supported",
              note: "Also right, full, cross, and lateral joins, and joins of subqueries.",
              href: `${drizzle}/drizzle-orm/src/pg-core/query-builders/select.ts#L299-L604`,
            },
            kysely: {
              status: "supported",
              note: "Also right, full, cross, and lateral joins, and joins of subqueries.",
              href: `${kysely}/src/query-builder/select-query-builder.ts#L587-L941`,
            },
            orchid: {
              status: "supported",
              note: "Also right, full, and lateral joins, and joins of relations by name and of subqueries.",
              href: `${orchid}/docs/src/guide/join.md`,
            },
          },
        },
        {
          id: "unions",
          title: "Unions of queries",
          description: "Combine the rows of several queries with `UNION ALL`.",
          research: research("queries.md#unions-of-queries"),
          cells: {
            kern: {
              status: "supported",
              note: "`unionAll(query, otherQuery)`.",
              href: "/orm/queries/unions",
            },
            drizzle: {
              status: "supported",
              note: "`unionAll` as a method and a function, also `intersect` and `except`.",
              href: `${drizzle}/drizzle-orm/src/pg-core/query-builders/select.ts#L665-L690`,
            },
            kysely: {
              status: "supported",
              note: "`unionAll` as a method, also `intersect` and `except`.",
              href: `${kysely}/src/query-builder/select-query-builder.ts#L1328-L1385`,
            },
            orchid: {
              status: "supported",
              note: "`unionAll` as a method, also `intersect` and `except`.",
              href: `${orchid}/packages/pqb/src/query/basic-features/union/union.ts`,
            },
          },
        },
        {
          id: "tagged-unions",
          title: "Unions of records with different fields",
          description:
            "Combine records with different fields and nested records in one query, typed as a union that a constant field tells apart.",
          research: research("queries.md#unions-of-queries"),
          cells: {
            kern: {
              status: "supported",
              note: "`fixed` tags the records of each query of `unionAll`.",
              href: "/orm/queries/unions#records-of-different-kinds",
            },
            drizzle: {
              status: "unsupported",
              note: "The queries select the same fields.",
              href: `${drizzle}/drizzle-orm/src/pg-core/query-builders/select.ts#L606-L636`,
            },
            kysely: {
              status: "unsupported",
              note: "The records have the type of the first query.",
              href: `${kysely}/src/query-builder/select-query-builder.ts#L1328-L1385`,
            },
            orchid: {
              status: "unsupported",
              note: "The records have the type of the first query.",
              href: `${orchid}/packages/pqb/src/query/basic-features/union/union.ts`,
            },
          },
        },
        {
          id: "queries-as-sources",
          title: "Queries as sources",
          description:
            "Select from the rows of another query as a subquery in `FROM`, such as to filter groups by several aggregates.",
          research: research("queries.md#queries-as-sources"),
          cells: {
            kern: {
              status: "supported",
              note: "`from(query)`.",
              href: "/orm/queries/queries-as-sources",
            },
            drizzle: {
              status: "supported",
              note: "`from` takes a query named by `as`.",
              href: `${drizzle}/drizzle-orm/src/pg-core/query-builders/select.ts#L1157-L1164`,
            },
            kysely: {
              status: "supported",
              note: "`selectFrom` takes a query named by `as`.",
              href: `${kysely}/src/query-creator.ts#L93-L114`,
            },
            orchid: {
              status: "supported",
              note: "`from` of a table takes a query.",
              href: `${orchid}/docs/src/guide/query-methods.md#from`,
            },
          },
        },
        {
          id: "common-table-expressions",
          title: "Common table expressions",
          description: "Define a query once with `WITH`, and select from it in several places.",
          research: research("queries.md#common-table-expressions"),
          cells: {
            kern: {
              status: "supported",
              note: "`cte(query)`, read by `from` and joins.",
              href: "/orm/queries/common-table-expressions",
            },
            drizzle: {
              status: "supported",
              note: "`$with` names a query, and `with` adds it to a statement.",
              href: `${drizzle}/drizzle-orm/src/pg-core/db.ts#L111-L181`,
            },
            kysely: {
              status: "supported",
              note: "`with` adds a query under a name.",
              href: `${kysely}/src/query-creator.ts#L544-L669`,
            },
            orchid: {
              status: "supported",
              note: "`with` adds a query under a name.",
              href: `${orchid}/docs/src/guide/advanced-queries.md#with`,
            },
          },
        },
        {
          id: "recursive-queries",
          title: "Recursive queries",
          description:
            "Select the records of a relation of a table to itself at any depth, such as the ancestors of a category, with `WITH RECURSIVE`.",
          cells: {
            kern: {
              status: "unsupported",
              note: "Write the statement as SQL with `db.$query`, whose `select` decodes its rows.",
              href: "/orm/queries/sql-statements#rows",
              plan: backlog("records-of-a-relation-at-any-depth.md"),
            },
          },
        },
      ],
    },
    {
      id: "filtering",
      title: "Filtering, sorting, and pages",
      features: [
        {
          id: "typed-operators",
          title: "Operators typed by the column",
          description:
            "Compare columns with the operators of their type, such as `ilike` of text, whose operands are typed by the column.",
          cells: {
            kern: { status: "supported", href: "/orm/queries/operators" },
          },
        },
        {
          id: "condition-groups",
          title: "Groups of conditions",
          description: "Combine conditions with `AND`, `OR`, and `NOT`.",
          cells: {
            kern: { status: "supported", href: "/orm/queries/filtering#combining-conditions" },
          },
        },
        {
          id: "empty-condition-groups",
          title: "Empty groups of conditions",
          description:
            "Combine a group of conditions that ends up empty, such as of the optional filters of a request, with the other conditions: an empty `AND` group is true, and an empty `OR` group is false.",
          research: research("expressions.md#empty-groups-of-conditions"),
          cells: {
            kern: { status: "supported" },
          },
        },
        {
          id: "optional-conditions",
          title: "Optional conditions",
          description:
            "Pass an object of column values to filter by, skipping properties whose value is `undefined`.",
          research: research("expressions.md#undefined-in-an-object-of-column-values"),
          cells: {
            kern: { status: "supported", href: "/orm/queries/filtering#optional-conditions" },
            orchid: {
              status: "supported",
              note: "`where` leaves out the columns of `undefined`.",
              href: `${orchid}/docs/src/guide/where.md`,
            },
          },
        },
        {
          id: "empty-in-lists",
          title: "`IN` of an empty list",
          description:
            "Compile `IN` of an empty list to a condition that matches no row and keeps the other branches of an `OR`.",
          research: research("expressions.md#in-of-an-empty-list"),
          cells: {
            kern: { status: "supported" },
          },
        },
        {
          id: "queries-as-values",
          title: "Values of other queries in conditions",
          description:
            "Compare a column with the value of another query, such as of an aggregate, in one statement.",
          cells: {
            kern: { status: "supported", href: "/orm/queries/filtering#values-of-other-queries" },
          },
        },
        {
          id: "sorting-by-expressions",
          title: "Sorting by expressions",
          description:
            "Sort rows by an expression or a selected field, such as the length of a name or a computed score.",
          cells: {
            kern: { status: "supported", href: "/orm/queries/sorting#expressions" },
            drizzle: {
              status: "supported",
              note: "`orderBy` takes expressions, or a callback that receives the selected fields.",
              href: `${drizzle}/drizzle-orm/src/pg-core/query-builders/select.ts#L988-L1003`,
            },
            kysely: {
              status: "supported",
              note: "`orderBy` takes expressions and names of selected fields.",
              href: `${kysely}/src/parser/order-by-parser.ts#L22-L26`,
            },
            orchid: {
              status: "supported",
              note: "`order` takes SQL expressions and names of selected fields.",
              href: `${orchid}/packages/pqb/src/query/basic-features/order/order.ts#L20-L50`,
            },
          },
          research: research("queries.md#sorting-by-selected-fields"),
        },
        {
          id: "sorting-by-a-list",
          title: "Sorting by a list of values",
          description:
            "Sort rows in the order of a list of values, such as IDs from a search engine, without SQL text.",
          cells: {
            kern: { status: "supported", href: "/orm/queries/sorting#order-of-a-list" },
          },
          research: research("queries.md#records-in-the-order-of-a-list"),
        },
        {
          id: "reversing-the-order",
          title: "Reversing the order of a query",
          description:
            "Reverse the sort direction and NULL placement for every key without listing the keys again.",
          cells: {
            kern: { status: "supported", href: "/orm/queries/sorting#reversing-the-order" },
          },
        },
        {
          id: "offset-pagination",
          title: "Offset pagination",
          description: "Read a page of rows with `LIMIT` and `OFFSET`.",
          cells: {
            kern: { status: "supported", href: "/orm/queries/sorting#pagination" },
          },
        },
        {
          id: "pages-with-total-count",
          title: "Pages with their total count",
          description: "Read a page of rows together with the number of the rows of all pages.",
          research: research("queries.md#pages-with-a-total"),
          cells: {
            kern: {
              status: "supported",
              note: "`$select` with `count`, or `paginateByPage` with `total: true` from `@kern-orm/pagination`.",
              href: "/orm/queries/sorting#pagination",
            },
            orchid: {
              status: "external",
              note: "orchid-pagination counts and then reads the page.",
              href: "https://github.com/IlyaSemenov/orchid-pagination/blob/f0ce10806d2d2c3bd360e6d9b7e565845d77771c/src/paginators/page/paginator.ts",
            },
          },
        },
        {
          id: "keyset-pagination",
          title: "Keyset pagination",
          description: "Read the page after the sort keys of the last row of the previous page.",
          research: research("queries.md#rows-after-the-values-of-sort-keys"),
          cells: {
            kern: {
              status: "supported",
              note: "`after` of the last record, for columns of the table and selected fields other than aggregates and subqueries.",
              href: "/orm/queries/sorting#rows-after-a-record",
            },
            drizzle: {
              status: "unsupported",
              note: "Its guide writes the condition of the sort keys by hand.",
              href: "https://github.com/drizzle-team/drizzle-orm-docs/blob/da4799761c443c42d688e4ef0290865aba0d7237/src/content/docs/guides/cursor-based-pagination.mdx",
            },
            kysely: {
              status: "unsupported",
              note: "Write the condition of the sort keys by hand, such as with `refTuple` and `tuple`.",
              href: `${kysely}/src/expression/expression-builder.ts#L596-L669`,
            },
            prisma: {
              status: "supported",
              note: "`cursor` names the last record by a unique field, with `skip: 1`.",
              href: `${prisma}/prisma-client/queries/pagination#cursor-based-pagination`,
            },
            orchid: {
              status: "external",
              note: "orchid-pagination adds pages by cursor.",
              href: "https://github.com/IlyaSemenov/orchid-pagination/blob/f0ce10806d2d2c3bd360e6d9b7e565845d77771c/README.md#cursor-pagination",
            },
          },
        },
        {
          id: "cursor-links",
          title: "Previous and next cursors",
          description:
            "Return a page with encoded cursors for both directions, including sort columns omitted from its records.",
          research: research("queries.md#pages-with-cursors"),
          cells: {
            kern: {
              status: "supported",
              note: "`paginateByCursor` of `@kern-orm/pagination`.",
              href: "/orm/extensions/pagination",
            },
            drizzle: {
              status: "unsupported",
              note: "The application builds both the filter and the cursors.",
              href: "https://github.com/drizzle-team/drizzle-orm-docs/blob/da4799761c443c42d688e4ef0290865aba0d7237/src/content/docs/guides/cursor-based-pagination.mdx",
            },
            kysely: {
              status: "unsupported",
              note: "The application builds both the filter and the cursors.",
              href: `${kysely}/src/query-builder/select-query-builder.ts#L2646-L2655`,
            },
            prisma: {
              status: "limited",
              note: "`cursor` takes a unique key and a negative `take` reads backwards. The application builds both cursors.",
              href: `${prisma}/reference/prisma-client-reference#findmany`,
            },
            orchid: {
              status: "external",
              note: "`paginateByCursor` of orchid-pagination.",
              href: "https://github.com/IlyaSemenov/orchid-pagination/blob/f0ce10806d2d2c3bd360e6d9b7e565845d77771c/src/paginators/cursor/paginator.ts",
            },
          },
        },
        {
          id: "soft-delete",
          title: "Soft delete",
          description:
            "Mark records as deleted instead of deleting their rows, and leave them out of queries.",
          research: research("mutations.md#soft-delete"),
          cells: {
            kern: { status: "supported", href: "/orm/soft-delete" },
            orchid: {
              status: "supported",
              href: `${orchid}/docs/src/guide/soft-delete.md`,
            },
          },
        },
        {
          id: "default-scopes",
          title: "Default scopes",
          description:
            "Apply a condition that a table declares, such as that a record is not archived, to all its queries and the relations to it, unless a query leaves it out.",
          cells: {
            kern: {
              status: "unsupported",
              note: "A helper applies a condition by name, and an updatable view with the condition can be declared as a table of its own.",
              plan: backlog("default-scopes.md"),
            },
            orchid: {
              status: "supported",
              note: "A scope of a table named `default` applies to every query.",
              href: `${orchid}/docs/src/guide/scopes.md`,
            },
          },
        },
      ],
    },
    {
      id: "relations",
      title: "Relations",
      features: [
        {
          id: "related-records",
          title: "Related records in one statement",
          description:
            "Select the related records of each row, at any depth, typed and loaded by one SQL statement.",
          research: research("nested-rows.md#related-records-in-one-statement"),
          cells: {
            kern: { status: "supported", href: "/orm/queries/relations" },
            drizzle: {
              status: "supported",
              note: "Relational queries of `db.query` load relations as `LEFT JOIN LATERAL` subqueries.",
              href: `${drizzle}/drizzle-orm/src/pg-core/dialect.ts#L912-L932`,
            },
            kysely: {
              status: "limited",
              note: "It has no relations: nest a correlated subquery of each relation in `jsonArrayFrom` or `jsonObjectFrom` by hand.",
              href: `${kysely}/site/docs/recipes/0001-relations.md`,
            },
            prisma: {
              status: "preview",
              note: "`include` loads relations in one statement only with the preview feature `relationJoins`, and in a query per table otherwise.",
              href: `${prisma}/prisma-client/queries/relation-queries#relation-load-strategies-preview`,
            },
            orchid: {
              status: "supported",
              note: "Relations selected in `select` load as `LEFT JOIN LATERAL` subqueries.",
              href: `${orchid}/docs/src/guide/join.md#L37`,
            },
          },
        },
        {
          id: "sorted-related-records",
          title: "Sorted and limited related records",
          description:
            "Sort the related records of each record, and keep the first ones of each record.",
          cells: {
            kern: { status: "supported", href: "/orm/queries/relations#sorting-and-pagination" },
          },
        },
        {
          id: "filtered-related-records",
          title: "Filtered related records",
          description:
            "Select only the related records that match conditions, such as the required fields of each form.",
          cells: {
            kern: { status: "supported", href: "/orm/queries/relations" },
          },
        },
        {
          id: "related-aggregates",
          title: "Aggregates of related records",
          description:
            "Select the number or another aggregate of the related records of each record.",
          cells: {
            kern: {
              status: "supported",
              href: "/orm/queries/relations#aggregates-of-related-records",
            },
          },
        },
        {
          id: "filters-by-related-records",
          title: "Filters by related records",
          description:
            "Find the records that have, or lack, related records that match conditions.",
          research: research("expressions.md#filters-by-related-records"),
          cells: {
            kern: { status: "supported", href: "/orm/queries/filtering#related-records" },
            drizzle: {
              status: "supported",
              note: "`where` of relational queries takes the conditions under the name of the relation.",
              href: `${drizzle}/drizzle-orm/src/relations.ts#L2239-L2284`,
            },
            kysely: {
              status: "limited",
              note: "It has no relations: write the subquery of `exists`, which compares its columns with those of the outer table, by hand.",
              href: `${kysely}/site/docs/recipes/0006-expressions.md#creating-reusable-helpers`,
            },
            prisma: {
              status: "supported",
              note: "Relations to many take the conditions under `some`, `none`, or `every`.",
              href: `${prisma}/prisma-client/queries/relation-queries#relation-filters`,
            },
            orchid: {
              status: "supported",
              note: "`whereExists` and `whereNotExists` take the name of the relation or a callback that returns its filtered query.",
              href: `${orchid}/docs/src/guide/where.md#whereexists`,
            },
          },
        },
        {
          id: "sorting-by-related-records",
          title: "Sorting by related records",
          description:
            "Sort records by an aggregate or a value of their related records, such as forms by the number of their fields.",
          cells: {
            kern: { status: "supported", href: "/orm/queries/sorting#related-records" },
          },
        },
        {
          id: "relation-conditions",
          title: "Relations declared with a condition",
          description:
            "Declare a relation of the related records that match a condition, such as the published posts of a user.",
          research: research("schemas.md#relations-with-a-condition"),
          cells: {
            kern: {
              status: "limited",
              note: "`where` of a relation takes values of columns and `null`. For other conditions, filter the related records where you select them.",
              href: "/orm/schemas#relations-with-a-condition",
              plan: backlog("other-conditions-of-relations.md"),
            },
            drizzle: {
              status: "supported",
              note: "`where` of a relation takes conditions on columns, combined with `AND`, `OR`, and `NOT`, and SQL in `RAW`.",
              href: `${drizzle}/drizzle-orm/src/relations.ts#L1656-L1716`,
            },
            orchid: {
              status: "supported",
              note: "A relation takes query methods such as `where`; records created through it get the values of the condition.",
              href: `${orchid}/docs/src/guide/relations.md#on---relation-with-a-condition`,
            },
          },
        },
        {
          id: "through-relations",
          title: "Relations through other relations",
          description:
            "Query the related records of related records, such as the answers of a form through its fields, as a relation.",
          cells: {
            kern: {
              status: "limited",
              note: "`many` accepts one intermediate table in `through`, such as the fields that link a form to its answers. For a longer path, nest the relations in `select`.",
              href: "/orm/schemas#relations-through-a-table",
              plan: backlog("relations-through-several-tables.md"),
            },
            drizzle: {
              status: "limited",
              note: "Use `through` on the columns of a relation to specify one intermediate table.",
              href: `${drizzle}/drizzle-orm/src/relations.ts#L163-L190`,
            },
            orchid: {
              status: "supported",
              note: "`through` of `hasMany` and `hasOne` names two relations, and `chain` queries the related records of related records.",
              href: `${orchid}/docs/src/guide/relation-queries.md#chain`,
            },
          },
        },
        {
          id: "many-to-many-relations",
          title: "Many-to-many relations",
          description: "Relate the records of two tables through a join table.",
          research: research("schemas.md#many-to-many-relations"),
          cells: {
            kern: {
              status: "supported",
              note: "`through` of `many` names the join table and its keys.",
              href: "/orm/schemas#relations-through-a-table",
            },
            drizzle: {
              status: "supported",
              note: "`through` of the columns of a relation names those of the join table.",
              href: `${drizzle}/drizzle-orm/src/pg-core/dialect.ts#L876-L880`,
            },
            prisma: {
              status: "supported",
              note: "Prisma manages the join table of an implicit relation. A join table that you define is a model between the two, whose records a query nests.",
              href: `${prisma}/prisma-schema/data-model/relations/many-to-many-relations`,
            },
            orchid: {
              status: "supported",
              note: "`hasAndBelongsToMany` names the join table and its keys.",
              href: "https://github.com/romeerez/orchid-orm/blob/orchid-orm@1.78.47/docs/src/guide/relations.md#hasandbelongstomany",
            },
          },
        },
        {
          id: "columns-of-join-tables",
          title: "Columns of join tables",
          description:
            "Select, filter, and sort the related records of a many-to-many relation by the columns of its join table, such as when each user became an editor of a form.",
          research: research("schemas.md#columns-of-join-tables"),
          cells: {
            kern: {
              status: "supported",
              note: "Use `$through` in relation query callbacks to read join table columns.",
              href: "/orm/queries/relations#columns-of-the-join-table",
            },
            prisma: {
              status: "supported",
              note: "A join table with columns of its own is a model that you query, with the related record nested in each row.",
              href: `${prisma}/prisma-schema/data-model/relations/many-to-many-relations`,
            },
          },
        },
      ],
    },
    {
      id: "expressions",
      title: "Expressions",
      features: [
        {
          id: "arithmetic",
          title: "Typed arithmetic",
          description:
            "Add, subtract, multiply, and divide expressions with a typed result, such as `price * quantity`.",
          research: research("expressions.md#arithmetic-of-expressions"),
          cells: {
            kern: { status: "supported", href: "/orm/queries/operators#arithmetic" },
            drizzle: {
              status: "limited",
              note: "Its operators compare values; write arithmetic in a `sql` fragment.",
              href: `${drizzle}/drizzle-orm/src/sql/expressions/conditions.ts`,
            },
            kysely: {
              status: "supported",
              note: "`eb(lhs, op, rhs)` takes an arithmetic operator and types the result by its left operand.",
              href: `${kysely}/src/expression/expression-builder.ts#L172-L190`,
            },
          },
        },
        {
          id: "conditional-values",
          title: "Typed CASE expressions",
          description: "Choose a typed result by conditions with a SQL `CASE` expression.",
          cells: {
            kern: { status: "supported", href: "/orm/queries/expressions#values-by-conditions" },
          },
        },
        {
          id: "non-null-assertions",
          title: "Non-null assertions",
          description:
            "Tell TypeScript that a selected expression is never `NULL`, such as a nullable column whose `NULL` values the query leaves out.",
          research: research("expressions.md#nullability-of-expressions"),
          cells: {
            kern: {
              status: "supported",
              href: "/orm/queries/expressions#values-that-are-never-null",
            },
            kysely: {
              status: "supported",
              note: "`$notNull()` of an expression, or `$narrowType` of the result of a query.",
              href: `${kysely}/src/query-builder/select-query-builder.ts#L302-L335`,
            },
          },
        },
        {
          id: "json-operators",
          title: "JSON operators",
          description:
            "Filter and select by the properties of JSON values, such as `config->>'type'`, typed by their shape.",
          research: research("expressions.md#properties-of-json-values"),
          cells: {
            kern: { status: "supported", href: "/orm/queries/operators#json-properties" },
            drizzle: {
              status: "unsupported",
              note: "A query writes the operators in `sql`.",
            },
            kysely: {
              status: "supported",
              note: "Types do not tell that a required key may be missing, nor that `->>` gives a number as text.",
              href: "https://github.com/kysely-org/kysely/blob/v0.29.8/src/query-builder/json-path-builder.ts",
            },
            prisma: {
              status: "limited",
              note: "Filters take a path of keys, which types do not check, and a query selects whole values.",
              href: "https://www.prisma.io/docs/orm/v7/prisma-client/special-fields-and-types/working-with-json-fields",
            },
            orchid: {
              status: "limited",
              note: "Operators of `jsonb` columns and functions of JSON paths, whose keys types do not check.",
              href: `${orchid}/docs/src/guide/where.md#jsonb-column-operators`,
            },
          },
        },
        {
          id: "array-operators",
          title: "Array operators",
          description: "Filter by the elements of array columns, such as with `@>` and `&&`.",
          cells: {
            kern: {
              status: "unsupported",
              note: "Write the operator in a fragment of `sql(type)`.",
              href: "/orm/queries/sql-fragments#types-of-fragments",
              plan: backlog("operators-of-arrays-and-text-search.md#arrays"),
            },
          },
        },
        {
          id: "full-text-search",
          title: "Full-text search",
          description:
            "Match `tsvector` values against a `tsquery`, and sort by the rank of the match.",
          cells: {
            kern: {
              status: "unsupported",
              note: "Write the operator in a fragment of `sql(type)`.",
              href: "/orm/queries/sql-fragments#types-of-fragments",
              plan: backlog("operators-of-arrays-and-text-search.md#full-text-search"),
            },
          },
        },
        {
          id: "date-arithmetic",
          title: "Date and interval arithmetic",
          description:
            "Add an interval to a timestamp, or subtract timestamps, with a typed result.",
          cells: {
            kern: {
              status: "unsupported",
              note: "Write the expression in a fragment of `sql(type)`, which decodes its result by the type.",
              href: "/orm/queries/sql-fragments#types-of-fragments",
              plan: backlog("arithmetic-of-dates-and-intervals.md"),
            },
          },
        },
        {
          id: "text-concatenation",
          title: "Text concatenation",
          description: "Concatenate text, such as of a full name, without a SQL fragment.",
          cells: {
            kern: {
              status: "unsupported",
              note: "Write the expression in a fragment of `sql(type)`, which decodes its result by the type.",
              href: "/orm/queries/sql-fragments#types-of-fragments",
              plan: backlog("concatenation-of-text.md"),
            },
          },
        },
        {
          id: "vector-distances",
          title: "pgvector distances",
          description:
            "Store embeddings in `vector` columns and sort by their distances with the operators of pgvector.",
          research: research("expressions.md#vectors-of-pgvector"),
          cells: {
            kern: { status: "supported", href: "/orm/queries/operators#vector-distances" },
            drizzle: {
              status: "supported",
              note: "`vector` of `pg-core`, and functions of distances such as `cosineDistance`.",
              href: `${drizzle}/drizzle-orm/src/sql/functions/vector.ts`,
            },
            kysely: {
              status: "external",
              note: "pgvector-node adds the type and the functions of distances.",
              href: "https://github.com/pgvector/pgvector-node/blob/v0.3.1/src/kysely/index.js",
            },
            prisma: {
              status: "unsupported",
              note: "A `vector` column is `Unsupported`, which the client leaves out, so its queries are SQL text.",
              href: "https://github.com/prisma/orm/issues/18442",
            },
            orchid: {
              status: "unsupported",
              note: "A `vector` column is a custom type of `unknown` values without operators.",
              version: "pqb 0.73.49",
              href: "https://github.com/romeerez/orchid-orm/blob/69c1e00283a9c08d1422d1dae6e6ef9caa52fd38/packages/pqb/src/columns/column-types/custom-type.ts",
            },
          },
        },
        {
          id: "other-vector-types",
          title: "Other pgvector types",
          description:
            "Store `halfvec`, `sparsevec`, and `bit` vectors, and sort by their distances.",
          cells: {
            kern: {
              status: "unsupported",
              note: "Define `halfvec` as a custom type with `withOperators(vectorOperators)`, which adds its distances.",
              href: "/orm/custom-types",
              plan: backlog("other-vector-types-of-pgvector.md"),
            },
            drizzle: {
              status: "supported",
              note: "`halfvec`, `sparsevec`, and `bit` of `pg-core`, with `hammingDistance` and `jaccardDistance`.",
              href: `${drizzle}/drizzle-orm/src/sql/functions/vector.ts`,
            },
          },
        },
      ],
    },
    {
      id: "aggregates",
      title: "Aggregates",
      features: [
        {
          id: "aggregates",
          title: "Aggregate functions",
          description: "Compute `count`, `sum`, `avg`, `min`, and `max` over the rows of a query.",
          cells: {
            kern: { status: "supported", href: "/orm/queries/aggregates#aggregates" },
          },
        },
        {
          id: "filtered-aggregates",
          title: "Aggregates of some rows",
          description:
            "Aggregate only the rows that match a condition, such as the published forms beside all forms, with `FILTER`.",
          cells: {
            kern: {
              status: "supported",
              href: "/orm/queries/aggregates#several-aggregates-at-once",
            },
          },
        },
        {
          id: "groups",
          title: "Groups of rows",
          description:
            "Aggregate groups of rows with `GROUP BY`, filter the groups with `HAVING`, and sort them by aggregates.",
          cells: {
            kern: { status: "supported", href: "/orm/queries/aggregates#grouping" },
          },
        },
        {
          id: "aggregate-nullability",
          title: "Nullability of aggregates",
          description:
            "Type `sum`, `min`, and other aggregates as nullable only where they can return `NULL`, such as over no rows.",
          research: research("aggregates.md#aggregates-of-a-group"),
          cells: {
            kern: { status: "supported", href: "/orm/queries/aggregates" },
            kysely: {
              status: "limited",
              note: "`sum` and `avg` are typed without `null`, and its documentation recommends adding it by hand.",
              href: `${kysely}/src/query-builder/function-module.ts#L216`,
            },
            orchid: {
              status: "limited",
              note: "`min`, `max`, `sum`, and `avg` are nullable also in groups, which always have rows.",
              href: `${orchid}/docs/src/guide/aggregate.md#min`,
            },
          },
        },
        {
          id: "distinct-aggregates",
          title: "Aggregates of distinct values",
          description:
            "Aggregate the distinct values of an expression beyond counting them, such as `sum(DISTINCT amount)`.",
          cells: {
            kern: {
              status: "unsupported",
              note: "`countDistinct` counts distinct values; write another aggregate in a fragment of `sql(type)`, which decodes its result by the type.",
              href: "/orm/queries/aggregates",
              plan: backlog("other-options-of-aggregate-functions.md"),
            },
            orchid: {
              status: "supported",
              note: "`distinct` of aggregate functions.",
              href: `${orchid}/docs/src/guide/aggregate.md`,
            },
          },
        },
        {
          id: "window-functions",
          title: "Window functions",
          description:
            "Compute a value over a window of rows with `OVER`, such as a running total.",
          cells: {
            kern: {
              status: "unsupported",
              note: "Write the expression in a fragment of `sql(type)`, which decodes its result by the type.",
              href: "/orm/queries/sql-fragments#types-of-fragments",
              plan: backlog("other-options-of-aggregate-functions.md"),
            },
            orchid: {
              status: "supported",
              note: "`over` of aggregate functions.",
              href: `${orchid}/docs/src/guide/aggregate.md`,
            },
          },
        },
      ],
    },
    {
      id: "composing",
      title: "Composing queries",
      features: [
        {
          id: "conditional-clauses",
          title: "Conditional clauses",
          description:
            "Add a clause to a query only when a condition holds, without breaking the chain of calls.",
          research: research("queries.md#conditional-clauses"),
          cells: {
            kern: { status: "supported", href: "/orm/queries/composing#conditional-clauses" },
            kysely: {
              status: "supported",
              note: "`$if`.",
              href: `${kysely}/src/query-builder/select-query-builder.ts#L1848-L1851`,
            },
            orchid: {
              status: "supported",
              note: "`modify` and `if`.",
              href: `${orchid}/docs/src/guide/query-methods.md#modify`,
            },
          },
        },
        {
          id: "query-helpers",
          title: "Reusable clauses",
          description:
            "Define clauses once, such as the fields that several places select, and apply them to the queries of a table.",
          research: research("queries.md#reusable-clauses"),
          cells: {
            kern: { status: "supported", href: "/orm/queries/helpers" },
            orchid: {
              status: "supported",
              note: "`makeHelper` and `useHelper`.",
              href: `${orchid}/docs/src/guide/query-methods.md#makehelper`,
            },
          },
        },
        {
          id: "reusable-expressions",
          title: "Reusable conditions and expressions",
          description:
            "Define a condition or an expression of a table once, with arguments, and filter, select, and sort by it.",
          cells: {
            kern: { status: "supported", href: "/orm/queries/expressions#reusable-expressions" },
          },
        },
        {
          id: "reusable-queries",
          title: "Reusable queries",
          description:
            "Build a query once and run it wherever it is awaited, each time in the transaction current then.",
          research: research("queries.md#queries-as-promises"),
          cells: {
            kern: { status: "supported", href: "/orm/queries/composing#reusable-queries" },
          },
        },
        {
          id: "result-types",
          title: "Types of query results",
          description:
            "Name the type of the records of a query, such as for the return type of a function, without writing it by hand.",
          cells: {
            kern: { status: "supported", href: "/orm/queries/composing#reusable-queries" },
          },
        },
      ],
    },
    {
      id: "mutations",
      title: "Mutations",
      features: [
        {
          id: "bulk-inserts",
          title: "Inserts of many records",
          description: "Insert many records by one statement.",
          cells: {
            kern: { status: "supported", href: "/orm/queries/mutations#many-records" },
          },
        },
        {
          id: "returning",
          title: "Changed records returned",
          description:
            "Return the fields of the inserted, updated, or deleted records with `RETURNING`.",
          cells: {
            kern: { status: "supported", href: "/orm/queries/mutations#results" },
          },
        },
        {
          id: "mutation-relations",
          title: "Related records of changed records",
          description:
            "Select the related records of the records that a mutation changes, in the statement of the mutation.",
          research: research("mutations.md#related-records-selected-by-a-mutation"),
          cells: {
            kern: { status: "supported", href: "/orm/queries/mutations#results" },
          },
        },
        {
          id: "unrestricted-changes",
          title: "Changes of every row only on request",
          description:
            "Reject an update or a delete without filters, such as of a filter object that ends up empty, unless the query allows every row.",
          research: research("mutations.md#update-and-delete-without-a-restriction"),
          cells: {
            kern: {
              status: "supported",
              note: "A query of a singleton table changes its row without `all`.",
              href: "/orm/queries/mutations#rows-to-change",
            },
          },
        },
        {
          id: "updates-without-values",
          title: "Updates without values",
          description:
            "Run an update of no columns, such as of a request that changes no field, as a change of no row that still returns the selected records.",
          research: research("mutations.md#update-without-values"),
          cells: {
            kern: { status: "supported", href: "/orm/queries/mutations#updating" },
          },
        },
        {
          id: "increments",
          title: "Atomic increments",
          description: "Set a column from its current value in an update, such as `viewCount + 1`.",
          research: research("mutations.md#increment-of-a-column"),
          cells: {
            kern: { status: "supported", href: "/orm/queries/mutations#updating" },
            kysely: {
              status: "supported",
              note: "`set` takes `eb('age', '+', 1)`.",
              href: `${kysely}/src/expression/expression-builder.ts#L125-L141`,
            },
            prisma: {
              status: "supported",
              note: "`increment`, `decrement`, `multiply`, and `divide`, one per field.",
              href: `${prisma}/reference/prisma-client-reference#atomic-number-operations`,
            },
            orchid: {
              status: "supported",
              note: "`increment` and `decrement`.",
              href: `${orchid}/docs/src/guide/update.md#increment`,
            },
          },
        },
        {
          id: "json-property-changes",
          title: "Changes of JSON properties",
          description:
            "Change or delete one property of a JSON column in an update, such as `settings.limit`, without writing the whole value, with types that check the path and the new value.",
          research: research("expressions.md#changes-of-a-property-of-a-json-value"),
          cells: {
            kern: { status: "supported", href: "/orm/queries/operators#changing-a-property" },
            drizzle: {
              status: "unsupported",
              note: "A query writes `jsonb_set` in `sql`.",
            },
            kysely: {
              status: "unsupported",
              note: "A query writes `jsonb_set` in `sql`; the builder of JSON paths only reads.",
              href: `${kysely}/src/query-builder/json-path-builder.ts#L95-L181`,
            },
            prisma: {
              status: "unsupported",
              note: "An update takes the whole value.",
              href: "https://github.com/prisma/prisma-engines/blob/7.10.1/query-compiler/schema/src/build/input_types/fields/data_input_mapper/update.rs#L42-L59",
            },
            orchid: {
              status: "limited",
              note: "`jsonSet`, `jsonReplace`, `jsonInsert`, and `jsonRemove`. Types check neither the paths nor the new values.",
              href: `${orchid}/packages/pqb/src/columns/operators.ts#L506-L620`,
            },
          },
        },
        {
          id: "nullability-of-query-values",
          title: "Nullability of query values",
          description:
            "Set a column that is not nullable from a query in an insert or an update, with types that reject a query that allows a missing row or a `NULL` value.",
          research: research("mutations.md#queries-as-values-of-columns-that-are-not-nullable"),
          cells: {
            kern: { status: "supported", href: "/orm/queries/mutations#inserting" },
            drizzle: {
              status: "unsupported",
              note: "A value takes a query only in a `sql` fragment, whose value types do not check.",
              href: `${drizzle}/drizzle-orm/src/pg-core/query-builders/insert.ts#L42-L54`,
            },
            kysely: {
              status: "limited",
              note: "Types reject a query of a nullable column, but do not tell a query that allows a missing row.",
              href: `${kysely}/src/parser/expression-parser.ts#L17-L27`,
            },
            orchid: {
              status: "limited",
              note: "Types reject `getOptional` and a query of a nullable column, but accept `takeOptional` after `get`.",
              href: `${orchid}/packages/pqb/src/query/query.ts#L243-L253`,
            },
          },
        },
        {
          id: "upserts",
          title: "Upserts in one statement",
          description:
            "Insert a record or update the existing one with `ON CONFLICT ... DO UPDATE`, so that concurrent upserts do not fail with a unique violation.",
          research: research("mutations.md#upserts-of-the-record-of-a-key"),
          cells: {
            kern: {
              status: "supported",
              href: "/orm/queries/mutations#records-that-already-exist",
            },
            orchid: {
              status: "supported",
              note: "`onConflict` with `merge`; its `upsert` of a record runs an `UPDATE`, and an `INSERT` only when the update finds no row, so of two concurrent upserts of a missing record one fails.",
              href: `${orchid}/docs/src/guide/create.md#onconflict`,
            },
          },
        },
        {
          id: "inserts-that-skip-conflicts",
          title: "Inserts that skip conflicting rows",
          description:
            "Insert records, and skip each one whose key already exists, with `ON CONFLICT ... DO NOTHING`.",
          research: research("mutations.md#inserts-that-skip-the-rows-that-conflict"),
          cells: {
            kern: {
              status: "supported",
              href: "/orm/queries/mutations#records-that-already-exist",
            },
            orchid: {
              status: "supported",
              note: "`onConflictDoNothing`.",
              href: `${orchid}/docs/src/guide/create.md#onconflictdonothing`,
            },
          },
        },
        {
          id: "inserts-that-return-existing",
          title: "Inserts that return the existing record",
          description:
            "Insert a record, or get the existing record of its key unchanged, with values that only a new record takes.",
          research: research("mutations.md#inserts-that-return-the-existing-record"),
          cells: {
            kern: {
              status: "supported",
              note: "`onConflict` with `doSelect`.",
              href: "/orm/queries/mutations#records-that-already-exist",
            },
            orchid: {
              status: "supported",
              note: "`orCreate`, which runs a `SELECT`, and an `INSERT` only when it finds no record, so of two concurrent calls for a missing record one may fail.",
              href: `${orchid}/docs/src/guide/create.md#orcreate`,
            },
          },
        },
        {
          id: "defaults-in-code",
          title: "Defaults computed in code",
          description:
            "Compute the default of a column in code for each inserted record, such as an identifier.",
          research: research("mutations.md#defaults-of-columns-in-code"),
          cells: {
            kern: { status: "supported", href: "/orm/tables#defaults-in-code" },
            drizzle: {
              status: "supported",
              note: "`$defaultFn`.",
              href: `${drizzle}/drizzle-orm/src/pg-core/dialect.ts#L678-L698`,
            },
            orchid: {
              status: "supported",
              note: "A callback of `.default`; a value or a SQL fragment is a default of the database.",
              href: `${orchid}/docs/src/guide/common-column-methods.md#default`,
            },
          },
        },
        {
          id: "defaults-of-updates",
          title: "Defaults of updates",
          description:
            "Fill a column that an update does not set, such as the time of the last change, with a value computed for each update.",
          research: research("mutations.md#defaults-of-updates"),
          cells: {
            kern: { status: "supported", href: "/orm/tables#defaults-of-updates" },
            drizzle: {
              status: "supported",
              note: "`$onUpdate`.",
              href: "https://orm.drizzle.team/docs/column-types",
            },
            prisma: {
              status: "limited",
              note: "`@updatedAt` sets the time of the update; other values need a value in each update.",
              href: `${prisma}/reference/prisma-schema-reference`,
            },
            orchid: {
              status: "supported",
              note: "`setOnUpdate`, and `timestamps()` for the time of the last change.",
              href: `${orchid}/docs/src/guide/common-column-methods.md#setonupdate`,
            },
          },
        },
        {
          id: "mutation-hooks",
          title: "Hooks of mutations",
          description:
            "Run code of the table before or after each insert, update, or delete of its records.",
          cells: {
            kern: {
              status: "unsupported",
              note: "Call your code beside the mutations, in a transaction with them.",
              href: "/orm/transactions",
              plan: backlog("hooks-of-mutations.md"),
            },
          },
        },
        {
          id: "bulk-updates",
          title: "Bulk updates with per-row values",
          description:
            "Update several records, each with its own values, in one statement matched by a key.",
          cells: {
            kern: {
              status: "unsupported",
              note: "Write the statement as SQL with `db.$query`.",
              href: "/orm/queries/sql-statements",
              plan: backlog("updating-records-with-values-of-each.md"),
            },
            orchid: {
              status: "supported",
              note: "`updateMany` and `updateManyBy`.",
              href: `${orchid}/docs/src/guide/update.md#updatemany`,
            },
          },
        },
        {
          id: "insert-select",
          title: "Inserts from a query",
          description: "Insert the records that a query selects with `INSERT ... SELECT`.",
          cells: {
            kern: {
              status: "unsupported",
              note: "Write the statement as SQL with `db.$query`.",
              href: "/orm/queries/sql-statements",
              plan: backlog("inserting-the-records-of-a-query.md"),
            },
            orchid: {
              status: "supported",
              note: "`createOneFrom` and `createForEachFrom`.",
              href: `${orchid}/docs/src/guide/create.md#createonefrom-insertfrom`,
            },
          },
        },
        {
          id: "merge-statements",
          title: "`MERGE` statements",
          description:
            "Insert, update, or delete the rows of a table by whether they match the rows of a source, with `MERGE`.",
          cells: {
            kern: {
              status: "unsupported",
              note: "Write the statement as SQL with `db.$query`.",
              href: "/orm/queries/sql-statements",
              plan: backlog("merge-statements.md"),
            },
          },
        },
        {
          id: "inserts-beyond-the-parameter-limit",
          title: "Inserts beyond the parameter limit in one call",
          description:
            "Insert more values than the 65535 parameters of one statement by one call, such as tens of thousands of records.",
          research: research("mutations.md#inserts-beyond-the-parameter-limit"),
          cells: {
            kern: {
              status: "unsupported",
              note: "Call `insertMany` with batches of the records in a transaction.",
              href: "/orm/queries/mutations#many-records",
              plan: backlog("bulk-inserts-beyond-the-parameter-limit.md"),
            },
            orchid: {
              status: "supported",
              note: "It splits such an insert into several statements.",
              href: "https://github.com/romeerez/orchid-orm/pull/811",
            },
          },
        },
        {
          id: "values-before-an-update",
          title: "Values before an update",
          description:
            "Return the values of a changed row before the update, with `old` of `RETURNING` of PostgreSQL 18.",
          cells: {
            kern: {
              status: "unsupported",
              note: "Write the statement as SQL with `db.$query`, whose `select` decodes its rows.",
              href: "/orm/queries/sql-statements#rows",
              plan: backlog("values-before-an-update.md"),
            },
          },
        },
        {
          id: "moves-to-a-position",
          title: "Moves of a record to a position",
          description:
            "Move a record to a position in an ordered list, such as after a drag and drop, by its ID and the new position.",
          research: research("mutations.md#moving-a-record-to-a-position-in-an-ordered-list"),
          cells: {
            kern: {
              status: "supported",
              note: "`reorder` of `@kern-orm/reorder`.",
              href: "/orm/extensions/reorder",
            },
          },
        },
        {
          id: "moves-to-another-list",
          title: "Moves between lists",
          description: "Move a record to a position in another ordered list in one call.",
          cells: {
            kern: {
              status: "supported",
              note: "Pass `group` to `reorder` of `@kern-orm/reorder`.",
              href: "/orm/extensions/reorder#moving-between-lists",
            },
          },
        },
        {
          id: "nested-writes",
          title: "Nested writes",
          description: "Insert or update a record together with its related records in one call.",
          cells: {
            kern: { status: "unsupported", plan: backlog("relation-aware-mutations.md") },
          },
        },
      ],
    },
    {
      id: "tables",
      title: "Tables and schemas",
      features: [
        {
          id: "composite-keys",
          title: "Keys of several columns",
          description:
            "Declare primary and unique keys of several columns, and find records by them.",
          cells: {
            kern: { status: "supported", href: "/orm/tables#keys" },
          },
        },
        {
          id: "column-names",
          title: "Column names apart from keys",
          description:
            "Name a column in the database apart from its key in code, such as `form_id` for `formId`.",
          cells: {
            kern: { status: "supported", href: "/orm/tables#column-names" },
          },
        },
        {
          id: "naming-conventions",
          title: "Custom naming conventions",
          description:
            "Convert the keys of columns to their names by any function, such as for a legacy database.",
          research: research("schemas.md#column-naming-conventions"),
          cells: {
            kern: { status: "supported", href: "/orm/tables#naming-conventions" },
            orchid: {
              status: "declined",
              note: "It has only its own `snakeCase`, and its maintainers declined a function of names.",
              href: "https://github.com/romeerez/orchid-orm/issues/197",
            },
          },
        },
        {
          id: "views",
          title: "Existing views",
          description: "Query an existing view with results typed by its declared columns.",
          research: research("schemas.md#reading-postgresql-views"),
          cells: {
            kern: { status: "supported", href: "/orm/views" },
            drizzle: {
              status: "supported",
              note: "`pgView(name, columns).existing()`.",
              href: "https://orm.drizzle.team/docs/views",
            },
            prisma: {
              status: "preview",
              note: "The preview feature `views` gives a read-only model of a `view` block.",
              href: `${prisma}/prisma-schema/data-model/views`,
            },
            orchid: {
              status: "supported",
              note: "`defineView` of its table factory.",
              href: "https://unpkg.com/orchid-orm@1.78.61/dist/index.d.ts",
              version: "1.78.61",
            },
          },
        },
        {
          id: "materialized-views",
          title: "Materialized views",
          description: "Query an existing materialized view with typed results.",
          research: research("schemas.md#reading-postgresql-views"),
          cells: {
            kern: { status: "supported", href: "/orm/views" },
            prisma: {
              status: "unsupported",
              note: "Its schema has no materialized views.",
              href: `${prisma}/prisma-schema/data-model/views`,
            },
            orchid: {
              status: "supported",
              note: "`defineView` of a materialized view, which is read-only.",
              href: "https://unpkg.com/orchid-orm@1.78.61/dist/index.d.ts",
              version: "1.78.61",
            },
          },
        },
        {
          id: "read-only-tables",
          title: "Read-only tables",
          description:
            "Declare a table that the application must not change, such as one that another application owns, so that types reject its inserts, updates, and deletes.",
          cells: {
            kern: { status: "unsupported", plan: backlog("read-only-tables.md") },
            drizzle: {
              status: "unsupported",
              note: "`insert`, `update`, and `delete` take any `PgTable`.",
              href: `${drizzle}/drizzle-orm/src/pg-core/async/db.ts#L172-L234`,
            },
            kysely: {
              status: "limited",
              note: "The type `ReadonlyKysely` rejects changes of every table of an instance, and `ColumnType` with `never` rejects the values of a column, but not deletes of its table.",
              href: `${kysely}/src/readonly/readonly-kysely.ts#L28-L61`,
            },
            prisma: {
              status: "unsupported",
              note: "Every model has queries that change its records; only the model of a view lacks them.",
              href: `${prisma}/prisma-schema/data-model/models#queries-crud`,
            },
            orchid: {
              status: "supported",
              note: "`readOnly: true` of `defineTable`.",
              href: `${orchid}/docs/src/guide/define-tables.md#readonly-tables`,
            },
          },
        },
        {
          id: "singleton-tables",
          title: "Singleton tables",
          description:
            "Declare a table of at most one row, such as of settings, read and changed without a key.",
          research: research("schemas.md#tables-of-one-row"),
          cells: {
            kern: { status: "supported", href: "/orm/singleton-tables" },
            orchid: {
              status: "unsupported",
              note: "Pass a constant key to every query, or read the row with `take` and change it with `all`.",
              href: "https://github.com/romeerez/orchid-orm/issues/752",
            },
          },
        },
        {
          id: "sequences",
          title: "Sequences",
          description:
            "Take the next value of a sequence in a query, in the PostgreSQL schema of the tables.",
          cells: {
            kern: { status: "supported", href: "/orm/sequences" },
          },
        },
        {
          id: "computed-columns",
          title: "Computed columns",
          description:
            "Define a column of a table as an expression over its other columns, which queries select, filter, and sort by.",
          research: research("schemas.md#computed-columns"),
          cells: {
            kern: { status: "supported", href: "/orm/tables#computed-columns" },
            orchid: {
              status: "supported",
              note: "`computed` of a table.",
              href: `${orchid}/docs/src/guide/computed-columns.md`,
            },
          },
        },
        {
          id: "fields-computed-at-runtime",
          title: "Fields computed in code",
          description:
            "Define a field of a table that code computes from its columns, which queries select by its key.",
          cells: {
            kern: {
              status: "limited",
              note: "Select the columns and add the field in `map` of a helper.",
              href: "/orm/queries/helpers#fields-computed-in-code",
              plan: backlog("fields-computed-at-runtime.md"),
            },
            orchid: {
              status: "supported",
              note: "`computeAtRuntime` and `computeBatchAtRuntime`.",
              href: `${orchid}/docs/src/guide/computed-columns.md`,
            },
          },
        },
        {
          id: "generated-columns",
          title: "Generated columns",
          description:
            "Declare a column that the database computes, which inserts and updates reject.",
          cells: {
            kern: { status: "unsupported", plan: backlog("generated-columns.md") },
          },
        },
        {
          id: "postgresql-schemas",
          title: "Tables of a PostgreSQL schema",
          description: "Query the tables of a PostgreSQL schema that `search_path` does not find.",
          cells: {
            kern: { status: "supported", href: "/orm/schemas#postgresql-schemas" },
          },
        },
        {
          id: "several-postgresql-schemas",
          title: "Tables of several PostgreSQL schemas in one query",
          description:
            "Relate and join tables of different PostgreSQL schemas, such as those of the application and of a billing service.",
          research: research("schemas.md#tables-of-several-postgresql-schemas-in-one-query"),
          cells: {
            kern: {
              status: "supported",
              note: "`schemaName` of a table.",
              href: "/orm/schemas#tables-of-several-postgresql-schemas",
            },
            drizzle: {
              status: "supported",
              note: "`pgSchema`.",
              href: `${drizzle}/drizzle-orm/src/pg-core/schema.ts#L11-L42`,
            },
            kysely: {
              status: "supported",
              note: "Qualified names in the types of the database.",
              href: `${kysely}/site/docs/recipes/0007-schemas.md`,
            },
            prisma: {
              status: "supported",
              note: "`@@schema`.",
              href: "https://www.prisma.io/docs/orm/v7/prisma-schema/data-model/multi-schema",
            },
            orchid: {
              status: "supported",
              note: "`schema` of a table.",
              href: `${orchid}/docs/src/guide/define-tables.md#table-db-schema`,
            },
          },
        },
        {
          id: "schema-per-tenant",
          title: "A schema per tenant",
          description:
            "Serve the PostgreSQL schema of each request, such as of its tenant, from one instance, while shared tables stay in their schema.",
          research: research("schemas.md#postgresql-schemas-chosen-at-runtime"),
          cells: {
            kern: { status: "supported", href: "/orm/multiple-schemas" },
            drizzle: {
              status: "unsupported",
              note: "A table belongs to the schema of its definition.",
              href: `${drizzle}/drizzle-orm/src/pg-core/schema.ts#L11-L42`,
            },
            kysely: {
              status: "limited",
              note: "`withSchema` gives an instance per schema, and the shared tables are qualified in the types of the database.",
              href: `${kysely}/site/docs/recipes/0007-schemas.md`,
            },
            prisma: {
              status: "unsupported",
              note: "A schema per tenant requires a client per schema.",
              href: "https://github.com/prisma/prisma/blob/7.10.1/packages/adapter-pg/src/pg.ts#L171-L173",
            },
            orchid: {
              status: "supported",
              note: "The `schema` option of `orchidORM` takes a function, called for every query.",
              href: `${orchid}/docs/src/guide/orm-setup.md#global-db-schema`,
            },
          },
        },
        {
          id: "shared-code-of-schemas",
          title: "Code shared by several schemas",
          description:
            "Write a function once for the tables that several schemas share, such as of tenants and of the application, typed by those tables.",
          cells: {
            kern: {
              status: "supported",
              note: "Code without a `Db` builds queries from the schema, such as `schema.form`, and runs them with `$execute` of a `Db`.",
              href: "/orm/queries/composing#queries-without-a-db",
            },
          },
        },
        {
          id: "database-of-the-context",
          title: "Database of the current context",
          description:
            "Run the queries of one imported instance on the database that dependency injection gives the current context, such as of a test.",
          cells: {
            kern: { status: "supported", href: "/orm/schemas#database-of-the-current-context" },
          },
        },
      ],
    },
    {
      id: "types",
      title: "Types",
      features: [
        {
          id: "exact-values",
          title: "Values without loss of precision",
          description:
            "Read the values that JavaScript numbers and dates cannot hold exactly, such as of `numeric` and `bigint`, without loss.",
          cells: {
            kern: { status: "supported", href: "/orm/types#built-in-types" },
          },
        },
        {
          id: "enums",
          title: "Enum types",
          description: "Type a column of a PostgreSQL enum by the union of its values.",
          cells: {
            kern: { status: "supported", href: "/orm/types#built-in-types" },
          },
        },
        {
          id: "narrowing-values",
          title: "Narrowing column values",
          description:
            "Restrict the values of a column to a narrower type, such as a union of strings that a `CHECK` constraint allows or the shape of a JSON value, checked against the type of the column.",
          research: research("schemas.md#unions-of-column-values"),
          cells: {
            kern: {
              status: "limited",
              note: "`of<T>()` narrows the values that a column returns and accepts to the same type, so a type that accepts more values than it returns, such as `Date` of `timestamptz`, loses them.",
              href: "/orm/types#narrowing-values",
              plan: backlog("narrowing-returned-and-accepted-values-apart.md"),
            },
            drizzle: {
              status: "limited",
              note: "`$type<T>()` takes any type, also one outside the values of the column; `text({ enum })` infers a union from a list of strings.",
              href: `${drizzle}/drizzle-orm/src/column-builder.ts`,
            },
            orchid: {
              status: "supported",
              note: "`narrowType` narrows the values of a column, and `narrowAllTypes` narrows the values that it returns and accepts apart.",
              href: `${orchid}/docs/src/guide/common-column-methods.md#narrowalltypes`,
            },
          },
        },
        {
          id: "json-null",
          title: "JSON `null` distinct from SQL `NULL`",
          description: "Write, filter, and read a JSON `null` value apart from SQL `NULL`.",
          research: research("schemas.md#json-null-values-told-from-null"),
          cells: {
            kern: { status: "supported", href: "/orm/types#json-null-values" },
            drizzle: {
              status: "unsupported",
              note: "It writes `null` as `NULL`, and a result has `null` for both.",
              href: `${drizzle}/drizzle-orm/src/sql/sql.ts#L433-L436`,
            },
            kysely: {
              status: "unsupported",
              note: "It passes `null` as `NULL`, and a result has what the driver parsed, `null` for both.",
              href: `${kysely}/src/dialect/postgres/postgres-driver.ts#L231-L234`,
            },
            prisma: {
              status: "limited",
              note: "`Prisma.JsonNull` and `Prisma.DbNull` tell them apart in writes and filters, and a result has `null` for both.",
              href: "https://github.com/prisma/prisma/blob/7.10.1/packages/client/tests/functional/json-null-types/tests.ts#L11-L27",
            },
            orchid: {
              status: "unsupported",
              note: "It writes `null` as `NULL`, and a result has `null` for both.",
              href: "https://github.com/romeerez/orchid-orm/blob/orchid-orm@1.78.47/docs/src/guide/columns-types.md#L486-L501",
            },
          },
        },
        {
          id: "null-as-another-value",
          title: "`NULL` read as another value",
          description:
            "Read the `NULL` of a column as a value other than `null`, such as `undefined`, where `null` is a value of the column, such as a JSON `null` value.",
          research: research("schemas.md#null-read-as-another-value"),
          cells: {
            kern: { status: "supported", href: "/orm/types#json-null-as-null" },
          },
        },
        {
          id: "values-stored-as-null",
          title: "Values stored as `NULL`",
          description:
            "Write a value of the application, such as an empty string of a form, as `NULL`, and match it with `IS NULL` in a filter of the value.",
          cells: {
            kern: { status: "supported", href: "/orm/types#values-that-stand-for-null" },
          },
        },
        {
          id: "derived-types",
          title: "Column types converted in code",
          description:
            "Derive a column type whose values code converts, such as to `Date` or `Decimal`, keeping the operators of the SQL type.",
          cells: {
            kern: { status: "supported", href: "/orm/types#deriving-types" },
          },
        },
        {
          id: "custom-types",
          title: "Custom column types",
          description:
            "Define a column type for a PostgreSQL type that the library lacks, such as `ltree` of an extension.",
          cells: {
            kern: { status: "supported", href: "/orm/custom-types" },
          },
        },
        {
          id: "custom-operators",
          title: "Operators of custom types",
          description:
            "Give a custom type the operators that PostgreSQL has for it, typed by its values.",
          cells: {
            kern: { status: "supported", href: "/orm/custom-types#operators" },
          },
        },
        {
          id: "types-read-by-an-expression",
          title: "Types read by a SQL expression",
          description:
            "Define a custom type whose values a query selects through a SQL expression, such as `ST_AsGeoJSON(value)`.",
          research: research("schemas.md#types-read-by-a-sql-expression"),
          cells: {
            kern: {
              status: "supported",
              href: "/orm/custom-types#reading-values-by-an-expression",
            },
            drizzle: {
              status: "unsupported",
              note: "`customType` converts values in JavaScript, and a query selects the column as it is.",
              href: `${drizzle}/drizzle-orm/src/pg-core/columns/custom.ts#L200-L235`,
            },
          },
        },
        {
          id: "standalone-column-types",
          title: "Standalone column types",
          description:
            "Export a column type, such as `cryptoAmount`, from a module or an npm package, and use it in the table definitions of another project.",
          research: research("schemas.md#column-types-defined-apart-from-tables"),
          cells: {
            kern: { status: "supported", href: "/orm/custom-types" },
            orchid: {
              status: "declined",
              note: "Column types come from the table factory of a project, and its maintainers declined types defined apart from it.",
              href: "https://github.com/romeerez/orchid-orm/issues/405",
            },
          },
        },
        {
          id: "branded-types",
          title: "Branded types",
          description:
            "Brand the values of a column, such as an identifier, so that types reject a mixed-up value of another column.",
          cells: {
            kern: {
              status: "limited",
              note: "Narrow the column with `of<T>()` to a branded type that you declare.",
              href: "/orm/types#narrowing-values",
              plan: backlog("branded-types-of-columns.md"),
            },
            orchid: {
              status: "supported",
              note: "`brand()`.",
              href: `${orchid}/docs/src/guide/common-column-methods.md#brand`,
            },
          },
        },
        {
          id: "validation-schemas",
          title: "Validation schemas",
          description:
            "Derive the schemas of a validation library, such as Zod, for the records that a table reads and takes.",
          cells: {
            kern: { status: "unsupported", plan: backlog("validation-schemas-of-tables.md") },
          },
        },
      ],
    },
    {
      id: "transactions",
      title: "Transactions",
      features: [
        {
          id: "ambient-transactions",
          title: "Transactions without passing them around",
          description:
            "Run the queries of called functions in the current transaction without a transaction object passed to them.",
          research: research("transactions.md#ambient-transactions"),
          cells: {
            kern: { status: "supported", href: "/orm/transactions" },
            drizzle: {
              status: "unsupported",
              note: "Only the queries of the `tx` passed to the callback of `transaction` run in it.",
              href: `${drizzle}/drizzle-orm/src/pg-core/async/db.ts#L410-L415`,
            },
            kysely: {
              status: "unsupported",
              note: "Only the queries of the transaction object run in it.",
              href: `${kysely}/src/kysely.ts#L241-L260`,
            },
            prisma: {
              status: "unsupported",
              note: "Only the queries of the `tx` passed to the callback of `$transaction` run in it.",
              href: `${prisma}/prisma-client/queries/transactions#interactive-transactions`,
            },
            orchid: {
              status: "supported",
              note: "`$transaction` keeps the transaction in `AsyncLocalStorage`.",
              href: `${orchid}/docs/src/guide/transactions.md#transaction`,
            },
          },
        },
        {
          id: "nested-transactions",
          title: "Nested transactions",
          description:
            "Start a transaction in a transaction, as a savepoint that rolls back alone.",
          research: research("testing.md#tests-in-transactions-that-roll-back"),
          cells: {
            kern: { status: "supported", href: "/orm/transactions#nested-transactions" },
            drizzle: {
              status: "supported",
              note: "`transaction` of a `tx` starts a savepoint.",
              href: `${drizzle}/drizzle-orm/src/node-postgres/session.ts#L149-L170`,
            },
            kysely: {
              status: "unsupported",
              note: "`transaction` of a transaction throws.",
              href: `${kysely}/src/kysely.ts#L675-L690`,
            },
            orchid: {
              status: "supported",
              note: "A transaction in a transaction is a savepoint.",
              href: `${orchid}/docs/src/guide/transactions.md#testtransaction`,
            },
          },
        },
        {
          id: "joining-a-transaction",
          title: "Joining the current transaction",
          description:
            "Run a function in the current transaction, or in a transaction of its own when there is none.",
          research: research("transactions.md#joining-a-transaction"),
          cells: {
            kern: {
              status: "supported",
              href: "/orm/transactions#joining-the-current-transaction",
            },
            orchid: {
              status: "supported",
              note: "`$ensureTransaction`.",
              href: `${orchid}/docs/src/guide/transactions.md#ensuretransaction`,
            },
          },
        },
        {
          id: "isolation-levels",
          title: "Isolation levels",
          description: "Run a transaction at the `repeatable read` or `serializable` level.",
          cells: {
            kern: { status: "supported", href: "/orm/transactions#isolation-level" },
          },
        },
        {
          id: "read-only-transactions",
          title: "Read-only transactions",
          description: "Run a transaction in the `READ ONLY` mode, which rejects writes.",
          research: research("transactions.md#read-only-and-deferrable-transactions"),
          cells: {
            kern: { status: "supported", href: "/orm/transactions#read-only-transactions" },
            drizzle: {
              status: "supported",
              note: "`accessMode` of the config of `transaction`.",
              href: `${drizzle}/drizzle-orm/src/pg-core/session.ts#L112-L128`,
            },
            kysely: {
              status: "supported",
              note: "`setAccessMode` of the builder of a transaction.",
              href: `${kysely}/src/kysely.ts#L883`,
            },
            orchid: {
              status: "supported",
              note: "`readOnly` of a transaction that is not nested.",
              href: `${orchid}/docs/src/guide/transactions.md#transaction-options`,
            },
          },
        },
        {
          id: "deferrable-transactions",
          title: "Deferrable transactions",
          description:
            "Run a `SERIALIZABLE READ ONLY` transaction as `DEFERRABLE`, which waits for a snapshot with which it can neither fail with a serialization failure nor cause one.",
          research: research("transactions.md#read-only-and-deferrable-transactions"),
          cells: {
            kern: { status: "supported", href: "/orm/transactions#read-only-transactions" },
            drizzle: {
              status: "supported",
              note: "`deferrable` of the config of `transaction`.",
              href: `${drizzle}/drizzle-orm/src/pg-core/session.ts#L112-L128`,
            },
            kysely: {
              status: "unsupported",
              note: "The builder of a transaction sets only its access mode and isolation level.",
              href: `${kysely}/src/kysely.ts#L883-L897`,
            },
            orchid: {
              status: "supported",
              note: "`deferrable` of a transaction that is not nested.",
              href: `${orchid}/docs/src/guide/transactions.md#transaction-options`,
            },
          },
        },
        {
          id: "transaction-search-path",
          title: "Search path of a transaction",
          description:
            "Resolve the unqualified names of the statements of a transaction in chosen PostgreSQL schemas, such as of a new tenant.",
          research: research("transactions.md#settings-of-a-transaction"),
          cells: {
            kern: { status: "supported", href: "/orm/transactions#search-path" },
          },
        },
        {
          id: "transaction-settings",
          title: "Role and settings of a transaction",
          description:
            "Set the role and the settings of a transaction, such as for the policies of row-level security.",
          cells: {
            kern: {
              status: "unsupported",
              note: "Run `SET LOCAL` or `set_config` with `is_local` in the transaction with `db.$query`.",
              href: "/orm/queries/sql-statements",
              plan: backlog("options-of-transactions.md#role-and-settings"),
            },
          },
        },
        {
          id: "lock-timeout",
          title: "Lock timeout of a transaction",
          description: "Limit how long each statement of a transaction waits for a lock.",
          cells: {
            kern: { status: "supported", href: "/orm/locks#lock-timeout" },
          },
        },
        {
          id: "after-commit-hooks",
          title: "After-commit hooks",
          description:
            "Run a callback after the current transaction commits, such as to send notifications of its changes.",
          research: research("transactions.md#callbacks-after-the-commit"),
          cells: {
            kern: {
              status: "supported",
              note: "`$afterCommit`.",
              href: "/orm/transactions#running-code-after-the-commit",
            },
            orchid: {
              status: "supported",
              version: "1.79.2",
              note: "`$afterCommit`.",
              href: "https://github.com/romeerez/orchid-orm/blob/orchid-orm%401.79.2/docs/src/guide/transactions.md#aftercommit",
            },
          },
        },
        {
          id: "external-transactions",
          title: "Transactions of other libraries",
          description:
            "Run queries in a transaction that another library started, such as while moving an application to this library.",
          cells: {
            kern: { status: "supported", href: "/orm/interop#transactions-of-another-library" },
          },
        },
      ],
    },
    {
      id: "locks",
      title: "Locks and sessions",
      features: [
        {
          id: "row-locks",
          title: "Row locks",
          description:
            "Lock the rows of a query with `FOR UPDATE` or `FOR SHARE`, and skip the locked rows with `SKIP LOCKED`.",
          cells: {
            kern: { status: "supported", href: "/orm/locks#locking-rows" },
          },
        },
        {
          id: "row-locks-with-relations",
          title: "Row locks with related records",
          description:
            "Lock the rows of a query that also selects their related records, and read the related records of the locked rows.",
          research: research("queries.md#row-locks-of-a-query-that-selects-related-records"),
          cells: {
            kern: { status: "supported", href: "/orm/locks#locking-rows" },
            orchid: {
              status: "limited",
              note: "`forUpdate()` of such a query fails unless it names its table, and after waiting for a lock the query returns the related record of the old row.",
              href: "https://github.com/romeerez/orchid-orm/blob/c4d62ea0e82f6d06c3b715fcf790113b2921a7ba/docs/src/guide/transactions.md#forupdate",
              version: "1.78.37",
            },
          },
        },
        {
          id: "row-locks-without-waiting",
          title: "Row locks without waiting",
          description:
            "Fail at once instead of waiting for a row that another transaction locked, with `NOWAIT`.",
          research: research("queries.md#row-locks-without-waiting"),
          cells: {
            kern: { status: "supported", href: "/orm/locks#locking-rows" },
            orchid: {
              status: "unsupported",
              note: "Its `noWait()` compiles to `NO WAIT`, which PostgreSQL 19 rejects as a syntax error.",
              href: `${orchid}/packages/pqb/src/query/basic-features/for/for.ts#L13`,
            },
          },
        },
        {
          id: "advisory-locks",
          title: "Advisory locks",
          description:
            "Take a lock of a key of your choice, waiting for it or skipping the work while another process holds it.",
          cells: {
            kern: { status: "supported", href: "/orm/locks#advisory-locks" },
          },
        },
        {
          id: "sessions",
          title: "Statements on one connection",
          description:
            "Run several statements on one connection outside a transaction, such as to hold a lock of a session while a process works.",
          cells: {
            kern: { status: "supported", href: "/orm/sessions" },
          },
        },
        {
          id: "notifications",
          title: "PostgreSQL notification subscriptions",
          description:
            "Wake code when another connection commits a change, such as a worker that waits for jobs, and listen again after a lost connection.",
          research: research("notifications.md#listening-again-after-a-lost-connection"),
          cells: {
            kern: { status: "supported", href: "/database/drivers#notifications" },
          },
        },
      ],
    },
    {
      id: "errors",
      title: "Errors",
      features: [
        {
          id: "error-conditions",
          title: "PostgreSQL error conditions",
          description:
            "Identify a database error by its PostgreSQL condition name, such as `unique_violation`.",
          research: research("errors.md#telling-a-rejected-statement-by-its-condition"),
          cells: {
            kern: { status: "supported", href: "/orm/errors" },
            orchid: {
              status: "limited",
              note: "`isUnique` of `QueryError` tells a unique violation, and other conditions require comparing `code`.",
              href: `${orchid}/packages/pqb/src/query/errors.ts#L105-L107`,
            },
          },
        },
        {
          id: "recovering-statements",
          title: "Continuing a transaction after a failed statement",
          description:
            "Handle a statement of a transaction that PostgreSQL rejects, such as for a lock that is not available, and continue the transaction.",
          research: research("errors.md#continuing-a-transaction-after-a-rejected-statement"),
          cells: {
            kern: {
              status: "supported",
              href: "/orm/errors#continuing-a-transaction-after-an-error",
            },
          },
        },
        {
          id: "unique-violations-of-a-query",
          title: "Unique violations of a query",
          description:
            "Turn a unique violation of an insert or an update into a result, such as an error of the domain, and continue the transaction.",
          research: research("errors.md#handling-a-unique-violation-of-a-query"),
          cells: {
            kern: { status: "supported", href: "/orm/errors#unique-violations" },
            orchid: {
              status: "supported",
              note: "`catchUniqueError` of a query, which runs it in a savepoint in a transaction.",
              href: `${orchid}/docs/src/guide/error-handling.md#catchuniqueerror`,
            },
          },
        },
        {
          id: "unique-constraint-columns",
          title: "Columns of a violated unique constraint",
          description:
            "Tell which columns a rejected insert or update duplicated, such as to show users which field is taken, without naming the constraint.",
          cells: {
            kern: {
              status: "unsupported",
              plan: backlog("columns-of-a-violated-unique-constraint.md"),
            },
            orchid: {
              status: "supported",
              note: "`columns` of its `QueryError` gives the keys of the columns.",
              href: `${orchid}/docs/src/guide/error-handling.md#database-error`,
            },
          },
        },
        {
          id: "connection-errors",
          title: "Lost connections",
          description:
            "Tell a lost connection from a statement that PostgreSQL rejected, and a statement known not to have been sent, which can run again, from one that may have run.",
          cells: {
            kern: { status: "supported", href: "/orm/errors#lost-connections" },
          },
        },
      ],
    },
    {
      id: "sql",
      title: "SQL statements",
      features: [
        {
          id: "rows-of-sql",
          title: "Decoded rows of SQL statements",
          description:
            "Decode the rows of a SQL statement by declared types, and reject a result without a declared column.",
          research: research("sql-queries.md#rows-of-sql-text"),
          cells: {
            kern: { status: "supported", href: "/orm/queries/sql-statements#rows" },
            drizzle: {
              status: "unsupported",
              note: "`execute` types the rows by a type argument that nothing checks.",
              href: `${drizzle}/drizzle-orm/src/pg-core/async/db.ts#L270-L336`,
            },
            kysely: {
              status: "unsupported",
              note: "`sql` types the rows by a type argument that nothing checks.",
              href: `${kysely}/src/raw-builder/sql.ts#L79`,
            },
            prisma: {
              status: "unknown",
              note: "`$queryRaw` types the rows by a type argument that nothing checks, and the preview feature TypedSQL generates the types of the rows of a SQL file from the database.",
              href: `${prisma}/prisma-client/using-raw-sql/typedsql`,
            },
            orchid: {
              status: "unsupported",
              note: "`$query` types the rows by a type argument that nothing checks.",
              href: `${orchid}/docs/src/guide/orm-methods.md#query`,
            },
          },
        },
        {
          id: "table-records-in-sql",
          title: "Records of tables from SQL statements",
          description:
            "Decode the rows of a table that a SQL statement returns as a query of the table does, without listing its columns.",
          cells: {
            kern: { status: "supported", href: "/orm/queries/sql-tables#rows-of-tables" },
          },
        },
        {
          id: "sql-fragments",
          title: "Typed SQL fragments",
          description:
            "Write a condition or a value as SQL inside a query, typed and decoded by a declared type.",
          research: research("expressions.md#types-of-sql-fragments"),
          cells: {
            kern: { status: "supported", href: "/orm/queries/sql-fragments" },
            drizzle: {
              status: "supported",
              note: "`sql<T>` types the result and `.mapWith()` sets its decoder.",
              href: `${drizzle}/drizzle-orm/src/sql/sql.ts`,
            },
            kysely: {
              status: "limited",
              note: "`sql<T>` types the value returned by the driver. The fragment supplies no decoder.",
              href: `${kysely}/src/raw-builder/sql.ts`,
            },
          },
        },
        {
          id: "queries-in-sql",
          title: "Queries in SQL statements",
          description:
            "Interpolate a query of the builder into a SQL statement as a subquery or as its value.",
          cells: {
            kern: {
              status: "supported",
              href: "/orm/queries/sql-statements#queries-in-statements",
            },
          },
        },
        {
          id: "columns-of-aliases-in-sql",
          title: "Typed columns of aliases in SQL statements",
          description:
            "Write the columns of a table under an alias into a SQL statement by references typed by the table definition, which name the physical columns qualified by the alias.",
          research: research("sql-queries.md#columns-of-an-alias-in-sql-text"),
          cells: {
            kern: {
              status: "supported",
              href: "/orm/queries/sql-tables#columns-of-tables-under-an-alias",
            },
            drizzle: {
              status: "supported",
              note: "`alias`, whose columns `sql` qualifies by the alias; the statement names the table beside the alias.",
              href: `${drizzle}/drizzle-orm/src/sql/sql.ts#L195-L208`,
            },
            kysely: {
              status: "supported",
              note: '`eb.ref` of an expression builder of the sources, such as of `selectFrom("job as r")`.',
              href: `${kysely}/src/expression/expression-builder.ts#L422-L482`,
            },
          },
        },
        {
          id: "columns-of-common-table-expressions-in-sql",
          title: "Typed columns of CTEs in SQL statements",
          description:
            "Write the columns of a common table expression or a derived table of a SQL statement by references typed by a declaration of its rows, which a function can require by type.",
          cells: {
            kern: {
              status: "supported",
              href: "/orm/queries/sql-tables#columns-of-common-table-expressions-and-derived-tables",
            },
          },
        },
        {
          id: "column-names-in-sql",
          title: "Typed column names in SQL statements",
          description:
            "Write the physical name of a column alone into a SQL statement by the key of the column, such as in the column list of an insert or a target of an update.",
          cells: {
            kern: {
              status: "supported",
              href: "/orm/queries/sql-tables#column-names-without-the-alias",
            },
          },
        },
        {
          id: "names-known-at-runtime",
          title: "Names known at runtime",
          description:
            "Write the name of a table or a column that code chooses at runtime into a SQL statement, quoted as an identifier.",
          research: research("expressions.md#identifiers-in-sql-fragments"),
          cells: {
            kern: {
              status: "supported",
              href: "/orm/queries/sql-statements#names-known-at-runtime",
            },
            drizzle: {
              status: "supported",
              note: "`sql.identifier`.",
              href: `${drizzle}/drizzle-orm/src/sql/sql.ts#L872-L886`,
            },
            kysely: {
              status: "supported",
              note: "`sql.id`.",
              href: `${kysely}/src/raw-builder/sql.ts#L271`,
            },
          },
        },
        {
          id: "sql-scripts",
          title: "Scripts of several statements",
          description: "Run several SQL statements at once, such as the SQL of a file.",
          cells: {
            kern: { status: "supported", href: "/orm/queries/sql-statements#scripts" },
          },
        },
      ],
    },
    {
      id: "execution",
      title: "Execution",
      features: [
        {
          id: "sql-of-a-query",
          title: "SQL of a query",
          description: "Get the SQL text and the parameters of a query without running it.",
          cells: {
            kern: { status: "supported", href: "/orm/testing#plans-of-queries" },
          },
        },
        {
          id: "statement-comments",
          title: "SQL statement comments",
          description:
            "Label the statement of a query with a comment, such as to find it in `pg_stat_activity`.",
          research: research("queries.md#comments-of-statements"),
          cells: {
            kern: { status: "supported", href: "/orm/query-comments" },
            drizzle: {
              status: "supported",
              note: "`comment()` adds a comment of tags or text to the query.",
              href: `${drizzle}/drizzle-orm/src/pg-core/query-builders/select.ts#L1089-L1095`,
            },
            kysely: {
              status: "limited",
              note: "Its maintainers declined `comment()` in favor of `modifyFront` and `modifyEnd`, which add raw SQL after `SELECT` or at the end of the statement.",
              href: `${kysely}/src/query-compiler/default-query-compiler.ts#L175-L263`,
            },
            prisma: {
              status: "supported",
              note: "Plugins of `comments` add tags at the end of each statement.",
              href: "https://www.prisma.io/docs/orm/prisma-client/observability-and-logging/sql-comments",
            },
            orchid: {
              status: "unsupported",
              note: "Comments apply to tables and columns of migrations, not to queries.",
              href: "https://github.com/romeerez/orchid-orm/blob/pqb%400.73.36/docs/src/guide/define-tables.md#L22-L23",
            },
          },
        },
        {
          id: "query-logging",
          title: "Query logging",
          description: "Log the statements of queries with their parameters.",
          research: research("queries.md#logging-statements"),
          cells: {
            kern: {
              status: "supported",
              note: "`log: true` writes each statement with its parameters and duration, and the error of a failed one; `onStatement` passes them to a handler.",
              href: "/orm/logging",
            },
            drizzle: {
              status: "supported",
              note: "`logger` receives each query before it runs, without its duration or error.",
              href: `${drizzle}/drizzle-orm/src/logger.ts`,
            },
            kysely: {
              status: "supported",
              note: "`log` receives each query with its duration, and a failed one with its error.",
              href: `${kysely}/src/util/log.ts`,
            },
            prisma: {
              status: "supported",
              note: "The `query` event has the statement, its parameters, and its duration.",
              href: `${prisma}/prisma-client/observability-and-logging/logging`,
            },
            orchid: {
              status: "supported",
              note: "`log` writes each query with its values, duration, and error, or calls functions before and after it.",
              href: `${orchid}/docs/src/guide/orm-setup.md#log`,
            },
          },
        },
        {
          id: "prepared-statements",
          title: "Prepared statements",
          description: "Prepare the statement of a query once and run it with other parameters.",
          cells: {
            kern: {
              status: "unsupported",
              plan: backlog("execution-of-queries.md#prepared-statements"),
            },
          },
        },
        {
          id: "result-streaming",
          title: "Streaming of results",
          description: "Read the rows of a large result as they arrive, such as through a cursor.",
          cells: {
            kern: {
              status: "unsupported",
              plan: backlog("execution-of-queries.md#streaming-of-results"),
            },
          },
        },
        {
          id: "query-cancellation",
          title: "Cancelling queries",
          description: "Cancel a running query by an `AbortSignal`.",
          cells: {
            kern: {
              status: "unsupported",
              plan: backlog("execution-of-queries.md#cancelling-queries"),
            },
          },
        },
        {
          id: "query-cache",
          title: "Cached results",
          description: "Reuse the results of a query from a cache until a mutation of its tables.",
          cells: {
            kern: {
              status: "unsupported",
              plan: backlog("execution-of-queries.md#cached-results"),
            },
          },
        },
      ],
    },
    {
      id: "testing",
      title: "Testing",
      features: [
        {
          id: "test-transactions",
          title: "Tests in transactions that roll back",
          description:
            "Run each test in a transaction that rolls back, while the tested code queries the database of the application and starts transactions of its own.",
          research: research("testing.md#tests-in-transactions-that-roll-back"),
          cells: {
            kern: { status: "supported", href: "/orm/testing" },
            drizzle: {
              status: "unsupported",
              note: "It has no test helper, and the tested code joins the transaction of a test only through a `tx` passed to it.",
              href: `${drizzle}/drizzle-orm/src/node-postgres/session.ts#L149-L170`,
            },
            kysely: {
              status: "unsupported",
              note: "It has no test helper, and tested code that starts a transaction cannot run in the transaction of a test.",
              href: `${kysely}/src/kysely.ts#L675-L690`,
            },
            prisma: {
              status: "external",
              note: "jest-prisma runs each Jest test in a transaction that rolls back.",
              href: "https://github.com/Quramy/jest-prisma/blob/v1.8.2/README.md#transaction-rollback",
            },
            orchid: {
              status: "supported",
              note: "`testTransaction`.",
              href: `${orchid}/docs/src/guide/transactions.md#testtransaction`,
            },
          },
        },
        {
          id: "test-fixtures",
          title: "Nested fixtures",
          description:
            "Prepare the data of several tests once, in a fixture that rolls back after them and nests in other fixtures.",
          cells: {
            kern: { status: "supported", href: "/orm/testing#fixtures" },
          },
        },
        {
          id: "failed-statements-in-tests",
          title: "Failed statements in tests",
          description:
            "Continue a test, and run the next tests, after PostgreSQL rejects a statement of a test.",
          research: research("testing.md#a-failed-statement-of-a-test"),
          cells: {
            kern: { status: "supported", href: "/orm/testing" },
          },
        },
        {
          id: "late-work-of-tests",
          title: "Work that outlives its test",
          description:
            "Reject the queries of a test that timed out, rather than run them in the next test.",
          research: research("testing.md#late-work-of-a-finished-test"),
          cells: {
            kern: { status: "supported", href: "/orm/testing#tests-that-time-out" },
          },
        },
        {
          id: "server-tests",
          title: "Requests to a running server in test transactions",
          description:
            "Run the requests that each test sends to a server in another process, such as those of a browser, in a transaction that rolls back after the test.",
          research: research("testing.md#requests-of-tests-to-a-running-server"),
          cells: {
            kern: {
              status: "supported",
              href: "/orm/testing-http-server#server-in-another-process",
            },
          },
        },
        {
          id: "lock-tests",
          title: "Tests of queries that wait for locks",
          description:
            "Check in a test that a query waits for a lock that another transaction holds.",
          cells: {
            kern: {
              status: "supported",
              href: "/orm/tests-that-commit#queries-that-wait-for-a-lock",
            },
          },
        },
        {
          id: "table-check",
          title: "Checking tables against the database",
          description:
            "Check in a test that the database has the columns, keys, and foreign keys that the table declarations rely on.",
          research: research("schemas.md#checking-tables-against-the-database"),
          cells: {
            kern: { status: "supported", href: "/orm/testing#tables-that-match-the-database" },
            drizzle: {
              status: "limited",
              note: "`drizzle-kit push --explain` prints the SQL that would change the database to the tables, without failing on a difference.",
              href: `${drizzle}/drizzle-kit/src/cli/commands/push-postgres.ts#L146-L168`,
            },
            kysely: {
              status: "external",
              note: "kysely-codegen generates types from the database, and its `--verify` fails when they are out of date.",
              href: "https://github.com/RobinBlomberg/kysely-codegen/blob/0.20.0/README.md",
            },
            prisma: {
              status: "limited",
              note: "`prisma migrate diff --exit-code` fails on any difference from the models in what Prisma ORM supports, also on an extra column.",
              href: "https://www.prisma.io/docs/cli/v7/migrate/diff",
            },
          },
        },
        {
          id: "query-plans",
          title: "Checking the plans of queries",
          description:
            "Check in a test the generic or custom plan of a query, such as whether it scans a table sequentially.",
          cells: {
            kern: { status: "supported", href: "/orm/testing#plans-of-queries" },
          },
        },
        {
          id: "generated-test-data",
          title: "Generated test data",
          description:
            "Generate records with fake values for tests or seeds, filling the columns that a test does not set.",
          cells: {
            kern: { status: "unsupported", plan: backlog("generated-test-data.md") },
          },
        },
      ],
    },
    {
      id: "schema-management",
      title: "Schema management",
      features: [
        {
          id: "types-without-generation",
          title: "Types without code generation",
          description:
            "Infer the types of queries from table declarations in TypeScript, without a step that generates code.",
          cells: {
            kern: { status: "supported", href: "/orm/tables" },
          },
        },
        {
          id: "generated-migrations",
          title: "Migrations generated from tables",
          description: "Generate a migration from the changes of the table definitions.",
          research: research("migrations/scope.md#generating-migrations-and-tables"),
          cells: {
            kern: {
              status: "unsupported",
              note: "Write migrations with schema helpers, SQL, or TypeScript.",
              href: "/migrations/writing",
            },
            drizzle: {
              status: "supported",
              note: "`drizzle-kit generate`.",
              href: `${drizzle}/drizzle-kit/src/cli/commands/generate-postgres.ts#L43-L111`,
            },
            kysely: {
              status: "unsupported",
              note: "Its `Migrator` applies migrations written by hand.",
              href: `${kysely}/site/docs/migrations.mdx`,
            },
            prisma: {
              status: "supported",
              note: "`prisma migrate dev`.",
              href: "https://www.prisma.io/docs/cli/v7/migrate/dev",
            },
            orchid: {
              status: "supported",
              note: "`db g`.",
              href: `${orchid}/docs/src/guide/generate-migrations.md`,
            },
          },
        },
        {
          id: "pulled-tables",
          title: "Definitions generated from the database",
          description: "Generate typed definitions of the tables of an existing database.",
          research: research("migrations/scope.md#generating-migrations-and-tables"),
          cells: {
            kern: {
              status: "unsupported",
              note: "Write the table declarations, and check them against the database in a test.",
              href: "/orm/testing#tables-that-match-the-database",
            },
            drizzle: {
              status: "supported",
              note: "`drizzle-kit pull`.",
              href: `${drizzle}/drizzle-kit/src/cli/commands/pull-postgres.ts`,
            },
            kysely: {
              status: "external",
              note: "kysely-codegen generates the TypeScript types of the database.",
              href: "https://github.com/RobinBlomberg/kysely-codegen/blob/0.20.0/README.md",
            },
            orchid: {
              status: "supported",
              note: "`db pull`.",
              href: `${orchid}/docs/src/guide/migration-commands.md#pull`,
            },
          },
        },
      ],
    },
    {
      id: "runtimes",
      title: "Runtimes",
      features: [
        {
          id: "node",
          title: "Node.js",
          description: "Run on Node.js.",
          cells: {
            kern: { status: "supported", href: "/orm/getting-started#install" },
          },
        },
        {
          id: "bun",
          title: "Bun",
          description: "Run on Bun.",
          cells: {
            kern: { status: "supported", href: "/orm/getting-started#install" },
          },
        },
        {
          id: "deno",
          title: "Deno",
          description: "Run on Deno.",
          cells: {
            kern: { status: "unsupported", plan: backlog("other-runtimes.md") },
          },
        },
        {
          id: "edge-runtimes",
          title: "Edge runtimes",
          description:
            "Run in edge functions, such as of Cloudflare Workers, and query PostgreSQL from there.",
          cells: {
            kern: { status: "unsupported", plan: backlog("other-runtimes.md") },
          },
        },
      ],
    },
    {
      id: "drivers",
      title: "Drivers and connections",
      features: [
        {
          id: "node-postgres",
          title: "node-postgres",
          description: "Run on a client or a pool of node-postgres, `pg`.",
          cells: {
            kern: { status: "supported", href: "/database/drivers#node-postgres" },
          },
        },
        {
          id: "postgres-js",
          title: "postgres.js",
          description: "Run on a client of postgres.js.",
          cells: {
            kern: { status: "supported", href: "/database/drivers#postgres-js" },
          },
        },
        {
          id: "bun-sql",
          title: "Bun SQL",
          description: "Run on the built-in PostgreSQL client of Bun.",
          cells: {
            kern: { status: "supported", href: "/database/drivers#bun-sql" },
          },
        },
        {
          id: "custom-drivers",
          title: "Custom drivers",
          description: "Run on another PostgreSQL client through a driver that you write for it.",
          cells: {
            kern: { status: "supported", href: "/database/custom-drivers" },
          },
        },
        {
          id: "read-replicas",
          title: "Read replicas",
          description: "Send reads to replicas of the database and writes to the primary.",
          cells: {
            kern: {
              status: "unsupported",
              note: "Bind the schema to a second database that connects to a replica, and read through it.",
              href: "/orm/schemas#schemas",
              plan: backlog("read-replicas.md"),
            },
          },
        },
      ],
    },
    {
      id: "databases",
      title: "Other databases",
      features: [
        {
          id: "mysql",
          title: "MySQL",
          description: "Run the same code on MySQL.",
          cells: {
            kern: { status: "unsupported", note: "kern-orm is built for PostgreSQL alone." },
          },
        },
        {
          id: "sqlite",
          title: "SQLite",
          description: "Run the same code on SQLite.",
          cells: {
            kern: { status: "unsupported", note: "kern-orm is built for PostgreSQL alone." },
          },
        },
        {
          id: "mongodb",
          title: "MongoDB",
          description: "Run the same code on MongoDB.",
          cells: {
            kern: { status: "unsupported", note: "kern-orm is built for PostgreSQL alone." },
          },
        },
      ],
    },
  ],
})
