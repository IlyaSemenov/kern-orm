# Comparison with other projects

- Record a scenario in the file of its topic, or of its subtopic for a topic that is a directory, such as `migrations/`, under a heading of the scenario.
- Split a topic whose file grows past about 20 scenarios into a directory of files of its subtopics, and list them under the topic in [Topics](../../comparison.md#topics).
  - Open the scenario with a sentence of what kern-orm does.
  - Give each project an item with its name, a link to its issue, documentation, or source, and a verdict.
  - State what the project does in the scenario, such as the SQL that it builds or the rows that a query returns, rather than a judgment such as a loss of data, or an instruction to users such as "write the reverse in `down` yourself".
  - Cite an issue or a pull request only for behavior of the listed version, such as a missing feature, never for a defect that the listed version fixes.
- Name another project, in contributing/comparison/ and contributing/decisions/, as [Projects](../../comparison.md#projects) lists it, without a link to the project and without a version unless it differs from the listed one; write a record of an issue or a pull request in the past tense.
  List a new project there with its link and the version you checked.
- Do not link contributing/comparison/ back to contributing/architecture/.
- Also record a scenario that another project fails while kern-orm covers it in a comment of the test that checks the scenario, such as `// Orchid ORM let a user OR bypass the relation condition: <issue URL>`.
- Keep a capability that another project has and kern-orm lacks, such as `narrowAllTypes` of Orchid ORM, in the item of [backlog/](../../../backlog.md) that would add it, and move it to contributing/comparison/ when the item is deleted.
- Update the matrices of [docs/orm/comparison.md](../../../docs/orm/comparison.md) and [docs/migrations/comparison.md](../../../docs/migrations/comparison.md), whose rows `docs/.vitepress/comparison/orm.ts` and `docs/.vitepress/comparison/migrations.ts` define, when a record that a row links changes, as the [comparison matrices](user-documentation/comparison-matrices.md) describe.
- Track a scenario worth comparing that the topics do not cover yet in the [backlog](../../../backlog.md).
