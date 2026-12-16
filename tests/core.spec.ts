import { describe, expect, it } from 'vitest'
import {
  DARWIN_BACKEND,
  DEFAULT_MASKED_DIRECTORIES,
  LINUX_BACKEND,
  UnsupportedCapabilityError,
  assertSupported,
  buildDarwinProfile,
  buildLinuxProfile,
  buildWindowsProfile,
  effectiveLinuxCapabilities,
  parseDelegatedControllers,
  renderSeatbeltProfile,
  selectBackend,
  systemdScopeArgs,
  WINDOWS_HELPER,
} from '../src/index.js'
import type { SandboxBackend, SandboxPolicy } from '../src/index.js'

const workspace: SandboxPolicy = {
  mode: 'workspace-write',
  workspaceRoots: ['/work/a'],
  extraWritableRoots: ['/work/a', '/data/shared'],
}

const pidsOnly = ['pids']
const fullDelegation = ['cpu', 'memory', 'pids']

describe('capability enforcement', () => {
  it('refuses a network allowlist on Linux', () => {
    expect(() =>
      buildLinuxProfile(workspace, { network: { allowlist: ['10.0.0.0/8'] }, delegatedControllers: pidsOnly }),
    ).toThrow(UnsupportedCapabilityError)
  })

  it('refuses any resource limit on macOS instead of silently ignoring it', () => {
    expect(() => buildDarwinProfile(workspace, { resourceLimits: { memoryBytes: 1024 } })).toThrow(
      UnsupportedCapabilityError,
    )
    expect(() => buildDarwinProfile(workspace, { resourceLimits: { pids: 64 } })).toThrow(UnsupportedCapabilityError)
  })

  it('refuses a memory ceiling when the slice does not delegate the controller', () => {
    expect(() =>
      buildLinuxProfile(workspace, { resourceLimits: { memoryBytes: 1024 } , delegatedControllers: pidsOnly }),
    ).toThrow(/resource-limits\.memory/)
  })

  it('enforces a per-process memory ceiling without any delegation', () => {
    const { argv, notes } = buildLinuxProfile(workspace, {
      resourceLimits: { memoryBytes: 400_000_000, memoryScope: 'process' },
      delegatedControllers: [],
    })
    expect(argv.slice(0, 3)).toEqual(['prlimit', '--as=400000000', '--'])
    expect(notes.join(' ')).toContain('per-process (RLIMIT_AS)')
  })

  it('prefers the tree ceiling when the controller is delegated', () => {
    const argv = buildLinuxProfile(workspace, {
      resourceLimits: { memoryBytes: 400_000_000 },
      delegatedControllers: fullDelegation,
    }).argv
    expect(argv).toContain('--property=MemoryMax=400000000')
    expect(argv).not.toContain('prlimit')
  })

  it('accepts a memory ceiling when the controller is delegated', () => {
    expect(() =>
      buildLinuxProfile(workspace, { resourceLimits: { memoryBytes: 1024 }, delegatedControllers: fullDelegation }),
    ).not.toThrow()
  })

  it('warns instead of throwing when a backend cannot mask sockets', () => {
    const stub: SandboxBackend = {
      id: 'stub',
      platform: 'win32',
      capabilities: { fsPolicy: true },
      build: () => ({ argv: [], notes: [] }),
    }
    expect(assertSupported(stub, {}).join(' ')).toContain('sockets stay reachable')
  })

  it('surfaces experimental caveats', () => {
    expect(assertSupported(DARWIN_BACKEND, {}).join(' ')).toContain('experimental')
  })
})

describe('cgroup capability resolution', () => {
  it('parses the controller list', () => {
    expect([...parseDelegatedControllers('cpu memory pids\n')]).toEqual(['cpu', 'memory', 'pids'])
    expect(parseDelegatedControllers('').size).toBe(0)
  })

  it('narrows the matrix to the delegated controllers', () => {
    const caps = effectiveLinuxCapabilities(new Set(pidsOnly))
    expect(caps.resourceLimits).toEqual({ memory: false, pids: true })
  })

  it('emits a scope only for delegated limits', () => {
    expect(systemdScopeArgs({ pids: 64 }, new Set(pidsOnly))).toEqual([
      'systemd-run',
      '--user',
      '--scope',
      '--quiet',
      '--property=TasksMax=64',
      '--',
    ])
    expect(systemdScopeArgs({ pids: 64 }, new Set())).toEqual([])
  })
})

