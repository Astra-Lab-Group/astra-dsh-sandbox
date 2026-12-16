export * from './types.js'
export { UnsupportedCapabilityError, assertAgainst, assertSupported } from './capabilities.js'
export {
  parseDelegatedControllers,
  probeDelegatedControllers,
  systemdScopeArgs,
} from './cgroups.js'
export {
  DEFAULT_MASKED_DIRECTORIES,
  LINUX_BACKEND,
  LINUX_CAPABILITIES,
  buildLinuxProfile,
  effectiveLinuxCapabilities,
} from './linux.js'
export { DARWIN_BACKEND, DARWIN_CAPABILITIES, buildDarwinProfile, renderSeatbeltProfile } from './darwin.js'
export { WINDOWS_BACKEND, WINDOWS_CAPABILITIES, WINDOWS_HELPER, buildWindowsProfile } from './windows.js'

import { DARWIN_BACKEND } from './darwin.js'
import { LINUX_BACKEND } from './linux.js'
import { WINDOWS_BACKEND } from './windows.js'
import type { SandboxBackend } from './types.js'

/**
 * The backend for one platform, or undefined where this distribution does not
 * implement one (remote execution stays on the upstream SSH backend).
 */
export function selectBackend(platform: string): SandboxBackend | undefined {
  if (platform === 'linux') return LINUX_BACKEND
  if (platform === 'darwin') return DARWIN_BACKEND
  if (platform === 'win32') return WINDOWS_BACKEND
  return undefined
}
