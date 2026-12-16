# astra-dsh-sandbox

English | [中文](main.zh.md)

Status: implemented (Linux, unit-tested; macOS generator unit-tested, enforcement
unverified)

## Scope

This package builds sandbox profiles. It does not spawn processes and does not own
the seam: `dsh-sandbox` defines the three file-effect modes and the policy shape,
and a composition hands the returned argv to its own spawn path.

The distribution-level rationale and platform matrix live in `astra-harness`
`docs/design/sandbox.md`; this document states the package contract.

## Public surface

```ts
selectBackend(platform: string): SandboxBackend | undefined
buildLinuxProfile(policy: SandboxPolicy, request: SandboxRequest): ProfileSpec
buildDarwinProfile(policy: SandboxPolicy, request: SandboxRequest): ProfileSpec
renderSeatbeltProfile(policy: SandboxPolicy, request: SandboxRequest): string
assertSupported(backend: SandboxBackend, request: SandboxRequest): string[]
UnsupportedCapabilityError
```

`SandboxPolicy` is the structural subset of upstream's policy: `mode`,
`workspaceRoots`, `extraWritableRoots`.

`SandboxRequest` carries the controls the seam does not name:

| field | default | meaning |
|:--|:--|:--|
| `resourceLimits` | absent (off) | `memoryBytes` (+ `memoryScope`), `pids` |
| `network` | `host` | `none`, `host`, or `{ allowlist }` where supported |
| `socketMask` | `true` | overlay the socket directories |
| `maskedDirectories` | backend default | the directories to overlay |

`ProfileSpec` is `{ argv, notes }`: a complete command prefix ending in `--`, and
the caveats a composition should surface at load.

## Linux

`bwrap` with `--ro-bind / /`, `--unshare-pid`, `--proc /proc`,
`--die-with-parent`; `workspace-write` adds `--tmpfs /tmp` and one `--bind` per
writable root; `network: 'none'` adds `--unshare-net`.

Socket masking adds one `--tmpfs` per masked directory that exists on the host. An
absent path is skipped with a note: `--tmpfs` must create its mount point inside
the read-only root, which bwrap refuses, and a path that does not exist cannot
leak a socket — the read-only root stops anyone from creating it either. The user
bus stays reachable but unusable from inside (`systemd-run` fails to connect), so
we do not mask it and legitimate tooling keeps working.

Resource limits are **cgroup properties applied through a transient scope**:
`systemd-run --user --scope --property=TasksMax=…` (and `MemoryMax=…` where
delegated). This is deliberate:

- `prlimit` is not a substitute. `RLIMIT_NPROC` counts every process of the
  **user**, so a low value breaks namespace creation itself (observed: bwrap
  refusing to create its namespace); the address-space limit is per process, so a
  child that forks escapes it.
- A cgroup limit exists only when the parent slice **delegates the controller**.
  On the fleet's hosts the user slice delegates `pids` alone, so `MemoryMax` is
  refused there rather than accepted and ignored.
- A CPU-time budget is a timeout, not a ceiling: it belongs to the caller's timer,
  not to the sandbox, so it is not part of `ResourceLimits`.

A memory ceiling therefore has two tiers. `memoryScope: 'tree'` (the default)
requires the controller and caps the whole tree. `memoryScope: 'process'` uses
`RLIMIT_AS`: it needs no delegation, it is inherited by children, and a
fork-heavy workload can exceed the total — so it is opt-in and the load note says
exactly that. Process count has no such second tier: `RLIMIT_NPROC` is counted
against the underlying user id even inside a user namespace (observed: the first
fork fails), so `pids` is cgroup-only and is refused without delegation.

Capabilities: `fsPolicy`, `memory`/`pids` (narrowed by delegation),
`network: ['none','host']`, `socketMask`. An allowlist is refused: bwrap cannot
filter packets, and a policy that believes it is filtered when it is not is worse
than a refused load.

## macOS (experimental)

`sandbox-exec -p <profile> --`. The SBPL text denies by default, allows
`process-exec*`, `process-fork`, `signal (target self)`, `sysctl-read`,
`mach-lookup` and reads anywhere; `workspace-write` allows writes under the
writable roots and `/tmp`; `network: 'none'` adds `(deny network*)`; masking adds
`(deny file-read* file-write* (subpath …))` per directory.

Capabilities: `fsPolicy`, `network: ['none','host']`, `socketMask`. No resource
limits: macOS ignores `RLIMIT_AS`, and `RLIMIT_NPROC` is per user there too, so a
limit request is refused rather than promised.

The backend is marked `experimental`: the generator is unit-tested, the
enforcement path has not run on macOS hardware, and `assertSupported` says so at
load.

## Windows and remote

No backend. Windows stays on upstream's ACL-token backend; remote execution stays
on `dsh-sandbox-ssh`. A profile that requests a control those backends lack fails
at their own validation.

## Failure semantics

| situation | result |
|:--|:--|
| requested capability absent | `UnsupportedCapabilityError` naming the capability |
| requested limit not delegated by the slice | `UnsupportedCapabilityError` naming the limit |
| socket masking unsupported | note returned, profile still builds |
| mask path absent on the host | skipped, note returned, profile still builds |
| experimental backend selected | note returned at load |
| unknown platform | `selectBackend` returns `undefined` |

## Tests

`pnpm test` runs the unit suite: capability enforcement, argv construction for
both backends, SBPL text (including escaping), and backend selection.
