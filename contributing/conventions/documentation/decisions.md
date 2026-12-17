# Decisions

## Placing a decision

- Write each decision in a file of its own under its topic directory, such as `contributing/decisions/nested-rows/`, and list it in that topic's section of the [index of decisions](../../decisions.md); add a topic only when none fits.
- List it with a link that names the choice, followed by the alternatives it weighs when they fit in one sentence.

## Content of a decision

- Describe the task and the project conditions that shaped the choice.
- Write in it the chosen design, the alternatives it weighs, their measured costs, and the other projects that chose an alternative.
- Separate verified facts from assumptions about the consequences of the alternatives.
- Mention another project only when its design is an alternative that the decision weighs, and name it as [contributing/comparison.md](comparison.md) describes.
- Add readable code examples where they make the designs easier to compare, such as the calls that users write or the SQL that the compiler builds.
- Record the ratios and counts that a decision relies on rather than absolute times, measured for a decision made for speed or size by a benchmark that [contributing/development/benchmarks.md](../../development/benchmarks.md) describes.
- State the conditions under which the choice should be revisited, when they are known.

## Maintaining a decision

- Link a decision from the contract of its design in contributing/architecture/, and keep there only that design and a reason of one clause; do not link contributing/decisions/ back to contributing/architecture/.
- In a comment beside the code of a decision, state its reason, with a measurement only when the reason rests on it, such as a cost of an order of magnitude rather than of a few percent.
- Update the decision when the choice or its premises change.
- When the comparison becomes irrelevant, remove the decision and the links to it.
