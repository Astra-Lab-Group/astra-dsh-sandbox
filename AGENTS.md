# AGENTS.md — astra-dsh-sandbox

## Scope

The Astra Harness sandbox backend, published as `@astra-lab-group/astra-dsh-sandbox`.
It keeps the upstream file-effect seam (`dsh-sandbox`) and adds the controls that
seam does not name: resource limits, socket masking, and a network policy, behind
a capability matrix that states what each platform actually enforces.

## Layout

- `src/` — the capability matrix, the Linux (bwrap) and macOS (Seatbelt) profile
  generators, the Windows helper, and the cordis plugin entry.
- `tests/` — unit tests for the generators and the capability checks.
- `docs/design/main.md` — the package contract.

## Commands

```sh
pnpm install
pnpm run build
pnpm run typecheck
pnpm test
```
