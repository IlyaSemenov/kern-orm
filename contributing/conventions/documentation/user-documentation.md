# User documentation

## Site

- Write the user documentation as the VitePress site in `docs/`, which GitHub Pages publishes.
- Keep package READMEs short and link to the site.
- Group the pages of the site by the package they document, ORM, Database, and Migrations, each with a sidebar of its own, and keep the pages of each group in its directory: `docs/orm/`, `docs/database/`, and `docs/migrations/`, each starting with its Getting Started page.
- Add every new page to the sidebar of its package in `docs/.vitepress/config.ts`.
  Choose the section that fits the task and audience of the page, such as Data Model or For Library Authors.
  Within the section, nest a page that specializes another one under it, as Singleton Tables under Tables.
  Do not add a section of leftovers, such as Advanced.
- When a sidebar label is clear only under its section, such as Overview, set `docFooterText` to a name of the page that is clear on its own, for the previous and next links at the bottom of pages.
- Keep the Next steps of each Getting Started page in the order of the sidebar.
- Write the pages of the ORM group for an application of kern-orm, with a `Db` and imports from `kern-orm` and its subpaths, and the pages of the Database group for code without the ORM, with a `database` and imports from `kern-db` and its subpaths.
- Document types, transactions, interop with other libraries, test helpers, and errors, which both packages give, on a page of each group with examples of its own API, and update both pages with a change of what they share; document drivers and custom drivers in the Database group alone.
- Write each page of the Database group for users of kern-db alone, without a box or a note that links its counterpart in the ORM group.
- Give every `info` box a title of its own, since VitePress titles it `INFO` otherwise.
- Keep material for authors of extensions, such as custom types and operators, custom drivers, and custom migration helpers, on pages of their own in the group of their package, separate from the guides for using the API.
- Keep the overview of the Kern libraries, including kern-jobs, which has its own repository, in `docs/ecosystem.md`, outside the groups.
  Link the overview from the Kern menu of the nav.
  When a package joins the family or changes what it is for, update the overview and the Kern libraries section of the root README.
  The Kern libraries sections of the package READMEs link the overview without listing the libraries.
- Keep the matrices of features of `docs/orm/comparison.md` and `docs/migrations/comparison.md` as the [comparison matrices](user-documentation/comparison-matrices.md) describe.

## Content

- Write user documentation as a guide to using the API in plain terms: what to call and what it does, not how it is typed or implemented.
- Start each section from what users want to achieve in their application, such as retrying failed requests, rather than from a description of the package or its concepts.
  Name only a task that users really have; when none fits, state plainly what the API does instead of inventing a task for a "To …" opening.
- Open each section with a short statement of the common case and its example, and put details, alternatives, and edge cases after the example.
- Write a rule that users must follow as an instruction, such as to call `close` before the process exits, rather than as the check or error that enforces it.
- State a limitation, something that users cannot do, as a description, such as "A streamed request cannot be retried", rather than as an instruction to avoid it, unless the description loses clarity.
- Other things being equal, write the happy path as an instruction of what to do, such as "Pass the options to `connect`", rather than as a description of the API, such as "`connect` takes options".
  This is a preference, not a rule: keep a description wherever it reads more clearly.
- Do not restate in prose what users see in their editor's types or learn from a TypeScript or runtime error.
- Do not describe behavior that follows from what the page already says, such as that a transaction shared by two libraries rolls back the changes of both.
- Collapse a detail that users of the common case can skip without misusing the feature in a `::: details` box, whose title names the case.
- Document every guarantee that users' applications rely on, such as the order in which callbacks run or what a failed request leaves unchanged.
  Mention another edge case only when users of the feature need it to use the package, not merely because rare code must change for it; record other edge cases in the [architecture](architecture.md) and cover them with tests.

## Examples

- Use forms, fields and submissions for ORM examples.
- Declare columns without `columnName`, such as `formId: t.uuid`, except where the text explains `columnName` itself.
  Use the same column names in the declarations, SQL, and migrations of a page, unless the example shows how to configure a naming convention.
- Name a query `query` or give it a `Query` suffix, such as `formsQuery` or `pageQuery`.
  Reserve `forms` and `page` for the results.
- Use `prev` and `next` in identifiers for navigation, such as `prevId` and `nextId`.
- Name the `Db` `db`, the schema `schema`, and other such values by their kind, such as `database`, unless the page uses several of one kind; then name each by its role, such as `tenantDb` and `saasDb`.
- Close a database only in an example that creates it, with `await using` where it fits: the options that [let scripts exit](../../../docs/database/drivers.md#let-scripts-exit) belong to the module that creates the client.
