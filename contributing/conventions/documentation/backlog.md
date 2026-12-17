# Backlog

## Listing items

- Give each item a file of its own with its preliminary decisions and open questions, and list it in the [backlog](../../../backlog.md) under the bucket of its importance with a short summary.
- In Next and Later, add a new item where its importance roughly fits, without reordering other items to place it exactly.
  In Without a use case, add it at the end.
- Group the items of one piece of work that build on each other in a subsection of the bucket of its first item, in the order of the work.
- When the backlog has no items, write "The backlog is empty." in it.

## Content of an item

- Describe the task or the question, and record what is needed to continue the work: an example of use may suffice for an idea, and a hypothesis with the results of the first checks for research.
- When an item tracks a workaround for a defect in a dependency, name the dependency, where the workaround is in the code, and what to change after an update.

## Plans

- Keep work that can be postponed or dropped independently in separate items.
- When one result needs several stages, describe them in one item in the order of their dependencies, under headings without numbers.
- Make each stage produce a result that can be checked on its own, and leave the repository working after it.
- For a temporary mechanism, state its purpose and the earliest stage that can remove it.

## Finishing an item

- As stages are completed, remove them, and move the rules and the descriptions of mechanisms that remain valid to their [owning documents](../documentation.md#choosing-a-document).
- Move the lasting contracts of a done item to the [architecture](../../architecture.md).
- Record the alternatives that the item compared, including the reasons to drop it, as a [decision](decisions.md) if they meet [its threshold](../documentation.md#decisions).
- Move the capabilities of other projects that the item keeps to [contributing/comparison/](../../comparison.md), as the [comparison conventions](comparison.md) describe.
- Update every row of the comparison matrices, [of the ORM](../../../docs/.vitepress/comparison/orm.ts) and [of migrations](../../../docs/.vitepress/comparison/migrations.ts), whose cell of the Kern library links the item.
- Then delete the file of the item and its line in the backlog.
