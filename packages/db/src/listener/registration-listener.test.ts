import { describe, expect, it } from "bun:test"

import { ConnectionError } from "../driver-error"

import type { Registration } from "./registration-listener"
import { createRegistrationListener } from "./registration-listener"
import { createRecordingHandlers, tick } from "./testing"

describe("createRegistrationListener", () => {
  /** Creates a listener over a fake client whose registrations the test settles. */
  function createFakeRegistrations() {
    const registrations: {
      channel: string
      onNotification(payload: string): void
      onListening(): void
      resolve(registration: Registration): void
      reject(error: unknown): void
    }[] = []
    const listener = createRegistrationListener({
      register(channel, onNotification, onListening) {
        const { promise, resolve, reject } = Promise.withResolvers<Registration>()
        registrations.push({ channel, onNotification, onListening, resolve, reject })
        return promise
      },
      toError: error => error,
      getRetryDelay: () => 0,
    })
    return { listener, registrations }
  }

  /** Creates a registration that counts its `unlisten` calls. */
  function createRegistration() {
    const registration = {
      unlistened: 0,
      async unlisten() {
        registration.unlistened++
      },
    }
    return registration
  }

  it("passes the callbacks of the client to the handlers and retries a failed first LISTEN", async () => {
    const { listener, registrations } = createFakeRegistrations()
    const { calls, handlers } = createRecordingHandlers()
    listener.listen("jobs", handlers)
    const refused = new ConnectionError("refused", { unsent: true })

    registrations[0]!.reject(refused)
    await tick()
    registrations[1]!.onListening()
    registrations[1]!.resolve(createRegistration())
    registrations[1]!.onNotification("")

    expect(registrations.map(registration => registration.channel)).toEqual(["jobs", "jobs"])
    expect(calls).toEqual([["error", refused], "listening", ["notification", ""]])
  })

  it("removes a registration that resolves after its subscription closed, without callbacks", async () => {
    const { listener, registrations } = createFakeRegistrations()
    const { calls, handlers } = createRecordingHandlers()
    const subscription = listener.listen("jobs", handlers)
    const registration = createRegistration()

    subscription.close()
    registrations[0]!.onListening()
    registrations[0]!.resolve(registration)
    await tick()
    registrations[0]!.onNotification("late")

    expect(registration.unlistened).toBe(1)
    expect(calls).toEqual([])
  })

  it("stops retrying for a subscription that closes in its onError", async () => {
    const { listener, registrations } = createFakeRegistrations()
    let subscription = { close() {} }
    const errors: unknown[] = []
    subscription = listener.listen("closing", {
      onNotification() {},
      onError(error) {
        errors.push(error)
        subscription.close()
      },
    })

    registrations[0]!.reject(new ConnectionError("refused"))
    await tick()

    expect(errors).toHaveLength(1)
    expect(registrations).toHaveLength(1)
  })

  it("stops a retry that it scheduled before the listener closed", async () => {
    const { listener, registrations } = createFakeRegistrations()
    const errors: unknown[] = []
    // `onError` runs before the listener schedules the retry, whose timer fires only after the test closes the listener.
    const { promise: reported, resolve: onReported } = Promise.withResolvers<void>()
    listener.listen("retrying", {
      onNotification() {},
      onError(error) {
        errors.push(error)
        onReported()
      },
    })

    registrations[0]!.reject(new ConnectionError("refused"))
    await reported
    await listener.close()
    await tick()

    expect(registrations).toHaveLength(1)
  })
})
