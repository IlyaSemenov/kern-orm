# Sessions inside a session

`session` rejects inside another session, so code that starts a session cannot run in another one ([transactions](../contributing/architecture/transactions.md#sessions)).

- Decide whether it joins the enclosing session, with settings of its own that it restores.
