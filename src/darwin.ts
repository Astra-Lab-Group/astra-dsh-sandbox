import { assertSupported } from './capabilities.js'
import type { ProfileSpec, SandboxBackend, SandboxCapabilities, SandboxPolicy, SandboxRequest } from './types.js'

/**
 * Seatbelt expresses the file effects, the network drop and the socket denies.
 * It has no tree-wide resource limits: macOS ignores `RLIMIT_AS` and
 * `RLIMIT_NPROC` counts the user's processes, not the sandbox's, so neither
 * becomes a ceiling we can honestly promise.
 */
export const DARWIN_CAPABILITIES: SandboxCapabilities = {
  fsPolicy: true,
  networkPolicy: ['none', 'host'],
  socketMask: true,
}

/** Quote one path as an SBPL string literal. */
function sbpl(path: string): string {
  return `"${path.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`
}

function writableRoots(policy: SandboxPolicy): string[] {
  return [...new Set([...(policy.workspaceRoots ?? []), ...(policy.extraWritableRoots ?? [])])]
}

/**
 * Render the SBPL profile text. Pure: the same policy and request always yield
 * the same text, which is what the unit tests assert.
 */
export function renderSeatbeltProfile(policy: SandboxPolicy, request: SandboxRequest): string {
  const lines: string[] = [
    '(version 1)',
    '(deny default)',
    '(allow process-exec*)',
    '(allow process-fork)',
    '(allow signal (target self))',
    '(allow sysctl-read)',
    '(allow mach-lookup)',
    '(allow file-read* (subpath "/"))',
  ]

  if (policy.mode === 'workspace-write') {
    for (const root of writableRoots(policy)) {
      lines.push(`(allow file-write* (subpath ${sbpl(root)}))`)
    }
    lines.push('(allow file-write* (subpath "/tmp"))')
  } else if (policy.mode === 'danger-full-access') {
    lines.push('(allow file-write* (subpath "/"))')
  }

  if (request.network === 'none') lines.push('(deny network*)')

  if (request.socketMask !== false) {
    for (const dir of request.maskedDirectories ?? []) {
      lines.push(`(deny file-read* file-write* (subpath ${sbpl(dir)}))`)
    }
  }

  return lines.join('\n')
}

/**
 * Build the sandbox-exec argv for one policy and request.
 *
 * @throws UnsupportedCapabilityError when a requested control cannot be enforced
 */
export function buildDarwinProfile(policy: SandboxPolicy, request: SandboxRequest): ProfileSpec {
  const notes = assertSupported(DARWIN_BACKEND, request)
  return {
    argv: ['sandbox-exec', '-p', renderSeatbeltProfile(policy, request), '--'],
    notes,
  }
}

export const DARWIN_BACKEND: SandboxBackend = {
  id: 'astra-dsh-sandbox/darwin',
  platform: 'darwin',
  capabilities: DARWIN_CAPABILITIES,
  experimental: true,
  build: buildDarwinProfile,
}
