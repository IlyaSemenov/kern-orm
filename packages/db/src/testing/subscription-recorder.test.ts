import { describe, expect, it } from "bun:test"

import { getRejection } from "@kern-orm/test-harness/errors"

import { createSubscriptionRecorder } from "./subscription-recorder"

describe("createSubscriptionRecorder", () => {
  it("records the calls of the handlers in order", () => {
    const recorder = createSubscriptionRecorder()
    recorder.handlers.onListening?.()
    recorder.handlers.onNotification("a")
    recorder.handlers.onNotification("")
    const error = new Error("lost")
    recorder.handlers.onError?.(error)

    expect(recorder.listenings).toBe(1)
    expect(recorder.payloads).toEqual(["a", ""])
    expect(recorder.errors).toEqual([error])
  })

  it("resolves until at once when the condition holds", async () => {
    const recorder = createSubscriptionRecorder()
    await recorder.until(recorder => recorder.payloads.length === 0)
  })

  it("resolves until after the call of a handler that makes the condition hold", async () => {
    const recorder = createSubscriptionRecorder()
    let resolved = false
    const waiting = recorder
      .until(recorder => recorder.payloads.length === 2)
      .then(() => {
        resolved = true
      })

    recorder.handlers.onNotification("a")
    await Promise.resolve()
    expect(resolved).toBe(false)
    recorder.handlers.onNotification("b")
    await waiting
    expect(resolved).toBe(true)
  })

  it("rejects only the wait whose condition throws, at once or after a call of a handler", async () => {
    const recorder = createSubscriptionRecorder()
    const parsing = getRejection(
      recorder.until(recorder => recorder.payloads.some(payload => JSON.parse(payload))),
    )
    const counting = recorder.until(recorder => recorder.payloads.length === 1)

    recorder.handlers.onNotification("not JSON")

    expect(await parsing).toBeInstanceOf(SyntaxError)
    await counting
    expect(
      await getRejection(
        recorder.until(() => {
          throw new Error("check")
        }),
      ),
    ).toEqual(new Error("check"))
  })

  it("keeps a wait that a condition starts while the waits are checked", async () => {
    const recorder = createSubscriptionRecorder()
    let next: Promise<void> | undefined
    const listening = recorder.until(recorder => {
      if (recorder.listenings > 0) {
        next ??= recorder.payload("ok", { timeout: 50 })
      }
      return recorder.listenings > 0
    })

    recorder.handlers.onListening?.()
    await listening
    recorder.handlers.onNotification("ok")

    await next
  })

  it("keeps the other waits when a condition calls a handler", async () => {
    const recorder = createSubscriptionRecorder()
    let notified = false
    const listening = recorder.until(recorder => {
      if (recorder.listenings > 0 && !notified) {
        notified = true
        recorder.handlers.onNotification("first")
      }
      return recorder.listenings > 0
    })
    const second = recorder.payload("second", { timeout: 50 })

    recorder.handlers.onListening?.()
    await listening
    recorder.handlers.onNotification("second")

    await second
  })

  it("resolves listening only after onListening and payload only after its payload", async () => {
    const recorder = createSubscriptionRecorder()
    const settled: string[] = []
    const listening = recorder.listening().then(() => settled.push("listening"))
    const payload = recorder.payload("b").then(() => settled.push("payload"))

    await Promise.resolve()
    expect(settled).toEqual([])
    recorder.handlers.onListening?.()
    await listening
    recorder.handlers.onNotification("a")
    await Promise.resolve()
    expect(settled).toEqual(["listening"])
    recorder.handlers.onNotification("b")
    await payload

    expect(settled).toEqual(["listening", "payload"])
  })

  it("rejects until with the recorded calls when the condition does not hold in time", async () => {
    const recorder = createSubscriptionRecorder()
    recorder.handlers.onListening?.()
    recorder.handlers.onNotification("a")
    recorder.handlers.onError?.(Object.create(null))

    const rejection = await getRejection(
      recorder.until(recorder => recorder.payloads.length === 2, { timeout: 10 }),
    )

    expect(rejection).toBeInstanceOf(Error)
    expect((rejection as Error).message).toBe(
      'The subscription did not reach the condition within 10 ms, with 1 calls of onListening, the payloads ["a"], and the errors [[object Object]]',
    )
  })

  it("waits by default for the timeout of the recorder", async () => {
    const recorder = createSubscriptionRecorder({ timeout: 10 })

    const rejection = await getRejection(recorder.until(recorder => recorder.listenings > 0))

    expect((rejection as Error).message).toMatch(
      /^The subscription did not reach the condition within 10 ms,/,
    )
  })
})
