import { existsSync } from 'node:fs'
import { assertAgainst } from './capabilities.js'
import { probeDelegatedControllers, systemdScopeArgs } from './cgroups.js'
import type { ProfileSpec, SandboxBackend, SandboxCapabilities, SandboxPolicy, SandboxRequest } from './types.js'

/**
 * bwrap expresses the file effects, the network drop and the socket overlays;
 * resource limits are cgroup properties applied by a systemd scope.
 */
export const LINUX_CAPABILITIES: SandboxCapabilities = {
  fsPolicy: true,
  resourceLimits: { memory: true, pids: true },
  // An address allowlist needs a packet filter behind the namespace; leave it
  // to the container backend rather than pretending bwrap can do it.
  networkPolicy: ['none', 'host'],
  socketMask: true,
}

/** Writable roots for one policy, in a stable order, without duplicates. */
function writableRoots(policy: SandboxPolicy): string[] {
  return [...new Set([...(policy.workspaceRoots ?? []), ...(policy.extraWritableRoots ?? [])])]
}

/** The default masked directories; callers override with the fleet's paths. */
export const DEFAULT_MASKED_DIRECTORIES = ['/run/docker', '/run/podman', '/run/user/1000/dsh'] as const

/**
 * The effective matrix: the hardware ceiling narrowed by the controllers the
 * caller's slice actually delegates.
 */
export function effectiveLinuxCapabilities(controllers: Set<string>): SandboxCapabilities {
  return {
    ...LINUX_CAPABILITIES,
    resourceLimits: {
      memory: controllers.has('memory'),
      pids: controllers.has('pids'),
    },
  }
}

export interface LinuxBuildOptions {
  /** Override the existence probe (tests): returns true when the path exists. */
  readonly pathExists?: (path: string) => boolean
}

/**
 * Build the bwrap argv for one policy and request.
 *
 * Only directories that exist are masked: a `--tmpfs` mount point must be
 * created inside the read-only root, which bwrap refuses, and a path that does
 * not exist cannot leak a socket anyway — the read-only root stops anyone from
 * creating it either.
 *
 * Pure when the request supplies `delegatedControllers`; otherwise the host's
 * user slice is probed.
 *
 * @throws UnsupportedCapabilityError when a requested control cannot be enforced
 */
export function buildLinuxProfile(
  policy: SandboxPolicy,
  request: SandboxRequest,
  options: LinuxBuildOptions = {},
): ProfileSpec {
  const controllers =
    request.delegatedControllers !== undefined
      ? new Set(request.delegatedControllers)
      : probeDelegatedControllers()
  const notes = assertAgainst(LINUX_BACKEND.id, effectiveLinuxCapabilities(controllers), request)
  const exists = options.pathExists ?? existsSync

  const bwrap: string[] = [
    '--ro-bind',
    '/',
    '/',
    '--dev',
    '/dev',
    '--unshare-pid',
    '--proc',
    '/proc',
    '--die-with-parent',
  ]

  if (policy.mode === 'workspace-write') {
    bwrap.push('--tmpfs', '/tmp')
    for (const root of writableRoots(policy)) bwrap.push('--bind', root, root)
  }

  if (request.network === 'none') bwrap.push('--unshare-net')

  if (request.socketMask !== false) {
    const requested = [...new Set(request.maskedDirectories ?? DEFAULT_MASKED_DIRECTORIES)]
    const present = requested.filter(dir => exists(dir))
    const absent = requested.filter(dir => !exists(dir))
    for (const dir of present) {
      // An empty tmpfs over the socket directory hides every entry inside it.
      bwrap.push('--tmpfs', dir)
    }
    if (absent.length > 0) {
      notes.push(`not masked (absent on this host): ${absent.join(', ')}`)
    }
  }

  const limits = request.resourceLimits
  const scope = limits ? systemdScopeArgs(limits, controllers) : []
  const argv: string[] = []
  if (limits?.memoryBytes !== undefined && limits.memoryScope === 'process') {
    argv.push('prlimit', `--as=${limits.memoryBytes}`, '--')
  }
  argv.push(...scope, 'bwrap', ...bwrap, '--')

  return { argv, notes }
}

export const LINUX_BACKEND: SandboxBackend = {
  id: 'astra-dsh-sandbox/linux',
  platform: 'linux',
  capabilities: LINUX_CAPABILITIES,
  build: buildLinuxProfile,
}
