---
description: "The Astra Harness sandbox backend. It keeps the upstream file-effect seam (`dsh-sandbox`) and adds the controls that seam does not name — resource limits, socket masking and a network policy —..."
kind: "package-reference"
---

# astra-dsh-sandbox

English | [中文](README.zh.md)

## Summary


The Astra Harness sandbox backend. It keeps the upstream file-effect seam (`dsh-sandbox`) and adds the controls that seam does not name — resource limits, socket masking and a network policy — behind a capability matrix that says what each platform can actually enforce.

## Table of Contents

- What it does
- Use
- Contract
- Licence

## What it does

| backend | file policy | resource limits | socket masking | network |
|:--|:--|:--|:--|:--|
| Linux (`bwrap`) | yes | cpu, memory, pids via `prlimit` | yes (empty tmpfs over the socket dirs) | `none` / `host` |
| macOS (`sandbox-exec`) | yes | cpu, pids (no memory: macOS ignores it) | yes (SBPL deny) | `none` / `host` |

Defaults: resource limits **off**, socket masking **on**, network **host**.

macOS is **experimental**: the profile generator is unit-tested, enforcement is not (no macOS hardware in the fleet). Windows and remote execution stay on the upstream backends; this package returns no backend for them.

## Use

```ts
import { selectBackend, buildLinuxProfile } from '@astra-lab-group/astra-dsh-sandbox'

const backend = selectBackend(process.platform)
if (backend === undefined) throw new Error('unsupported platform')
const { argv, notes } = backend.build(
  { mode: 'workspace-write', workspaceRoots: [process.cwd()] },
  { network: 'none', resourceLimits: { memoryBytes: 2_000_000_000, pids: 256 } },
)
// spawn(argv[0], [...argv.slice(1), 'make', 'test'])
```

`notes` carries the caveats a composition should surface at load (a degraded control, an experimental backend). A request the backend cannot enforce throws `UnsupportedCapabilityError` — never a silent no-op.

## Contract

`docs/design/main.md` / `.zh.md` in this repository state the backend-level contract; the distribution-level design lives in `astra-harness` at `docs/design/sandbox.md`.

## Licence

AGPL-3.0-or-later. See `LICENSE` and `NOTICE`.

## Dev Note

Developed in-tree: build and test with the repository's standard workflow (`pnpm run build`, `pnpm run test`); see the root README and AGENTS.md for the loop.

## Model Experience

None, as the backend constrains process execution without entering any model request.

#### KV Cache effect

It changes where a tool runs, not what the model reads; the tool's own output appends unchanged.

## Known Limitations and Deferred Work

- **macOS is experimental** — the profile generator is unit-tested, enforcement is not — the fleet carries no macOS hardware.
- **Windows and remote execution stay upstream** — this package returns no backend for them, so those platforms keep the upstream behaviour.
