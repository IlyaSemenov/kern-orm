# Caught local failures in the Orchid adapter

Decide whether an error of decoding a result in `@kern-orm/orchid-interop` that the application caught should prevent the transaction from committing.
Such an error rolls back the transaction only when it escapes the callback, as an error of a hook does.
Serialization failures conservatively prevent commit, also in a recoverable query; decide whether its nested transaction could recover from them without weakening that guarantee.
