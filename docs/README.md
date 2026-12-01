## Element Call Docs

This folder contains documentation for setup, usage, and development of Element Call.

- [Embedded vs standalone mode](./embedded_standalone.md)
- [Element Call as a React component (experimental)](../README.md#element-call-as-a-component-experimental)
  - [Component CSS in a host page](./component_css_host_setup.md)
- [Url format and parameters](./url_params.md)
- [Global JS controls](./controls.md)
- [MatrixRTC modes](./matrix_rtc_modes.md)
- [Self-Hosting](./self_hosting.md)
- [Developing with linked packages](./linking.md)

### Writing code for Element Call (agent-readable conventions)

Entry point: [AGENTS.md](../AGENTS.md).

- [Architecture](./agents/architecture.md)
- [Code style](./agents/code-style.md)
- [Testing](./agents/testing.md)

Opt-in skills in [`.claude/skills/`](../.claude/skills/):

- `/handoff <task>` — get the first implementation back for a direction check
  before lint, the full suite and polish.
