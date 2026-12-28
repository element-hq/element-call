# Review instructions

## Angles

### Commits

Only relevant if the code hasn't yet been pushed and reviewed at least
once.

- Is the work split into self-contained commits of reasonable size?
- Are the commits arranged in a sensible order?
- Have refactorings and tangential changes been split out into separate
  commits?
- Is the history free of "wip", checkpoint and fixup-style commits
  which only correct an earlier commit in the same PR?
- Are SDK and Element Call changes split into separate commits?

### Architecture

- Do the changes align with `docs/agents/architecture.md`?
- If the changes touch `sdk/`, do they comply with `sdk/SdkArchitecture.md`?

### Code

- Are the code changes functionally correct?
- Do the changes introduce new security vulnerabilities or metadata
  leaks?
- Is the new code performant enough?

### Style

- Do the changes comply with `docs/agents/code-style.md` and
  `docs/agents/architecture.md`?

## Do not check or report

- Anything that is already validated via CI such as linting, formatting
  or tests passing.
