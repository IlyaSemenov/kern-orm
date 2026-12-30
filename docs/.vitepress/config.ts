import { defineConfig } from "vitepress"

const extensions = {
  text: "Extensions",
  items: [
    { text: "Pagination", link: "/orm/extensions/pagination" },
    { text: "Reordering Records", link: "/orm/extensions/reorder" },
  ],
}

export default defineConfig({
  title: "kern-orm",
  description:
    "Fully typed relational query builder for PostgreSQL with ambient transactions and single-query relation loading",
  base: "/kern-orm/",
  cleanUrls: true,
  lastUpdated: true,
  themeConfig: {
    outline: [2, 3],
    nav: [
      { text: "ORM", link: "/orm/getting-started", activeMatch: "^/orm/(?!extensions/)" },
      { text: "Database", link: "/database/getting-started", activeMatch: "^/database/" },
      { text: "Migrations", link: "/migrations/getting-started", activeMatch: "^/migrations/" },
      { ...extensions, activeMatch: "^/orm/extensions/" },
      {
        text: "Kern",
        items: [
          { text: "Kern Libraries", link: "/ecosystem" },
          { text: "Jobs", link: "https://ilyasemenov.github.io/kern-jobs/" },
        ],
      },
    ],
    sidebar: {
      "/orm/": [
        {
          text: "Introduction",
          items: [
            { text: "Getting Started", link: "/orm/getting-started" },
            { text: "Comparison", link: "/orm/comparison" },
          ],
        },
        {
          text: "Data Model",
          items: [
            {
              text: "Tables",
              link: "/orm/tables",
              items: [
                { text: "Singleton Tables", link: "/orm/singleton-tables" },
                { text: "Soft Delete", link: "/orm/soft-delete" },
              ],
            },
            { text: "Views", link: "/orm/views" },
            { text: "Sequences", link: "/orm/sequences" },
            {
              text: "Schemas and Relations",
              link: "/orm/schemas",
              items: [{ text: "Multiple Schemas", link: "/orm/multiple-schemas" }],
            },
            {
              text: "Types",
              link: "/orm/types",
              items: [{ text: "Custom Types", link: "/orm/custom-types" }],
            },
          ],
        },
        {
          text: "Queries",
          items: [
            { text: "Overview", link: "/orm/queries/", docFooterText: "Queries" },
            { text: "Selecting", link: "/orm/queries/selecting" },
            { text: "Filtering", link: "/orm/queries/filtering" },
            { text: "Sorting and Pagination", link: "/orm/queries/sorting" },
            { text: "Related Records", link: "/orm/queries/relations" },
            { text: "Joins", link: "/orm/queries/joins" },
            { text: "Inserting, Updating, and Deleting", link: "/orm/queries/mutations" },
            { text: "Aggregates and Grouping", link: "/orm/queries/aggregates" },
            { text: "Queries as Sources", link: "/orm/queries/queries-as-sources" },
            { text: "Unions of Queries", link: "/orm/queries/unions" },
            { text: "Common Table Expressions", link: "/orm/queries/common-table-expressions" },
            {
              text: "Composing and Reusing Queries",
              link: "/orm/queries/composing",
              items: [{ text: "Helpers", link: "/orm/queries/helpers" }],
            },
          ],
        },
        {
          text: "Expressions and SQL",
          items: [
            { text: "Operators", link: "/orm/queries/operators" },
            { text: "Expressions", link: "/orm/queries/expressions" },
            { text: "SQL Fragments", link: "/orm/queries/sql-fragments" },
            {
              text: "SQL Statements",
              link: "/orm/queries/sql-statements",
              items: [{ text: "Tables in SQL Statements", link: "/orm/queries/sql-tables" }],
            },
          ],
        },
        {
          text: "Execution and Testing",
          items: [
            { text: "Transactions", link: "/orm/transactions" },
            { text: "Locks", link: "/orm/locks" },
            { text: "Sessions", link: "/orm/sessions" },
            { text: "Query Comments", link: "/orm/query-comments" },
            { text: "Logging", link: "/orm/logging" },
            {
              text: "Testing",
              link: "/orm/testing",
              items: [
                { text: "Tests That Commit", link: "/orm/tests-that-commit" },
                { text: "Testing an HTTP Server", link: "/orm/testing-http-server" },
              ],
            },
            { text: "Errors", link: "/orm/errors" },
            { text: "PostgreSQL Versions", link: "/orm/postgresql-versions" },
          ],
        },
        {
          text: "Interop",
          items: [
            {
              text: "Other Libraries",
              link: "/orm/interop",
              docFooterText: "Interop with Other Libraries",
            },
            {
              text: "Knex and Objection.js",
              link: "/orm/knex-interop",
              docFooterText: "Knex and Objection.js Interop",
            },
            {
              text: "Orchid ORM",
              link: "/orm/orchid-interop",
              docFooterText: "Orchid ORM Interop",
            },
          ],
        },
        extensions,
      ],
      "/database/": [
        {
          text: "Introduction",
          items: [
            { text: "Getting Started", link: "/database/getting-started" },
            { text: "Drivers", link: "/database/drivers" },
          ],
        },
        {
          text: "SQL and Types",
          items: [
            { text: "SQL Queries and Scripts", link: "/database/sql" },
            {
              text: "Types",
              link: "/database/types",
              items: [{ text: "Custom Types", link: "/database/custom-types" }],
            },
          ],
        },
        {
          text: "Execution and Testing",
          items: [
            { text: "Transactions", link: "/database/transactions" },
            { text: "Locks", link: "/database/locks" },
            { text: "Sessions", link: "/database/sessions" },
            { text: "Logging", link: "/database/logging" },
            {
              text: "Testing",
              link: "/database/testing",
              items: [
                { text: "Tests That Commit", link: "/database/tests-that-commit" },
                { text: "Testing an HTTP Server", link: "/database/testing-http-server" },
              ],
            },
            { text: "Errors", link: "/database/errors" },
            { text: "Interop with Other Libraries", link: "/database/interop" },
          ],
        },
        {
          text: "For Library Authors",
          items: [
            { text: "Custom Drivers", link: "/database/custom-drivers" },
            { text: "Building Query Builders", link: "/database/query-builders" },
            { text: "Building Packages", link: "/database/packages" },
          ],
        },
      ],
      "/migrations/": [
        {
          text: "Introduction",
          items: [
            { text: "Getting Started", link: "/migrations/getting-started" },
            { text: "Comparison", link: "/migrations/comparison" },
          ],
        },
        {
          text: "Writing",
          items: [
            { text: "Writing Migrations", link: "/migrations/writing" },
            { text: "Migrations Outside a Transaction", link: "/migrations/outside-transaction" },
            { text: "Squashing Migrations", link: "/migrations/squashing" },
            {
              text: "Moving from Another Migrator",
              link: "/migrations/adopting",
              items: [
                {
                  text: "First Migration from a Dump",
                  link: "/migrations/adopting-from-a-dump",
                },
              ],
            },
          ],
        },
        {
          text: "Schema Helpers",
          items: [
            { text: "Overview", link: "/migrations/helpers/", docFooterText: "Schema Helpers" },
            {
              text: "Tables, Columns, and Constraints",
              link: "/migrations/helpers/tables",
              docFooterText: "Table, Column, and Constraint Helpers",
            },
            {
              text: "Indexes",
              link: "/migrations/helpers/indexes",
              docFooterText: "Index Helpers",
            },
            {
              text: "Sequences",
              link: "/migrations/helpers/sequences",
              docFooterText: "Sequence Helpers",
            },
            {
              text: "Enum Types",
              link: "/migrations/helpers/enum-types",
              docFooterText: "Enum Type Helpers",
            },
            { text: "Views", link: "/migrations/helpers/views", docFooterText: "View Helpers" },
            {
              text: "Functions",
              link: "/migrations/helpers/functions",
              docFooterText: "Function Helpers",
            },
            {
              text: "Triggers",
              link: "/migrations/helpers/triggers",
              docFooterText: "Trigger Helpers",
            },
            {
              text: "Extensions",
              link: "/migrations/helpers/extensions",
              docFooterText: "Extension Helpers",
            },
          ],
        },
        {
          text: "Running and Testing",
          items: [
            { text: "Applying Migrations", link: "/migrations/applying" },
            { text: "Command Line", link: "/migrations/cli" },
            { text: "Testing Migrations", link: "/migrations/testing" },
            { text: "Checking the Database Structure", link: "/migrations/structure" },
          ],
        },
        {
          text: "Extending",
          items: [
            { text: "Custom Migration Helpers", link: "/migrations/custom-helpers" },
            { text: "Migrations in a Package", link: "/migrations/package-migrations" },
          ],
        },
      ],
    },
    search: { provider: "local" },
    editLink: {
      pattern: "https://github.com/IlyaSemenov/kern-orm/edit/main/docs/:path",
    },
    socialLinks: [{ icon: "github", link: "https://github.com/IlyaSemenov/kern-orm" }],
  },
})
