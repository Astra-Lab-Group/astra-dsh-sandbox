/** The three file-effect modes upstream's seam defines. */
export type SandboxMode = 'read-only' | 'workspace-write' | 'danger-full-access'

/**
 * The structural subset of upstream's `SandboxPolicy` this backend consumes.
 * Kept structural so the package does not depend on an unpublished workspace.
 */
export interface SandboxPolicy {
  readonly mode: SandboxMode
  /** Absolute roots the workspace owns; writable under workspace-write. */
  readonly workspaceRoots?: readonly string[]
  /** Explicit extra writable roots granted by configuration. */
  readonly extraWritableRoots?: readonly string[]
}

/**
 * Per-tree ceilings. Both are cgroup properties, so a limit exists only when
 * the parent slice delegates the controller — except a memory ceiling explicitly
 * downgraded to `scope: 'process'`, which `RLIMIT_AS` can enforce without any
 * delegation.
 */
export interface ResourceLimits {
  readonly memoryBytes?: number
  /**
   * `tree` (default) needs the memory controller delegated and caps the whole
   * process tree. `process` caps each process through `RLIMIT_AS`, works
   * everywhere, and is inherited by children — but a fork-heavy workload can
   * exceed the total, so it is opt-in and reported as degraded.
   */
  readonly memoryScope?: 'tree' | 'process'
  readonly pids?: number
}

export type NetworkPolicy = 'none' | 'host' | { readonly allowlist: readonly string[] }

export interface SandboxRequest {
  readonly resourceLimits?: ResourceLimits
  /** Absent means `host` — network isolation is opt-in. */
  readonly network?: NetworkPolicy
  /**
   * Mask the agent and container-runtime socket directories. Defaults to on:
   * a confined process that can reach the agent socket can drive the harness.
   */
  readonly socketMask?: boolean
  /** Directories to overlay when masking. Callers supply the fleet's paths. */
  readonly maskedDirectories?: readonly string[]
  /**
   * cgroup controllers delegated to the caller's slice. Supply it to keep the
   * builder pure; when absent the Linux backend probes the host.
   */
  readonly delegatedControllers?: readonly string[]
}

/** What a backend promises; consumers read this instead of assuming parity. */
export interface SandboxCapabilities {
  readonly fsPolicy: true
  readonly resourceLimits?: {
    readonly memory: boolean
    readonly pids: boolean
  }
  readonly networkPolicy?: readonly ('none' | 'host' | 'allowlist')[]
  readonly socketMask?: boolean
}

export interface ProfileSpec {
  /** Complete argv prefix: the confined command follows it. */
  readonly argv: readonly string[]
  /** Caveats a composition should surface at load. */
  readonly notes: readonly string[]
}

export interface SandboxBackend {
  readonly id: string
  readonly platform: 'linux' | 'darwin' | 'win32'
  readonly capabilities: SandboxCapabilities
  /** True when the enforcement path has not been exercised on real hardware. */
  readonly experimental?: boolean
  build(policy: SandboxPolicy, request: SandboxRequest): ProfileSpec
}
