import type { SandboxBackend, SandboxCapabilities, SandboxRequest } from './types.js'

/** A profile asked for something the chosen backend cannot enforce. */
export class UnsupportedCapabilityError extends Error {
  constructor(
    readonly capability: string,
    readonly backendId: string,
  ) {
    super(`backend ${backendId} does not support ${capability}`)
    this.name = 'UnsupportedCapabilityError'
  }
}

/**
 * Validate a request against a backend's declared capabilities.
 *
 * Resource limits and network policy fail loudly: a profile that believes it
 * has a ceiling it does not have is worse than a profile that refuses to load.
 * Socket masking only warns, because the honest outcome is "reachable", not
 * "broken".
 *
 * @returns caveats to surface at load
 * @throws UnsupportedCapabilityError when the backend cannot deliver a requested control
 */
export function assertSupported(backend: SandboxBackend, request: SandboxRequest): string[] {
  const notes = assertAgainst(backend.id, backend.capabilities, request)
  if (backend.experimental) {
    notes.push(`${backend.id} is experimental: its profile generator is unit-tested, enforcement is not`)
  }
  return notes
}

/** The same validation against an effective matrix (runtime-probed capability). */
export function assertAgainst(
  backendId: string,
  caps: SandboxCapabilities,
  request: SandboxRequest,
): string[] {
  const notes: string[] = []

  if (request.resourceLimits) {
    if (!caps.resourceLimits) throw new UnsupportedCapabilityError('resource-limits', backendId)
    const key = { memory: 'memoryBytes', pids: 'pids' } as const
    for (const kind of ['memory', 'pids'] as const) {
      const perProcessMemory = kind === 'memory' && request.resourceLimits.memoryScope === 'process'
      if (
        request.resourceLimits[key[kind]] !== undefined &&
        !caps.resourceLimits[kind] &&
        !perProcessMemory
      ) {
        throw new UnsupportedCapabilityError(`resource-limits.${kind}`, backendId)
      }
    }
    if (request.resourceLimits.memoryBytes !== undefined && request.resourceLimits.memoryScope === 'process') {
      notes.push(
        'memory ceiling is per-process (RLIMIT_AS); children inherit it but a fork-heavy workload can exceed the total',
      )
    }
  }

  if (request.network !== undefined) {
    const kind = request.network === 'none' || request.network === 'host' ? request.network : 'allowlist'
    if (!caps.networkPolicy?.includes(kind)) {
      throw new UnsupportedCapabilityError(`network.${kind}`, backendId)
    }
  }

  const wantsMask = request.socketMask !== false
  if (wantsMask && !caps.socketMask) {
    notes.push(`socket masking unsupported by ${backendId}: sockets stay reachable`)
  }

  return notes
}
