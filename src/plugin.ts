/**
 * The cordis entry for this distribution's sandbox backend.
 *
 * Upstream's seam (an unmodified published package) asks one question:
 * "wrap this argv so it runs confined under this policy". Our backend already
 * answers it per platform; this class is the two-way translation between the
 * seam's vocabulary and ours.
 */

import { SandboxProvider } from '@deepseek-ai/dsh-sandbox'
import type { ConfinedArgv, SandboxPolicy as UpstreamPolicy } from '@deepseek-ai/dsh-sandbox'
import z from '@deepseek-ai/schemastery'
import type { Context } from '@deepseek-ai/cordis'
import { selectBackend } from './index.js'
import type { NetworkPolicy, ResourceLimits, SandboxRequest } from './types.js'

export interface AstraSandboxConfig {
  /** Absent means `host`; network isolation is opt-in. */
  network?: NetworkPolicy | 'none' | 'host'
  /** Mask agent and container-runtime socket directories. Defaults to on. */
  socketMask?: boolean
  maskedDirectories?: string[]
  resourceLimits?: ResourceLimits
}

/**
 * Denial dialect of the Linux and macOS profiles this distribution builds.
 * bwrap's read-only binds surface EROFS; Landlock and Seatbelt surface EACCES
 * or EPERM. Kept to the strings the wrapped process actually prints.
 */
const DENIAL_SIGNATURES = ['read-only file system', 'permission denied', 'operation not permitted'] as const

export default class AstraSandboxProvider extends SandboxProvider {
  static Config: z<AstraSandboxConfig> = z.object({
    network: z.any(),
    socketMask: z.boolean(),
    maskedDirectories: z.array(z.string()),
    resourceLimits: z.any(),
  })

  readonly #request: SandboxRequest

  constructor(ctx: Context, config: AstraSandboxConfig = {}) {
    super(ctx)
    this.#request = {
      ...(config.network === undefined ? {} : { network: config.network as NetworkPolicy }),
      ...(config.socketMask === undefined ? {} : { socketMask: config.socketMask }),
      ...(config.maskedDirectories === undefined ? {} : { maskedDirectories: config.maskedDirectories }),
      ...(config.resourceLimits === undefined ? {} : { resourceLimits: config.resourceLimits }),
    }
  }

  override async confine(
    argv: readonly string[],
    policy: UpstreamPolicy,
    signal?: AbortSignal,
  ): Promise<ConfinedArgv> {
    if (signal?.aborted === true) throw new Error('astra sandbox: aborted before confinement')
    const backend = selectBackend(process.platform)
    if (backend === undefined) {
      throw new Error(`astra sandbox: no backend for ${process.platform}`)
    }
    const spec = backend.build(
      {
        mode: policy.mode,
        workspaceRoots: [policy.workspaceRoot],
        ...(policy.additionalWritableRoots === undefined
          ? {}
          : { extraWritableRoots: policy.additionalWritableRoots }),
      },
      this.#request,
    )
    // The prefix ends with its own separator, so the caller's argv follows it
    // unchanged — the seam's contract is exact argv, never a shell string.
    return {
      argv: [...spec.argv, ...argv],
      enforcement: backend.capabilities.fsPolicy ? 'full' : 'partial',
      denialSignatures: [...DENIAL_SIGNATURES],
      runnerFailureRules: [],
    }
  }
}
