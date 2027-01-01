// Instantiations that one more table declaration, schema with relations, or the first expression or helper of a table adds to a consumer that already defines one of each kind.
// The count in `.types([...])` is the one that `bun run --cwd benchmarks bench:types -u` wrote; a run prints the change from it.

import { bench } from "@ark/attest"
import {
  declareTable,
  defineExpression,
  defineHelper,
  defineSchema,
  many,
  one,
  sql,
} from "kern-orm"
import * as t from "kern-orm/types"

import { formsSchema } from "./fixture.ts"

const node = declareTable("node", {
  id: t.uuid.primaryKey(),
  parentId: t.uuid,
})
const label = declareTable(
  "label",
  {
    nodeId: t.uuid,
    kind: t.text,
    archivedAt: t.timestamptz.nullable(),
  },
  { unique: [["nodeId", "kind"]] },
)
const edge = declareTable("edge", {
  fromId: t.uuid,
  toId: t.uuid,
})

bench.baseline(() => {
  declareTable("baselineItem", {
    id: t.uuid.primaryKey(),
    code: t.text,
    shelf: t.integer,
    slot: t.integer,
    parentId: t.uuid,
  })
  declareTable(
    "baselineKeyedItem",
    {
      id: t.uuid.primaryKey(),
      code: t.text.unique(),
      shelf: t.integer,
      slot: t.integer,
      parentId: t.uuid,
    },
    { unique: [["shelf", "slot"]] },
  )
  const baselineNode = declareTable("baselineNode", {
    id: t.uuid.primaryKey(),
    parentId: t.uuid,
  })
  defineSchema({ baselineNode }).$relations({
    baselineNode: {
      parent: one(baselineNode, { from: "parentId", to: "id", required: true }),
      children: many(baselineNode, { from: "id", to: "parentId" }),
    },
  })
  defineExpression(formsSchema.field, (field, label: string) => field.label.eq(label))
  defineHelper(formsSchema.field, query => query.where({ label: "baseline" }))
})

bench("table", () => {
  declareTable("item", {
    id: t.uuid.primaryKey(),
    code: t.text,
    shelf: t.integer,
    slot: t.integer,
    parentId: t.uuid,
  })
}).types([247, "instantiations"])

bench("table with keys", () => {
  declareTable(
    "keyedItem",
    {
      id: t.uuid.primaryKey(),
      code: t.text.unique(),
      shelf: t.integer,
      slot: t.integer,
      parentId: t.uuid,
    },
    { unique: [["shelf", "slot"]] },
  )
}).types([342, "instantiations"])

bench("table with a computed column", () => {
  declareTable(
    "computedItem",
    {
      id: t.uuid.primaryKey(),
      code: t.text,
      shelf: t.integer,
      slot: t.integer,
      parentId: t.uuid,
    },
    {
      computed: {
        place: item => sql(t.text)`${item.shelf} || '-' || ${item.slot}`,
      },
    },
  )
}).types([669, "instantiations"])

bench("schema with relations", () => {
  defineSchema({ node }).$relations({
    node: {
      parent: one(node, { from: "parentId", to: "id", required: true }),
      children: many(node, { from: "id", to: "parentId" }),
    },
  })
}).types([1441, "instantiations"])

bench("schema with a relation through a table", () => {
  defineSchema({ node, edge }).$relations({
    node: {
      successors: many(node, {
        from: "id",
        through: { table: edge, from: "fromId", to: "toId" },
        to: "id",
      }),
    },
  })
}).types([1178, "instantiations"])

bench("schema with relations with conditions", () => {
  defineSchema({ node, label }).$relations({
    node: {
      title: one(label, { from: "id", to: "nodeId", where: { kind: "title" } }),
      labels: many(label, { from: "id", to: "nodeId", where: { archivedAt: null } }),
    },
  })
}).types([2372, "instantiations"])

bench("first expression of a table", () => {
  defineExpression(formsSchema.form, (form, name: string) => form.name.eq(name))
}).types([124, "instantiations"])

bench("first helper of a table", () => {
  defineHelper(formsSchema.form, query => query.where({ published: true }))
}).types([524, "instantiations"])
