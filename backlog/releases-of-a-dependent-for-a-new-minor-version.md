# Releases of a dependent for a new minor version

Changesets releases a dependent whose range the new version leaves with a patch, such as `kern-orm` for a new minor version of `kern-db` ([package compatibility](../contributing/architecture/compatibility.md)).

- Decide whether it is a minor instead, since an application that also imports `kern-db` gets two copies until it updates.
