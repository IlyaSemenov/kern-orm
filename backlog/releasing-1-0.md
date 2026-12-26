# Releasing 1.0

## Review of the public contract

Check that the user documentation describes the defaults and how the packages decode the values of PostgreSQL.

## Last version before 1.0

Once all planned breaking changes are in place, run the last 0.x versions in applications that use the packages and in the extension packages, also emitting the declarations of their helpers, and fix what breaks.

## Release

Apply the [compatibility rules of 1.x](compatibility-rules-of-1-0.md) to the documents that they list, and add the changeset of the three packages.
After the release, add the [test of the published `kern-orm` 1.0.0](compatibility-rules-of-1-0.md#test-of-emitted-declarations) with the current `kern-db`.