describe('the Linux profile', () => {
  it('grants no binds in read-only mode', () => {
    const { argv } = buildLinuxProfile(
      { mode: 'read-only', workspaceRoots: ['/work/a'] },
      { socketMask: false, delegatedControllers: pidsOnly },
    )
    expect(argv).not.toContain('--bind')
    expect(argv).not.toContain('/work/a')
  })

  it('binds each writable root once in workspace-write mode', () => {
    const { argv } = buildLinuxProfile(workspace, { socketMask: false, delegatedControllers: pidsOnly })
    // A grant is "--bind root root": the root appears twice per grant, and the
    // duplicated input must not add a second (overlapping) grant.
    expect(argv.filter(a => a === '/work/a').length).toBe(2)
    expect(argv).toContain('/data/shared')
    expect(argv).toContain('--tmpfs')
  })

  it('drops the network only when asked', () => {
    const on = buildLinuxProfile(workspace, { network: 'none', delegatedControllers: pidsOnly }).argv
    const off = buildLinuxProfile(workspace, { delegatedControllers: pidsOnly }).argv
    expect(on).toContain('--unshare-net')
    expect(off).not.toContain('--unshare-net')
  })

  it('masks socket directories by default', () => {
    const { argv } = buildLinuxProfile(
      workspace,
      { delegatedControllers: pidsOnly },
      { pathExists: () => true },
    )
    for (const dir of DEFAULT_MASKED_DIRECTORIES) expect(argv).toContain(dir)
  })

  it('skips a mask path that is absent instead of breaking the launch', () => {
    const { argv, notes } = buildLinuxProfile(
      workspace,
      { maskedDirectories: ['/run/absent'], delegatedControllers: pidsOnly },
      { pathExists: () => false },
    )
    expect(argv).not.toContain('/run/absent')
    expect(notes.join(' ')).toContain('not masked (absent on this host)')
  })

  it('honours an explicit mask list and the off switch', () => {
    const custom = buildLinuxProfile(
      workspace,
      { maskedDirectories: ['/run/custom'], delegatedControllers: pidsOnly },
      { pathExists: () => true },
    ).argv
    expect(custom).toContain('/run/custom')
    expect(custom).not.toContain(DEFAULT_MASKED_DIRECTORIES[0])
    const off = buildLinuxProfile(workspace, { socketMask: false, delegatedControllers: pidsOnly }).argv
    expect(off).not.toContain(DEFAULT_MASKED_DIRECTORIES[0])
  })

  it('prefixes a systemd scope only when limits are requested', () => {
    expect(buildLinuxProfile(workspace, { delegatedControllers: pidsOnly }).argv[0]).toBe('bwrap')
    const limited = buildLinuxProfile(workspace, {
      resourceLimits: { pids: 256 },
      delegatedControllers: pidsOnly,
    }).argv
    expect(limited.slice(0, 7)).toEqual([
      'systemd-run',
      '--user',
      '--scope',
      '--quiet',
      '--property=TasksMax=256',
      '--',
      'bwrap',
    ])
  })

  it('never uses prlimit as a fallback', () => {
    const argv = buildLinuxProfile(workspace, { resourceLimits: { pids: 8 }, delegatedControllers: pidsOnly }).argv
    expect(argv).not.toContain('prlimit')
  })

  it('ends the prefix with the separator so the command follows', () => {
    const { argv } = buildLinuxProfile(workspace, { socketMask: false, delegatedControllers: pidsOnly })
    expect(argv.at(-1)).toBe('--')
  })
})

describe('the Seatbelt profile', () => {
  it('denies the network when requested', () => {
    expect(renderSeatbeltProfile(workspace, { network: 'none' })).toContain('(deny network*)')
    expect(renderSeatbeltProfile(workspace, {})).not.toContain('(deny network*)')
  })

  it('grants write access only to the workspace roots', () => {
    const text = renderSeatbeltProfile(workspace, {})
    expect(text).toContain('(allow file-write* (subpath "/work/a"))')
    expect(text).toContain('(allow file-write* (subpath "/data/shared"))')
    expect(text).not.toContain('(allow file-write* (subpath "/"))')
  })

  it('denies read and write on masked directories', () => {
    const text = renderSeatbeltProfile(workspace, { maskedDirectories: ['/run/agent'] })
    expect(text).toContain('(deny file-read* file-write* (subpath "/run/agent"))')
  })

  it('escapes quotes and backslashes in paths', () => {
    const text = renderSeatbeltProfile({ mode: 'workspace-write', workspaceRoots: ['/a"b\\c'] }, {})
    expect(text).toContain('"/a\\"b\\\\c"')
  })

  it('wraps the profile in sandbox-exec', () => {
    const { argv } = buildDarwinProfile(workspace, {})
    expect(argv.slice(0, 3)).toEqual(['sandbox-exec', '-p', expect.stringContaining('(version 1)')])
    expect(argv.at(-1)).toBe('--')
  })
})

describe('the Windows profile', () => {
  it('forwards the Job Object ceilings to the helper', () => {
    const { argv } = buildWindowsProfile(workspace, {
      resourceLimits: { memoryBytes: 2_000_000_000, pids: 256 },
    })
    expect(argv).toEqual([
      WINDOWS_HELPER,
      '--job-memory-bytes=2000000000',
      '--active-processes=256',
      '--file-policy=workspace-write',
      '--',
    ])
  })

  it('omits a ceiling that was not requested', () => {
    const { argv } = buildWindowsProfile(workspace, { resourceLimits: { pids: 8 } })
    expect(argv).not.toContain('--job-memory-bytes=undefined')
    expect(argv.filter(a => a.startsWith('--job-memory'))).toHaveLength(0)
  })

  it('refuses a network policy instead of implying one', () => {
    expect(() => buildWindowsProfile(workspace, { network: 'none' })).toThrow(/network\.none/)
  })

  it('warns that socket masking is impossible', () => {
    const notes = buildWindowsProfile(workspace, {}).notes.join(' ')
    expect(notes).toContain('sockets stay reachable')
  })
})

describe('backend selection', () => {
  it('picks the platform backend and leaves the rest to upstream', () => {
    expect(selectBackend('linux')?.id).toBe(LINUX_BACKEND.id)
    expect(selectBackend('darwin')?.id).toBe(DARWIN_BACKEND.id)
    expect(selectBackend('win32')?.id).toBe('astra-dsh-sandbox/win32')
    expect(selectBackend('freebsd')).toBeUndefined()
  })
})
