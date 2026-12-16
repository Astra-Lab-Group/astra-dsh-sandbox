import { readFileSync } from 'node:fs'
import type { ResourceLimits } from './types.js'

/**
 * Which resource limits are real on this host.
 *
 * `prlimit` is not a substitute. `RLIMIT_NPROC` counts every process of the
 * user, not the sandbox: a low value breaks namespace creation itself. The
 * address-space limit is per process, so a child that forks escapes it. The
 * only tree-wide mechanism is a cgroup, and a cgroup limit exists only when the
 * parent slice delegates the controller — on this fleet the user slice
 * delegates `pids` alone.
 *
 * A CPU-time budget is a timeout, not a ceiling: it belongs to the caller's
 * timer, not to the sandbox, so it is not expressed here.
 */

/** Parse the space-separated controller list of a cgroup `cgroup.controllers` file. */
export function parseDelegatedControllers(raw: string): Set<string> {
  return new Set(raw.trim().split(/\s+/).filter(Boolean))
}

/** Read the controllers delegated to the user slice; empty when unreadable. */
export function probeDelegatedControllers(): Set<string> {
  try {
    return parseDelegatedControllers(
      readFileSync('/sys/fs/cgroup/user.slice/user-1000.slice/cgroup.controllers', 'utf8'),
    )
  } catch {
    return new Set()
  }
}

/**
 * The scope prefix that applies limits to the whole process tree, or an empty
 * array when no requested limit is enforceable. The caller validates the
 * request against the same controller set first.
 */
export function systemdScopeArgs(limits: ResourceLimits, controllers: Set<string>): string[] {
  const props: string[] = []
  if (limits.pids !== undefined && controllers.has('pids')) props.push(`--property=TasksMax=${limits.pids}`)
  if (limits.memoryBytes !== undefined && controllers.has('memory') && limits.memoryScope !== 'process') {
    props.push(`--property=MemoryMax=${limits.memoryBytes}`)
  }
  if (props.length === 0) return []
  return ['systemd-run', '--user', '--scope', '--quiet', ...props, '--']
}
