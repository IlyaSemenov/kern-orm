# Architecture

- Describe the code as it is, and record each contract in the file of its topic.
- Describe the responsibilities of modules, their boundaries and the directions of their dependencies, execution flows, public surfaces, invariants, and extension points.
- Record the edge cases, typing rules, and invariants that users do not need in order to use the packages, and cover them with tests.
- Briefly explain the non-obvious reasons for the current design, and link a [decision](decisions.md) that weighs its alternatives.
- State what users must do as a requirement of the contract, such as "must be split" or "requires a key", rather than as a description of what users do, such as "users split".
- Keep the description of one mechanism in one topic, even when several modules take part in it.
- Name a file or a directory when its path defines a responsibility, a boundary, or an extension point and helps decide where to make a change.
- List a new topic in the [map](../../architecture.md#map) of the overview.
- Describe a limitation of the current implementation in the topic of the mechanism that has it, and track the question of whether and how to remove it in the [backlog](../../../backlog.md).
