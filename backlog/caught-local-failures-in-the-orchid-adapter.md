# Caught local failures in the Orchid adapter

Decide whether an error of decoding a result in `@kern-orm/orchid-interop` that the application caught should prevent the transaction from committing.
Such an error rolls back the transaction only when it escapes the callback, as an error of a hook does.
With `postgresJsCodecs`, a failure to serialize a value conservatively prevents commit, also in a recoverable query; decide whether its nested transaction could recover from it without weakening that guarantee.
With `nodePostgresCodecs`, such a failure rejects before the statement is sent, and does not prevent commit once caught.
