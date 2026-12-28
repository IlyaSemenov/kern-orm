# Changesets

This folder is managed by `@changesets/cli` and stores release notes for pending version changes.
See the [Changesets documentation](https://github.com/changesets/changesets) for the workflow and file format.

## Adding a changeset

- Add one `.changeset/*.md` file for each independently releasable user-visible change.
  Cover every package whose users see the change.
  List multiple packages together when the same release note applies to each of them.
  Split the changeset when the note needs to describe separately what changed in each package, and write each note for readers of that package's changelog.
- Do not add changesets for internal refactors, maintenance, tests, or documentation changes that do not require a package release.
- Add the changesets of a change together with it.
- Choose the SemVer bump from the public contract: `patch` for backward-compatible fixes, `minor` for backward-compatible functionality, and `major` for breaking changes.
- For a package before 1.0, such as `@kern-orm/pagination`, use `minor` for breaking changes instead of `major`.
- Create `.changeset/<unique-name>.md` with this format:

  ```markdown
  ---
  "kern-orm": patch
  ---

  Describe the user-visible change.
  ```

- Briefly describe the user-observable change or new capability in the public contract, without implementation details or rationale.
  Prefer a single sentence.
- Name a member of a `Db` or a `Database` as users call it, such as `db.$lock()` and `database.lock()`, rather than as a member of its type.
- For a fix, describe the problem users saw, not how the fix works:
  - Avoid: "Compare cache keys by the normalized path instead of the raw argument."
  - Prefer: "Fix stale results when the same file is passed through different relative paths."
- Do not edit package versions or `CHANGELOG.md` by hand, and do not run `changeset version`, `changeset publish`, or the `release` script; the maintainer releases pending changesets, as [Releasing](#releasing) describes.

## Releasing

Run `bun run release` from the repository root on the base branch configured in `.changeset/config.json`, with committed changes pushed to GitHub.
The command versions pending changesets, asks for confirmation, pushes the release commit, and starts `.github/workflows/publish.yml` after CI passes.
The workflow publishes to npm with provenance, pushes tags, and creates GitHub Releases.
Then `.github/workflows/docs.yml` [publishes the documentation site](../contributing/development/publishing-docs.md).

Before releasing, configure an npm trusted publisher for `.github/workflows/publish.yml` and its `npm` environment for each published package.
