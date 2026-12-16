---
description: "Astra Harness 沙箱后端。它保留上游的文件效果接缝（`dsh-sandbox`），并补上该接缝未命名的控制——资源限制、套接字遮蔽与网络策略——放在一个说明各平台实际能强制执行什么的能力矩阵之后。"
kind: "package-reference"
---

# astra-dsh-sandbox

[English](README.md) | 中文

## 概述

Astra Harness 沙箱后端。它保留上游的文件效果接缝（`dsh-sandbox`），并补上该接缝未命名的控制——资源限制、套接字遮蔽与网络策略——放在一个说明各平台实际能强制执行什么的能力矩阵之后。

## 目录

- 它做什么
- 用法
- 契约
- 许可证

## 它做什么

| 后端 | 文件策略 | 资源限制 | 套接字遮蔽 | 网络 |
|:--|:--|:--|:--|:--|
| Linux (`bwrap`) | 有 | 经 `prlimit` 的 cpu、内存、pids | 有（在套接字目录上盖空 tmpfs） | `none` / `host` |
| macOS (`sandbox-exec`) | 有 | cpu、pids（无内存：macOS 忽略它） | 有（SBPL deny） | `none` / `host` |

默认值：资源限制**关**、套接字遮蔽**开**、网络 **host**。

macOS 是**实验性的**：配置生成器有单元测试，强制执行没有（舰队里没有 macOS 硬件）。Windows 与远程执行仍走上游后端；本包不为它们返回任何后端。

## 用法

```ts
import { selectBackend, buildLinuxProfile } from '@astra-lab-group/astra-dsh-sandbox'

const backend = selectBackend(process.platform)
if (backend === undefined) throw new Error('unsupported platform')
const { argv, notes } = backend.build(
  { mode: 'workspace-write', workspaceRoots: [process.cwd()] },
  { network: 'none', resourceLimits: { memoryBytes: 2_000_000_000, pids: 256 } },
)
// spawn(argv[0], [...argv.slice(1), 'make', 'test'])
```

`notes` 携带组合层在加载时应当展示的注意事项（降级的控制、实验性后端）。后端无法强制执行的请求会抛出 `UnsupportedCapabilityError`——绝不是静默空操作。

## 契约

本仓库的 `docs/design/main.md` / `.zh.md` 说明后端级契约；发行版级设计在 `astra-harness` 的 `docs/design/sandbox.md`。

## 许可证

AGPL-3.0-or-later。见 `LICENSE` 与 `NOTICE`。

## 开发备注

树内开发：用仓库的标准工作流构建与测试（`pnpm run build`、`pnpm run test`）；循环流程见根 README 和 AGENTS.md。

## 模型体验

无，因为后端约束的是进程执行，从不进入任何模型请求。

#### KV Cache 效应

它改变工具运行的位置，而非模型读到的内容；工具自己的输出原样追加。


## 已知限制与延后工作

- **macOS 是实验性的** — 配置生成器有单元测试，强制执行没有——舰队里没有 macOS 硬件。
- **Windows 与远程执行仍走上游** — 本包不为它们返回后端，那些平台保持上游行为。
