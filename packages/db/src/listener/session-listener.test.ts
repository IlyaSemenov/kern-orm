import { describe, expect, it } from "bun:test"

import { getThrownError } from "@kern-orm/test-harness/errors"

import { ConnectionError, QueryError } from "../driver-error"

import type { ListenSessionEvents } from "./session-listener"
import { createSessionListener } from "./session-listener"
import { createRecordingHandlers, tick } from "./testing"

/** Statement of a fake session, which the test completes. */
interface FakeStatement {
  readonly text: string
  resolve(): void
  reject(error: unknown): void
}

/** Session whose statements and closing the test controls. */
interface FakeSession {
  readonly events: ListenSessionEvents
  readonly statements: FakeStatement[]
  closed: boolean
  finishClosing(): void
}

/**
 * Creates a listener over fake sessions that retries without a delay.
 *
 * `closeAtOnce: false` leaves each closing pending until `finishClosing`, and each error of `openErrors` fails an attempt to open a session in turn, as a constructor of a client that throws.
 */
function createFakeListener({ closeAtOnce = true, openErrors = [] as unknown[] } = {}) {
  const sessions: FakeSession[] = []
  let opened = 0
  const listener = createSessionListener({
    openSession(events) {
      if (opened < openErrors.length) {
        throw openErrors[opened++]
      }
      const statements: FakeStatement[] = []
      const closing = Promise.withResolvers<void>()
      const session: FakeSession = {
        events,
        statements,
        closed: false,
        finishClosing: () => closing.resolve(),
      }
      sessions.push(session)
      return {
        execute(text) {
          const { promise, resolve, reject } = Promise.withResolvers<void>()
          statements.push({ text, resolve: () => resolve(), reject })
          return promise
        },
        close() {
          session.closed = true
          if (closeAtOnce) {
            closing.resolve()
          }
          return closing.promise
        },
      }
    },
    toError: error => error,
    getRetryDelay: () => 0,
  })
  /** Texts of the statements of each session. */
  const texts = () => sessions.map(session => session.statements.map(statement => statement.text))
  /** The last statement of the last session. */
  const last = () => sessions.at(-1)!.statements.at(-1)!
  return { listener, sessions, texts, last }
}

