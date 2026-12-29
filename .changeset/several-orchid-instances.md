---
"@kern-orm/orchid-interop": minor
---

Support several Orchid ORM instances over one pool: `createOrchidInterop()` returns `createOrchid(tables, options)` instead of `orchid` and takes neither the tables nor the `orchid` options.
Close `database` instead of the Orchid instance, whose `$close()` rejects.
