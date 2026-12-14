# @kern-orm/pagination

Read pages of [kern-orm](https://github.com/IlyaSemenov/kern-orm) queries by cursor in either direction or by page number with optional totals.

## Install

```sh
npm install @kern-orm/pagination kern-orm
```

Use the same copy of `kern-orm` in your application and `@kern-orm/pagination`.

## Usage

```ts
import { paginateByCursor, paginateByPage } from "@kern-orm/pagination"

const formsQuery = db.form.orderBy("name", "id").select("id", "name")

const first = await paginateByCursor(formsQuery, { limit: 20 })
const third = await paginateByPage(formsQuery, { limit: 20, total: true }, { page: 3 })
```

Cursors expose the values of the sort columns, including columns omitted from the selection.
See [the documentation](https://ilyasemenov.github.io/kern-orm/orm/extensions/pagination) for links, page sizes, totals and query requirements.
