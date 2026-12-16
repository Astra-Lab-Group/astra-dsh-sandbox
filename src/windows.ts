import { assertSupported } from './capabilities.js'
import type { ProfileSpec, SandboxBackend, SandboxCapabilities, SandboxPolicy, SandboxRequest } from './types.js'

/**
 * Windows keeps upstream's ACL-token backend for file effects. This backend
 * adds the ceilings that backend does not express, through a Job Object:
 * `JOB_OBJECT_LIMIT_JOB_MEMORY` and `JOB_OBJECT_LIMIT_ACTIVE_PROCESS` bound the
 * whole process tree, which is exactly the per-tree guarantee `RLIMIT_*` cannot
 * give.
 *
 * Network isolation belongs to Win32 app isolation (AppContainer), which is not
 * wired yet; socket masking is impossible because named pipes are not
 * path-addressable. Both are declared absent rather than approximated.
 */
export const WINDOWS_CAPABILITIES: SandboxCapabilities = {
  fsPolicy: true,
  resourceLimits: { memory: true, pids: true },
  networkPolicy: [],
  socketMask: false,
}

/** The native helper that owns the Job Object (Rust, `astra-sandbox-run.exe`). */
export const WINDOWS_HELPER = 'astra-sandbox-run.exe'

/**
 * Build the helper argv for one policy and request.
 *
 * The helper creates a Job Object, sets the requested limits, starts the child,
 * assigns it to the job and waits — so the ceilings cover every descendant and
 * close the tree when the job closes.
 *
 * @throws UnsupportedCapabilityError when a requested control cannot be enforced
 */
export function buildWindowsProfile(policy: SandboxPolicy, request: SandboxRequest): ProfileSpec {
  const notes = assertSupported(WINDOWS_BACKEND, request)

  const args: string[] = []
  if (request.resourceLimits?.memoryBytes !== undefined) {
    args.push(`--job-memory-bytes=${request.resourceLimits.memoryBytes}`)
  }
  if (request.resourceLimits?.pids !== undefined) {
    args.push(`--active-processes=${request.resourceLimits.pids}`)
  }
  if (policy.mode === 'read-only' || policy.mode === 'workspace-write') {
    // The file policy stays upstream's: the composition nests the ACL-token
    // backend around this helper. The mode is forwarded so the helper never
    // widens anything by accident.
    args.push(`--file-policy=${policy.mode}`)
  }

  return { argv: [WINDOWS_HELPER, ...args, '--'], notes }
}

export const WINDOWS_BACKEND: SandboxBackend = {
  id: 'astra-dsh-sandbox/win32',
  platform: 'win32',
  capabilities: WINDOWS_CAPABILITIES,
  build: buildWindowsProfile,
}
