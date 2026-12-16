# astra-dsh-sandbox

[English](main.md) | 中文

状态：已实现（Linux 已施加并在硬件上验证；macOS 生成器已单测，施加路径未验证）

## 范围

本包构造沙箱 profile。它不启动进程，也不拥有缝：`dsh-sandbox` 定义三种文件效果模式与策略形状，组合方把返回的 argv 交给自己的启动路径。

发行版层面的理由与平台矩阵在 `astra-harness` 的 `docs/design/sandbox.md`；本文档陈述包契约。

## 公开接口

```ts
selectBackend(platform: string): SandboxBackend | undefined
buildLinuxProfile(policy: SandboxPolicy, request: SandboxRequest): ProfileSpec
buildDarwinProfile(policy: SandboxPolicy, request: SandboxRequest): ProfileSpec
renderSeatbeltProfile(policy: SandboxPolicy, request: SandboxRequest): string
assertSupported(backend: SandboxBackend, request: SandboxRequest): string[]
effectiveLinuxCapabilities(controllers: Set<string>): SandboxCapabilities
probeDelegatedControllers(): Set<string>
UnsupportedCapabilityError
```

`SandboxPolicy` 是上游策略的结构子集：`mode`、`workspaceRoots`、`extraWritableRoots`。

`SandboxRequest` 承载缝未命名的控制：

| 字段 | 默认 | 含义 |
|:--|:--|:--|
| `resourceLimits` | 缺省（关闭） | `memoryBytes`（含 `memoryScope`）、`pids` |
| `network` | `host` | `none`、`host`，或在支持处 `{ allowlist }` |
| `socketMask` | `true` | 覆盖套接字目录 |
| `maskedDirectories` | 后端默认 | 要覆盖的目录 |
| `delegatedControllers` | 从宿主探测 | 调用方 slice 委派的 cgroup 控制器 |

`ProfileSpec` 是 `{ argv, notes }`：以 `--` 结尾的完整命令前缀，以及组合方应在加载期呈现的注意事项。

## Linux

`bwrap` 加 `--ro-bind / /`、`--unshare-pid`、`--proc /proc`、`--die-with-parent`；`workspace-write` 追加 `--tmpfs /tmp` 与每个可写根的 `--bind`；`network: 'none'` 追加 `--unshare-net`。

套接字掩蔽为每个**存在于宿主**的目录追加 `--tmpfs`。不存在的路径会被跳过并记一条注意事项：`--tmpfs` 需要在只读根内创建挂载点，bwrap 会拒绝，而不存在的路径也泄露不了套接字——只读根同样阻止任何人创建它。用户总线在沙箱内可达但不可用（`systemd-run` 连不上），因此不掩蔽它，正当工具的可用性得以保留。

资源限制是**通过瞬时 scope 施加的 cgroup 属性**：
`systemd-run --user --scope --property=TasksMax=… --property=MemoryMax=… --`。这是刻意的：

- `prlimit` 不是替代品。`RLIMIT_NPROC` 统计的是**用户**的全部进程，设低后连命名空间都建不出来（实测：bwrap 拒绝创建命名空间）；地址空间限制是每进程的，子进程 fork 后即逃逸。
- cgroup 限制只在父 slice **委派了该控制器**时存在。舰队主机的用户 slice 只委派 `pids`，因此那里的 `MemoryMax` 会被拒绝，而不是接受后忽略。
- CPU 时间预算不是上限而是超时：它属于调用方的定时器，不属于沙箱，因此不在 `ResourceLimits` 里。

内存上限因此有两档。`memoryScope: 'tree'`（默认）需要控制器委派，覆盖整棵树。`memoryScope: 'process'` 使用 `RLIMIT_AS`：不需要任何委派，被子进程继承，但 fork 型负载可能超出总量——所以它是显式选择，加载注意事项会写明这一点。进程数没有第二档：`RLIMIT_NPROC` 即使在用户命名空间里也按底层用户 ID 计数（实测：第一次 fork 即失败），因此 `pids` 只有 cgroup 一条路，未委派时拒绝。

能力：`fsPolicy`、`memory`/`pids`（按委派收窄）、`network: ['none','host']`、`socketMask`。白名单被拒绝：bwrap 无法过滤数据包，以为自己被过滤而实际没有，比拒绝加载更糟。

`buildLinuxProfile` 在提供 `delegatedControllers` 时是纯函数；否则探测宿主的用户 slice。

## macOS（实验性）

`sandbox-exec -p <profile> --`。SBPL 文本默认拒绝，允许 `process-exec*`、`process-fork`、`signal (target self)`、`sysctl-read`、`mach-lookup` 与任意读取；`workspace-write` 允许在可写根与 `/tmp` 下写入；`network: 'none'` 追加 `(deny network*)`；掩蔽为每个目录追加 `(deny file-read* file-write* (subpath …))`。

能力：`fsPolicy`、`network: ['none','host']`、`socketMask`。**没有资源限制**：macOS 忽略 `RLIMIT_AS`，其 `RLIMIT_NPROC` 同样按用户统计，因此资源限制请求被拒绝，而不是被承诺。

该后端标记为 `experimental`：生成器已单测，施加路径未在 macOS 硬件上运行，`assertSupported` 会在加载期说明这一点。

## Windows 与远程

无后端。Windows 沿用上游的 ACL 令牌后端；远程执行沿用 `dsh-sandbox-ssh`。请求它们不具备的控制会由各自的校验失败。

## 失败语义

| 情形 | 结果 |
|:--|:--|
| 请求的能力不存在 | 抛出 `UnsupportedCapabilityError` 并指名该能力 |
| slice 未委派所请求的限制 | 抛出 `UnsupportedCapabilityError` 并指名该限制 |
| 不支持套接字掩蔽 | 返回注意事项，profile 仍然构造 |
| 选中实验性后端 | 加载期返回注意事项 |
| 未知平台 | `selectBackend` 返回 `undefined` |

## 测试

`pnpm test` 运行单测套件：能力施加、cgroup 解析、两个后端的 argv 构造、SBPL 文本（含转义）与后端选择。`live-test.mjs` 在真实主机上行使 Linux 施加路径（只读拒写、工作区授权、拒绝 `/etc`、断网、套接字掩蔽、scope cgroup 中的 `TasksMax`）。
