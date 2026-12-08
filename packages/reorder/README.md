# @kern-orm/reorder

Move a record of [kern-orm](https://github.com/IlyaSemenov/kern-orm) to a position in an ordered list, such as after a drag and drop, by its ID and its new index or the ID of a neighboring record.

## Install

```sh
npm install @kern-orm/reorder kern-orm
```

## Usage

```ts
import { reorder } from "@kern-orm/reorder"

await reorder(db.field.where({ formId }), { id: fieldId, column: "position", index: 3 })

const fields = await db.field.where({ formId }).orderBy("position", "id").select("id", "label")
```

See [the documentation](https://ilyasemenov.github.io/kern-orm/orm/extensions/reorder) for the sort column, transactions, and concurrent moves.
