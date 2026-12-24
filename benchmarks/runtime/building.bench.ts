// Time of building a query, apart from compiling it, which `preparation.bench.ts` measures: of many values, each of which becomes a parameter, an expression, or a query of one value, of a chain of clauses, each of which derives a query, and of a query over the rows of another query.
// Each scenario builds its query on every call from values prepared once: strings, `Date` objects, and records of several types.

import { from } from "kern-orm"

import { createEvent, createFixture, createUuid } from "./fixture.ts"
import type { Topic } from "./scenario.ts"

const { db } = createFixture()

const building: Topic = {
  "1000 chains of 5 clauses": () => {
    const id = createUuid(0)
    return () => {
      let query: unknown
      for (let index = 0; index < 1000; index++) {
        query = db.form.where({ id }).select("id").select("name").orderBy("id").limit(1)
      }
      return query
    }
  },
  "1000 queries over the rows of a query": () => {
    const id = createUuid(0)
    const source = db.form.where({ id }).select("*")
    return () => {
      let query: unknown
      for (let index = 0; index < 1000; index++) {
        query = from(source).where({ id }).select("id")
      }
      return query
    }
  },
  "in of 1000 strings": () => {
    const ids: string[] = []
    for (let index = 0; index < 1000; index++) {
      ids.push(createUuid(index))
    }
    return () => db.form.where(form => form.id.in(ids))
  },
  "in of 1000 dates": () => {
    const dates: Date[] = []
    for (let index = 0; index < 1000; index++) {
      dates.push(new Date(Date.UTC(2026, 0, 1) + index * 1000))
    }
    return () => db.event.where(event => event.createdAt.in(dates))
  },
  "insert of 1000 events": () => {
    const events: ReturnType<typeof createEvent>[] = []
    for (let index = 0; index < 1000; index++) {
      events.push(createEvent(index))
    }
    return () => db.event.insertMany(events)
  },
}

export default building