describe("createSessionListener", () => {
  it("runs onListening after the LISTEN of the channel and delivers its notifications", async () => {
    const { listener, sessions, texts, last } = createFakeListener()
    const { calls, handlers } = createRecordingHandlers()

    listener.listen("jobs", handlers)
    expect(texts()).toEqual([['LISTEN "jobs"']])
    sessions[0]!.events.notification("jobs", "early")
    last().resolve()
    await tick()
    sessions[0]!.events.notification("jobs", "")
    sessions[0]!.events.notification("other", "ignored")

    // PostgreSQL may send a notification before it completes the `LISTEN` in the same read.
    expect(calls).toEqual([["notification", "early"], "listening", ["notification", ""]])
  })

  it("runs onListening of a subscription that joins a listened channel without another LISTEN", async () => {
    const { listener, texts, last } = createFakeListener()
    const first = createRecordingHandlers()
    const joining = createRecordingHandlers()
    listener.listen("jobs", first.handlers)
    last().resolve()
    await tick()

    listener.listen("jobs", joining.handlers)
    expect(joining.calls).toEqual([])
    await tick()

    expect(joining.calls).toEqual(["listening"])
    expect(first.calls).toEqual(["listening"])
    expect(texts()).toEqual([['LISTEN "jobs"']])
  })

  it("runs onListening once for subscriptions that join while the LISTEN runs", async () => {
    const { listener, last } = createFakeListener()
    const first = createRecordingHandlers()
    const joining = createRecordingHandlers()

    listener.listen("jobs", first.handlers)
    listener.listen("jobs", joining.handlers)
    last().resolve()
    await tick()

    expect([first.calls, joining.calls]).toEqual([["listening"], ["listening"]])
  })

  it("listens to channels one statement at a time on one session", async () => {
    const { listener, texts, last } = createFakeListener()

    listener.listen("a", createRecordingHandlers().handlers)
    listener.listen("b", createRecordingHandlers().handlers)
    expect(texts()).toEqual([['LISTEN "a"']])
    last().resolve()
    await tick()

    expect(texts()).toEqual([['LISTEN "a"', 'LISTEN "b"']])
  })

  it("listens again after an UNLISTEN of the channel for a subscription that joined meanwhile, which takes effect only then", async () => {
    const { listener, sessions, texts, last } = createFakeListener()
    // A subscription of another channel keeps the session.
    listener.listen("other", createRecordingHandlers().handlers)
    last().resolve()
    await tick()
    const old = createRecordingHandlers()
    const subscription = listener.listen("jobs", old.handlers)
    last().resolve()
    await tick()

    subscription.close()
    const unlisten = last()
    const joining = createRecordingHandlers()
    listener.listen("jobs", joining.handlers)
    // A notification of the ended registration, which the session still has.
    sessions[0]!.events.notification("jobs", "old")
    await tick()
    expect(joining.calls).toEqual([])
    unlisten.resolve()
    await tick()
    expect(joining.calls).toEqual([])
    last().resolve()
    await tick()
    sessions[0]!.events.notification("jobs", "new")

    expect(texts()).toEqual([
      ['LISTEN "other"', 'LISTEN "jobs"', 'UNLISTEN "jobs"', 'LISTEN "jobs"'],
    ])
    expect(joining.calls).toEqual(["listening", ["notification", "new"]])
    expect(old.calls).toEqual(["listening"])
  })

  it("closes the session after the last subscription, also while its LISTEN runs, without callbacks afterwards", async () => {
    const { listener, sessions, last } = createFakeListener()
    const { calls, handlers } = createRecordingHandlers()
    const subscription = listener.listen("jobs", handlers)
    const statement = last()

    subscription.close()
    subscription.close()
    statement.resolve()
    sessions[0]!.events.notification("jobs", "late")
    await tick()

    expect(sessions[0]!.closed).toBe(true)
    expect(calls).toEqual([])
  })

  it("reconnects once after a lost session and listens to every channel again, ignoring the events of the lost session", async () => {
    const { listener, sessions, texts } = createFakeListener()
    const a = createRecordingHandlers()
    const b = createRecordingHandlers()
    listener.listen("a", a.handlers)
    listener.listen("b", b.handlers)
    sessions[0]!.statements[0]!.resolve()
    await tick()
    const lost = new ConnectionError("lost")

    sessions[0]!.events.lost(lost)
    sessions[0]!.events.lost(lost)
    // The `LISTEN` of `b` was still running on the lost session.
    // postgres.js started an attempt for the loss and another for the rejected `LISTEN`: https://github.com/porsager/postgres/issues/1434
    sessions[0]!.statements[1]!.reject(new ConnectionError("closed"))
    sessions[0]!.events.notification("a", "late")
    await tick()
    sessions[1]!.statements[0]!.resolve()
    await tick()
    sessions[1]!.statements[1]!.resolve()
    await tick()

    expect(sessions.map(session => session.closed)).toEqual([true, false])
    expect(texts()).toEqual([
      ['LISTEN "a"', 'LISTEN "b"'],
      ['LISTEN "a"', 'LISTEN "b"'],
    ])
    expect(a.calls).toEqual(["listening", ["error", lost], "listening"])
    expect(b.calls).toEqual([["error", lost], "listening"])
  })

  it("reports a failed connection to each subscription and retries it", async () => {
    const { listener, sessions } = createFakeListener()
    const { calls, handlers } = createRecordingHandlers()
    listener.listen("jobs", handlers)
    const refused = new ConnectionError("refused", { unsent: true })

    sessions[0]!.statements[0]!.reject(refused)
    await tick()
    sessions[1]!.statements[0]!.reject(refused)
    await tick()
    sessions[2]!.statements[0]!.resolve()
    await tick()

    expect(calls).toEqual([["error", refused], ["error", refused], "listening"])
  })

  it("stops retrying for a subscription that closes in its onError", async () => {
    const { listener, sessions } = createFakeListener()
    let subscription = { close() {} }
    const { calls, handlers } = createRecordingHandlers({
      onError(error) {
        calls.push(["error", error])
        subscription.close()
      },
    })
    subscription = listener.listen("jobs", handlers)

    sessions[0]!.statements[0]!.reject(new ConnectionError("refused"))
    await tick()
    await tick()

    expect(sessions).toHaveLength(1)
    expect(calls).toHaveLength(1)
  })

  it("keeps the other channels of the session when PostgreSQL rejects the LISTEN of one, and retries it", async () => {
    const { listener, sessions, texts } = createFakeListener()
    const rejected = createRecordingHandlers()
    const other = createRecordingHandlers()
    listener.listen("rejected", rejected.handlers)
    listener.listen("other", other.handlers)
    const error = new QueryError("character with byte sequence has no equivalent", {
      code: "22P05",
    })

    sessions[0]!.statements[0]!.reject(error)
    await tick()
    sessions[0]!.statements[1]!.resolve()
    await tick()
    sessions[0]!.statements[2]!.resolve()
    await tick()

    expect(texts()).toEqual([['LISTEN "rejected"', 'LISTEN "other"', 'LISTEN "rejected"']])
    expect(rejected.calls).toEqual([["error", error], "listening"])
    expect(other.calls).toEqual(["listening"])
  })

  it("ends the session after a rejected UNLISTEN and listens only to the wanted channels on a new one", async () => {
    const { listener, sessions, texts } = createFakeListener()
    const closing = listener.listen("closing", createRecordingHandlers().handlers)
    const kept = createRecordingHandlers()
    listener.listen("kept", kept.handlers)
    sessions[0]!.statements[0]!.resolve()
    await tick()
    sessions[0]!.statements[1]!.resolve()
    await tick()
    const error = new QueryError("canceling statement due to user request", { code: "57014" })

    closing.close()
    sessions[0]!.statements[2]!.reject(error)
    await tick()
    sessions[1]!.statements[0]!.resolve()
    await tick()

    expect(texts()).toEqual([
      ['LISTEN "closing"', 'LISTEN "kept"', 'UNLISTEN "closing"'],
      ['LISTEN "kept"'],
    ])
    // The kept subscription lost its session, rather than its `LISTEN` failing.
    expect(kept.calls).toEqual([
      "listening",
      [
        "error",
        new ConnectionError("Could not stop listening to a channel on the listening connection", {
          cause: error,
        }),
      ],
      "listening",
    ])
  })

  it("opens a new session after one fails to open, whatever the error", async () => {
    const failure = new QueryError("invalid value for parameter", { code: "22023" })
    const { listener, sessions } = createFakeListener({ openErrors: [failure] })
    const { calls, handlers } = createRecordingHandlers()

    listener.listen("jobs", handlers)
    await tick()
    await tick()
    sessions[0]!.statements[0]!.resolve()
    await tick()

    expect(calls).toEqual([
      [
        "error",
        new ConnectionError("Could not open the listening connection", {
          cause: failure,
          unsent: true,
        }),
      ],
      "listening",
    ])
  })

  it("reports a session that fails to open after listen returns, and retries it", async () => {
    const failure = new ConnectionError("invalid options", { unsent: true })
    const { listener, sessions } = createFakeListener({ openErrors: [failure, failure] })
    let subscription = { close() {} }
    const closing = createRecordingHandlers({
      onError(error) {
        closing.calls.push(["error", error])
        subscription.close()
      },
    })
    const kept = createRecordingHandlers()

    subscription = listener.listen("closing", closing.handlers)
    listener.listen("kept", kept.handlers)
    expect(closing.calls).toEqual([])
    await tick()
    await tick()
    sessions[0]!.statements[0]!.resolve()
    await tick()

    expect(closing.calls).toEqual([["error", failure]])
    expect(kept.calls).toEqual([["error", failure], ["error", failure], "listening"])
    expect(sessions[0]!.statements.map(statement => statement.text)).toEqual(['LISTEN "kept"'])
  })

  it("does not report a past failure to a subscription created by an error handler", async () => {
    const { listener, sessions, last } = createFakeListener()
    const created = createRecordingHandlers()
    const failing = createRecordingHandlers({
      onError(error) {
        failing.calls.push(["error", error])
        listener.listen("other", created.handlers)
      },
    })
    listener.listen("jobs", failing.handlers)
    listener.listen("other", createRecordingHandlers().handlers)
    last().resolve()
    await tick()
    last().resolve()
    await tick()

    sessions[0]!.events.lost(new ConnectionError("lost"))

    expect(created.calls).toEqual([])
  })

  describe("handlers", () => {
    it("passes an error that a handler throws or rejects with to its onError, and keeps delivering to the others", async () => {
      const { listener, sessions, last } = createFakeListener()
      const thrown = new Error("thrown")
      const rejected = new Error("rejected")
      const failing = createRecordingHandlers({
        onNotification() {
          throw thrown
        },
        onListening: async () => {
          throw rejected
        },
      })
      const other = createRecordingHandlers({
        onError() {
          throw new Error("ignored")
        },
      })
      listener.listen("jobs", failing.handlers)
      listener.listen("jobs", other.handlers)
      last().resolve()
      await tick()

      sessions[0]!.events.notification("jobs", "payload")
      sessions[0]!.events.lost(new ConnectionError("lost"))
      await tick()

      expect(failing.calls).toEqual([
        ["error", rejected],
        ["error", thrown],
        ["error", new ConnectionError("lost")],
      ])
      expect(other.calls).toEqual(["listening", ["notification", "payload"]])
    })

    it("passes an error of reading then of the result of a handler to its onError, ignores an error of reading onError, and keeps delivering to the others", async () => {
      const { listener, sessions, last } = createFakeListener()
      const thrown = new Error("then")
      const failing = createRecordingHandlers({
        // A result whose `then` cannot be read.
        onNotification: () => ({
          // oxlint-disable-next-line unicorn/no-thenable -- the getter is what the test checks
          get then() {
            throw thrown
          },
        }),
      })
      const unreadable = {
        onNotification() {
          throw new Error("handler")
        },
        get onError(): never {
          throw new Error("onError")
        },
      }
      const other = createRecordingHandlers()
      listener.listen("jobs", failing.handlers)
      listener.listen("jobs", unreadable)
      listener.listen("jobs", other.handlers)
      last().resolve()
      await tick()

      sessions[0]!.events.notification("jobs", "payload")
      await tick()

      expect(failing.calls).toEqual(["listening", ["error", thrown]])
      expect(other.calls).toEqual(["listening", ["notification", "payload"]])
    })

    it("treats a thenable of a handler that fulfills as no error", async () => {
      const { listener, last } = createFakeListener()
      const { calls, handlers } = createRecordingHandlers({
        onListening: () => ({
          // oxlint-disable-next-line unicorn/no-thenable -- the thenable is what the test passes
          then(resolve: (value: number) => void) {
            queueMicrotask(() => resolve(42))
          },
        }),
      })
      listener.listen("jobs", handlers)
      last().resolve()
      await tick()

      expect(calls).toEqual([])
    })

    it("runs no handler of a subscription after it closes from inside another handler", async () => {
      const { listener, sessions, last } = createFakeListener()
      let subscription = { close() {} }
      const { calls, handlers } = createRecordingHandlers({
        onNotification(payload) {
          calls.push(["notification", payload])
          subscription.close()
        },
      })
      subscription = listener.listen("jobs", handlers)
      // A second subscription keeps the session.
      listener.listen("jobs", createRecordingHandlers().handlers)
      last().resolve()
      await tick()

      sessions[0]!.events.notification("jobs", "first")
      sessions[0]!.events.notification("jobs", "second")

      expect(calls).toEqual(["listening", ["notification", "first"]])
    })
  })

  describe("close", () => {
    it("waits for a session that the last subscription ended before it", async () => {
      const { listener, sessions, last } = createFakeListener({ closeAtOnce: false })
      const subscription = listener.listen("jobs", createRecordingHandlers().handlers)
      last().resolve()
      await tick()
      subscription.close()
      expect(sessions[0]!.closed).toBe(true)

      let closed = false
      const closing = listener.close().then(() => {
        closed = true
      })
      await tick()
      expect(closed).toBe(false)
      sessions[0]!.finishClosing()
      await closing

      expect(closed).toBe(true)
    })

    it("stops the subscriptions of a closed listener, which rejects new ones", async () => {
      const { listener, sessions, last } = createFakeListener()
      const { calls, handlers } = createRecordingHandlers()
      listener.listen("jobs", handlers)
      last().resolve()
      await tick()

      await listener.close()
      sessions[0]!.events.notification("jobs", "late")

      expect(calls).toEqual(["listening"])
      expect(sessions[0]!.closed).toBe(true)
      expect(getThrownError(() => listener.listen("jobs", handlers))).toEqual(
        new ConnectionError("Cannot listen: the driver is closed", { unsent: true }),
      )
    })
  })
})
