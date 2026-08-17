# Host Tunnel（cloudflared 远程访问插件）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 实现 `@deepseek-ai/dsh-host-tunnel` 插件：编排一条 cloudflared 快速隧道子进程，把每次启动随机的公共域名在组合期接入 `/api` 信任栅栏，打印 `dsh tunnel: <url>` 行——`dsh --profile web --patch` 一层叠加即可从其他网络使用完整 Web UI。

**Architecture:** host 组单包、函数插件（`name`/`inject`/`Config`/`apply`），注入 `webServer` 取本地目标；`apply` 为 async——spawn 子进程、三路竞速（解析出域名 / 子进程早退 / 超时），成功后 `ctx.provide('tunnel', facts)` 并按 web-app 的 settle 纪律打印 URL 行，失败抛错使 fiber fail-loud。消费端是 `examples/web-tunnel/cordis.yml` 叠加层：connection 行 inject `tunnel` 并把 `ctx.tunnel.host` 拼进 `trustedHosts`（惰性配置表达式解析，动态域名时序由此解决）。纯函数 `src/parse.ts` 负责 cloudflared 输出→公共域名。

**Tech Stack:** TypeScript strict ESM、vendored Cordis（`ctx.provide`/`ctx.effect`/`ctx.get('loader')?.await()`）、schemastery Config、`node:child_process`、`node:crypto` 不需要、vitest、`boot()` from `@deepseek-ai/dsh-app-boot`（组合测试）。

**规格**：`.agents/specs/2026-08-15-host-tunnel-design.md`（分支 `feat/host-tunnel`，commit `adcdb6e5ea`）。实现中与规格冲突时以规格为准并回报。

## Global Constraints

- 分支：`feat/host-tunnel`（已建）。不碰工作区里用户未提交的 `packages/client/connection/src/index.ts` 本地修改与 `.agents/plans/` 旧草稿；每次 commit 只 `git add` 本任务列出的路径。
- 包：`@deepseek-ai/dsh-host-tunnel`，version `0.1.0-rc.5`（对齐根 package.json），`private: true`，`"type": "module"`，`main: "lib/index.js"`，`types: "lib/types/index.d.ts"`，exports 面 `.`/`./invariant`/`./src/*`/`./package.json`，`files` 恰为 `["lib/index.js", "lib/invariant.js", "lib/types/**/*.d.ts"]`；`@deepseek-ai/cordis` 同范围出现在 peerDependencies 与 devDependencies；`@deepseek-ai/schemastery` 在 dependencies。无 `ws` 依赖（本插件不碰 WebSocket）。
- 函数插件导出形状（packages/AGENTS：混用默认导出会使 Loader 丢弃命名空间）：`export const name = 'host-tunnel'`、`export const inject = ['webServer']`、`export interface TunnelConfig`、`export const Config`、`export async function apply(ctx, config?)`——无默认导出。
- 源内相对导入带 `.ts` 后缀；跨包用包名。`strict: true` + `exactOptionalPropertyTypes` + `noUncheckedIndexedAccess` 必须过。
- 打印纪律照抄 `packages/bundle/web-app/src/index.ts:159-184`：URL 行是就绪信号，Loader 树结算后才打印（`ctx.get('loader')?.await()`），无 Loader 的手挂树立即打印。
- 生命周期/teardown 遵循 `docs/defensive-patterns.md`（先读「Dispose must reach quiescence, not just request it」「Contain callback exceptions in the dispatcher」「Async state is not synchronous state」三节再写 Task 2）。
- 测试在包级 `tests/`，命名 `*.spec.ts`；覆盖率门禁 per-file 100%（`pnpm run test:coverage`）。
- 命令一律从仓库根执行；任务内用 `pnpm vitest run <path>` 聚焦运行，不跑全量套件。
- Commit 格式 `feat:`/`test:`/`docs:`，无署名尾注。文件恰好一个结尾换行（pre-commit 的 whitespace 钩子会查）。

---

### Task 1: 包脚手架 + `src/parse.ts`（TDD）

**Files:**
- Create: `packages/host/tunnel/package.json`、`packages/host/tunnel/tsconfig.json`、`packages/host/tunnel/src/invariant.ts`、`packages/host/tunnel/src/parse.ts`、`packages/host/tunnel/tests/parse.spec.ts`
- Modify: `tsconfig.host.json`（references 加一行）

**Interfaces:**
- Produces（Task 2/3 消费）: `extractQuickTunnelHost(output: string): string | undefined`——从累积的 cloudflared 输出文本提取第一个快速隧道域名（不含协议、不含端口），排除 `api.trycloudflare.com`（cloudflared 注册端点，日志里也会出现）。

- [ ] **Step 1: 写脚手架**

`packages/host/tunnel/package.json`：

```json
{
  "name": "@deepseek-ai/dsh-host-tunnel",
  "description": "cloudflared quick-tunnel orchestrator: publishes the random public host as a startup fact for the /api trust fence",
  "version": "0.1.0-rc.5",
  "publishConfig": { "access": "public" },
  "repository": { "type": "git", "url": "git+https://github.com/deepseek-ai/deepseek-harness.git", "directory": "packages/host/tunnel" },
  "type": "module",
  "main": "lib/index.js",
  "types": "lib/types/index.d.ts",
  "exports": {
    ".": { "types": "./lib/types/index.d.ts", "default": "./lib/index.js" },
    "./invariant": { "types": "./lib/types/invariant.d.ts", "default": "./lib/invariant.js" },
    "./src/*": "./src/*",
    "./package.json": "./package.json"
  },
  "files": ["lib/index.js", "lib/invariant.js", "lib/types/**/*.d.ts"],
  "license": "MIT",
  "peerDependencies": {
    "@deepseek-ai/cordis": "workspace:^",
    "@deepseek-ai/dsh-host-webserver": "workspace:^",
    "@deepseek-ai/dsh-invariants": "workspace:^"
  },
  "dependencies": {
    "@deepseek-ai/schemastery": "workspace:^"
  },
  "devDependencies": {
    "@deepseek-ai/cordis": "workspace:^",
    "@deepseek-ai/dsh-host-webserver": "workspace:^",
    "@deepseek-ai/dsh-invariants": "workspace:^",
    "@deepseek-ai/dsh-client-connection": "workspace:^",
    "@deepseek-ai/dsh-app-boot": "workspace:^"
  }
}
```

（后两个 devDeps 供 Task 4/5 的测试导入，`pnpm run constraints` 要求镜像。）

`packages/host/tunnel/tsconfig.json`：

```json
{
  "extends": "../../../tsconfig.base.json",
  "compilerOptions": {
    "rootDir": "src",
    "outDir": "lib/types"
  },
  "include": ["src"],
  "references": [
    { "path": "../../../vendor/cordis" },
    { "path": "../../../vendor/schemastery" },
    { "path": "../../host/webserver" },
    { "path": "../../runtime-diagnostics/invariants" }
  ]
}
```

`packages/host/tunnel/src/invariant.ts`——逐行照抄 `packages/api/gateway/src/invariant.ts` 的形状，改三处：`PACKAGE_NAME = '@deepseek-ai/dsh-host-tunnel'`、`name = 'host-tunnel-invariant'`、理由注释换成：

```ts
/**
 * No runtime invariant: the plugin owns one subprocess and one provided
 * startup fact, both process-local; teardown symmetry is asserted by the
 * package suites (pidfile kill check) and the REAL-composition smoke.
 */
```

注册：`tsconfig.host.json` references 中 `./packages/host/plugin-inventory` 行后插入 `{ "path": "./packages/host/tunnel" },`。（`packages/host/README.md` 的分组表行改在 Task 6 与包 README 同 commit 落地，避免中间提交出现死链。）

运行 `pnpm install`，预期成功注册 workspace。

- [ ] **Step 2: 写失败的测试**

`packages/host/tunnel/tests/parse.spec.ts`：

```ts
/** cloudflared 输出 → 快速隧道域名提取。 */

import { describe, expect, it } from 'vitest'
import { extractQuickTunnelHost } from '../src/parse.ts'

/** cloudflared 0.3.x 快速隧道真实横幅形状（节选，字段间距照抄）。 */
const BANNER = `
2026-08-15T08:00:00Z INF +--------------------------------------------------------------------------------------------+
2026-08-15T08:00:00Z INF |  Your quick Tunnel has been created! Visit it at (it may take some time to be reachable):  |
2026-08-15T08:00:00Z INF |  https://example-words-here-try.trycloudflare.com                                           |
2026-08-15T08:00:00Z INF +--------------------------------------------------------------------------------------------+
`

describe('extractQuickTunnelHost', () => {
  it('extracts the banner host without scheme', () => {
    expect(extractQuickTunnelHost(BANNER)).toBe('example-words-here-try.trycloudflare.com')
  })

  it('accumulates across chunk boundaries (URL split between writes)', () => {
    const caller = (output: string): string | undefined => extractQuickTunnelHost(output)
    expect(caller('2026-08-15T08:00:00Z INF |  https://exam')).toBeUndefined()
    expect(caller('2026-08-15T08:00:00Z INF |  https://exam ple-words.trycloudflare.com |')).toBe('example-words.trycloudflare.com')
  })

  it('skips the registration endpoint and takes the first assigned host', () => {
    const withApi = 'INF Requesting https://api.trycloudflare.com/assign\n' + BANNER
    expect(extractQuickTunnelHost(withApi)).toBe('example-words-here-try.trycloudflare.com')
  })

  it('returns undefined for output without a quick-tunnel host', () => {
    expect(extractQuickTunnelHost('2026-08-15T08:00:00Z INF Starting tunnel\n')).toBeUndefined()
    expect(extractQuickTunnelHost('')).toBeUndefined()
    expect(extractQuickTunnelHost('https://example.com')).toBeUndefined()
  })
})
```

- [ ] **Step 3: 跑测试确认失败**

Run: `pnpm vitest run packages/host/tunnel/tests/parse.spec.ts`
Expected: FAIL — `Cannot find module '../src/parse.ts'`。

- [ ] **Step 4: 实现 `src/parse.ts`**

```ts
/**
 * Pure extraction of the cloudflared quick-tunnel public host from the
 * child's accumulated output. The caller re-runs this on every output chunk
 * against the full accumulated text, so a URL split across pipe writes still
 * matches once complete. `api.trycloudflare.com` is the client's own
 * registration endpoint and appears in its logs before the assigned host;
 * it is not a tunnel host.
 * @module @deepseek-ai/dsh-host-tunnel/parse
 */

const QUICK_TUNNEL = /https:\/\/(?!api\.)([a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.trycloudflare\.com)/

/**
 * Extract the first assigned quick-tunnel hostname.
 * @param output - accumulated stdout+stderr text of the child process.
 * @returns the bare hostname (no scheme, no port), or undefined when absent.
 */
export function extractQuickTunnelHost(output: string): string | undefined {
  const match = QUICK_TUNNEL.exec(output)
  return match?.[1]
}
```

- [ ] **Step 5: 跑测试确认通过，提交**

Run: `pnpm vitest run packages/host/tunnel/tests/parse.spec.ts`
Expected: PASS（4 例）。

```bash
git add packages/host/tunnel tsconfig.host.json pnpm-lock.yaml
git commit -m "feat(host): tunnel package scaffold + quick-tunnel host parser"
```

---

### Task 2: 插件成功路径——spawn、竞速、provide、打印、teardown

**Files:**
- Create: `packages/host/tunnel/src/index.ts`、`packages/host/tunnel/tests/fake-cloudflared.mjs`、`packages/host/tunnel/tests/tunnel.spec.ts`

**Interfaces:**
- Consumes: `extractQuickTunnelHost`（Task 1）。
- Produces（Task 4/5 与叠加层消费）:
  - `TUNNEL_SERVICE = 'tunnel'`、`TunnelFacts { backend: 'cloudflared'; host: string; url: string; target: string }`
  - `Context` 声明合并 `tunnel: TunnelFacts`
  - `Config { backend: 'cloudflared'; binary: string; startupTimeoutMs: number; printUrl: boolean }`（默认 `cloudflared` / `30_000` / `true`）

- [ ] **Step 1: 写假二进制 fixture**

`packages/host/tunnel/tests/fake-cloudflared.mjs`（写完 `chmod +x`；git 会记录执行位）：

```js
#!/usr/bin/env node
// Fake cloudflared for the tunnel suites. Ignores its argv (the real client
// gets `tunnel --url <target> --no-autoupdate`), records its pid for teardown
// assertions, and misbehaves per DSH_TUNNEL_FAKE_MODE:
//   normal     — print the quick-tunnel banner, stay alive
//   early      — exit(7) before printing anything
//   silent     — print nothing, stay alive
//   dies-after — print the banner, then exit(0) after 30 ms
import { writeFileSync } from 'node:fs'

const mode = process.env.DSH_TUNNEL_FAKE_MODE ?? 'normal'
if (process.env.DSH_TUNNEL_FAKE_PIDFILE !== undefined) {
  writeFileSync(process.env.DSH_TUNNEL_FAKE_PIDFILE, String(process.pid), 'utf8')
}
if (mode === 'early') process.exit(7)
const BANNER = '2026-08-15T00:00:00Z INF |  https://fixture-host-7f3k.trycloudflare.com |\n'
if (mode === 'normal' || mode === 'dies-after') process.stderr.write(BANNER)
if (mode === 'dies-after') setTimeout(() => process.exit(0), 30)
setInterval(() => {}, 60_000)
```

- [ ] **Step 2: 写失败的测试**

`packages/host/tunnel/tests/tunnel.spec.ts`（本任务只写第一个 describe，Task 3 补失败路径 describe）：

```ts
/** 插件成功路径与 teardown：真 webServer + 假 cloudflared 子进程。 */

import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import WebServer from '@deepseek-ai/dsh-host-webserver'
import apply from '../src/mount.ts' // 占位：Task 2 Step 4 会把插件入口定为 src/index.ts 具名导出

const FAKE_BIN = fileURLToPath(new URL('./fake-cloudflared.mjs', import.meta.url))

let ctx: Context | undefined
let workdir: string | undefined

beforeEach(() => {
  workdir = mkdtempSync(join(tmpdir(), 'dsh-host-tunnel-'))
  process.env.DSH_TUNNEL_BIN = FAKE_BIN
  process.env.DSH_TUNNEL_FAKE_MODE = 'normal'
  process.env.DSH_TUNNEL_FAKE_PIDFILE = join(workdir, 'pid')
})

afterEach(async () => {
  delete process.env.DSH_TUNNEL_BIN
  delete process.env.DSH_TUNNEL_FAKE_MODE
  delete process.env.DSH_TUNNEL_FAKE_PIDFILE
  await ctx?.dispose()
  ctx = undefined
  if (workdir !== undefined) rmSync(workdir, { recursive: true, force: true })
  workdir = undefined
  vi.restoreAllMocks()
})

async function bootTunnel(): Promise<void> {
  ctx = new Context()
  ctx.plugin(WebServer, { host: '127.0.0.1', port: 0 })
  await vi.waitFor(() => {
    if (ctx?.get('webServer') === undefined) throw new Error('webServer not ready')
  })
  await mountTunnel(ctx)
}

// 具名导入在 Step 4 定稿后写成：
// import { apply as mountTunnel } from '../src/index.ts'
declare const mountTunnel: (ctx: Context, config?: Record<string, unknown>) => Promise<void>

describe('success path', () => {
  it('provides tunnel facts derived from the fake banner and the bound webServer', async () => {
    await bootTunnel()
    const facts = ctx!.get('tunnel')
    expect(facts).toMatchObject({
      backend: 'cloudflared',
      host: 'fixture-host-7f3k.trycloudflare.com',
      url: 'https://fixture-host-7f3k.trycloudflare.com',
    })
    const port = ctx!.get('webServer')!.port
    expect(facts!.target).toBe(`http://127.0.0.1:${String(port)}`)
  })

  it('prints the URL line once the tree settles', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    await bootTunnel()
    await vi.waitFor(() => {
      if (log.mock.calls.every(call => !String(call[0]).startsWith('dsh tunnel: '))) throw new Error('waiting')
    })
    expect(log.mock.calls.map(call => String(call[0]))).toContain('dsh tunnel: https://fixture-host-7f3k.trycloudflare.com')
  })

  it('kills the child at dispose (pidfile pid no longer exists)', async () => {
    await bootTunnel()
    const pid = Number(readFileSync(join(workdir!, 'pid'), 'utf8'))
    expect(Number.isInteger(pid)).toBe(true)
    await ctx!.dispose()
    await vi.waitFor(() => {
      try {
        process.kill(pid, 0)
        throw new Error('still alive')
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error
      }
    })
  }, 15_000)
})
```

（把 `import apply from '../src/mount.ts'` 占位与 `declare const mountTunnel` 删掉，改用 Step 4 定稿的 `import { apply as mountTunnel } from '../src/index.ts'`、`import type { TunnelConfig } from '../src/index.ts'`，config 参数类型用 `TunnelConfig`。）

- [ ] **Step 3: 跑测试确认失败**

Run: `pnpm vitest run packages/host/tunnel/tests/tunnel.spec.ts`
Expected: FAIL — `Cannot find module '../src/index.ts'`。

- [ ] **Step 4: 实现 `src/index.ts`**

```ts
/**
 * @deepseek-ai/dsh-host-tunnel — cloudflared quick-tunnel orchestrator. Spawns
 * `cloudflared tunnel --url <local webServer>` outbound, races the public
 * host out of its output against early exit and a startup timeout, and
 * publishes the result as the one-shot `ctx.tunnel` fact so a composing row
 * can concatenate the host into the /api trust fence before the fence serves.
 * The printed `dsh tunnel:` line is a readiness signal with web-app's settle
 * discipline. Failure is loud: a failed tunnel rejects this plugin's fiber,
 * because a composition that mounts this row has declared it wants the
 * tunnel.
 */

import { spawn, type ChildProcess } from 'node:child_process'
import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { extractQuickTunnelHost } from './parse.ts'

/** Stable Cordis plugin name. */
export const name = 'host-tunnel'

/** Services required before the local tunnel target exists. */
export const inject = ['webServer']

/** Cordis service key for the published tunnel facts. */
export const TUNNEL_SERVICE = 'tunnel'

/** Plugin config (v1 single backend; frpc extends this into a union). */
export interface TunnelConfig {
  /** Tunnel client to run; v1 accepts only the cloudflared quick tunnel. */
  backend: 'cloudflared'
  /** Executable to spawn; resolved from PATH by default. */
  binary?: string
  /** Establishment deadline in ms. Default 30 s. */
  startupTimeoutMs?: number
  /** Whether to print the `dsh tunnel:` URL line. Default true. */
  printUrl?: boolean
}

export const Config: z<TunnelConfig> = z.object({
  backend: z.const('cloudflared').default('cloudflared'),
  binary: z.string().default('cloudflared'),
  startupTimeoutMs: z.natural().default(30_000),
  printUrl: z.boolean().default(true),
})

/** Startup facts about one established tunnel. */
export interface TunnelFacts {
  /** The backend that produced this tunnel. */
  backend: 'cloudflared'
  /** Public hostname without scheme or port (the edge serves 443). */
  host: string
  /** Full public URL for humans. */
  url: string
  /** Local origin the edge forwards to (`http://<bind-host>:<port>`). */
  target: string
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Provided once the tunnel is established; see {@link TunnelFacts}. */
    tunnel: TunnelFacts
  }
}

/** Bound on the child output kept for diagnostics (rolling tail). */
const MAX_OUTPUT_BYTES = 64 * 1024

/** Grace period from SIGTERM to SIGKILL on teardown, in ms. */
const KILL_GRACE_MS = 5_000

/**
 * Spawn the tunnel client and publish its public host.
 * @param ctx - plugin context carrying the webServer service.
 * @param config - resolved plugin config (schema defaults applied).
 * @throws on missing binary, early exit, or startup timeout — the fiber fails loud.
 */
export async function apply(ctx: Context, config?: TunnelConfig): Promise<void> {
  const binary = config?.binary ?? 'cloudflared'
  const startupTimeoutMs = config?.startupTimeoutMs ?? 30_000
  const printUrl = config?.printUrl ?? true
  const bindHost = ctx.webServer.host === '0.0.0.0' ? '127.0.0.1' : ctx.webServer.host
  const target = `http://${bindHost}:${String(ctx.webServer.port)}`

  const child = spawn(binary, ['tunnel', '--url', target, '--no-autoupdate'], {
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let output = ''
  let exited = false
  const onChunk = (chunk: Buffer): void => {
    output = (output + chunk.toString('utf8')).slice(-MAX_OUTPUT_BYTES)
  }
  child.stdout?.on('data', onChunk)
  child.stderr?.on('data', onChunk)
  child.once('exit', () => { exited = true })

  // Registered before the race: a rejected apply must still clean the child
  // (fiber rollback runs effects), and dispose must reach quiescence.
  const stop = (): Promise<void> => new Promise<void>((resolve) => {
    if (exited) { resolve(); return }
    child.once('exit', () => resolve())
    child.kill('SIGTERM')
    const escalate = setTimeout(() => { child.kill('SIGKILL') }, KILL_GRACE_MS)
    child.once('exit', () => clearTimeout(escalate))
    // SIGKILL guarantees exit on every supported platform; the first exit
    // listener resolves. No path leaves this promise pending.
  })
  ctx.effect(() => () => { void stop() }, 'host-tunnel: cloudflared child')

  let timer: NodeJS.Timeout | undefined
  let onExit: ((code: number | null) => void) | undefined
  const host = await new Promise<string>((resolve, reject) => {
    const found = extractQuickTunnelHost(output)
    if (found !== undefined) { resolve(found); return }
    onExit = (code) => {
      reject(new Error(`host-tunnel: ${binary} exited before a tunnel was established (code ${String(code)}); output tail: ${output.slice(-512)}`))
    }
    child.once('exit', onExit)
    const probe = (): void => {
      const foundLate = extractQuickTunnelHost(output)
      if (foundLate !== undefined) resolve(foundLate)
    }
    child.stdout?.on('data', probe)
    child.stderr?.on('data', probe)
    timer = setTimeout(() => {
      reject(new Error(`host-tunnel: no quick-tunnel host within ${String(startupTimeoutMs)}ms from ${binary}; output tail: ${output.slice(-512)}`))
    }, startupTimeoutMs)
  }).finally(() => {
    clearTimeout(timer)
    if (onExit !== undefined) child.off('exit', onExit)
  })
  let established = true
  child.once('exit', (code) => {
    // Quick-tunnel URLs die with the process, and the fence already sampled
    // this host; a restart would mint an unreachable new one. Loud, no respawn.
    ctx.logger.error(`host-tunnel: cloudflared exited (code ${String(code)}); remote access is down until dsh restarts`)
  })
  void established
  established = true

  const facts: TunnelFacts = { backend: 'cloudflared', host, url: `https://${host}`, target }
  ctx.provide(TUNNEL_SERVICE, facts)
  if (printUrl) {
    // Settle discipline from web-app: never announce a URL while sibling rows
    // are still mounting; hand-built trees print at once.
    const print = (): void => { console.log(`dsh tunnel: ${facts.url}`) }
    const settled = ctx.get('loader')?.await()
    if (settled === undefined) print()
    else void settled.then(() => { if (ctx.get('webServer') !== undefined) print() }, () => {})
  }
}
```

（定稿时清理：`established` 标志当前仅用于把「事后退出」监听与竞速期监听在语义上分开，若 lint 判定未读，直接删变量、保留注释——`child.once('exit', …)` 在竞速结束后注册即为「事后」。`probe` 监听器在 resolve 后仍挂着，无副作用（只读 output），dispose 后子进程已死不再触发；若 review 要求摘除，在 `finally` 里一并 `off`。）

- [ ] **Step 5: 跑测试确认通过，提交**

Run: `pnpm vitest run packages/host/tunnel/tests/tunnel.spec.ts packages/host/tunnel/tests/parse.spec.ts`
Expected: PASS（3 + 4 例）。若打印用例超时：确认 `bootTunnel` 手挂树上 `ctx.get('loader')` 为 undefined（立即打印分支）。

```bash
git add packages/host/tunnel/src/index.ts packages/host/tunnel/tests/tunnel.spec.ts packages/host/tunnel/tests/fake-cloudflared.mjs
git commit -m "feat(host): tunnel plugin — spawn race, tunnel facts, settle-disciplined URL line"
```

---

### Task 3: 失败路径 fail-loud + Config 校验

**Files:**
- Modify: `packages/host/tunnel/tests/tunnel.spec.ts`（追加 describe）

**Interfaces:**
- Consumes: Task 2 的 `apply`/`Config`。
- Produces: 无新接口——行为契约：ENOENT / 早退 / 超时均 reject 且子进程被清理；非法 backend 被 schema 拒绝。

- [ ] **Step 1: 追加失败的测试**

在 `tunnel.spec.ts` 追加（沿用已有的 beforeEach/afterEach 与 `bootTunnel` 辅助——`bootTunnel` 需微调为返回 `mountTunnel` 的 promise 便于逐例传 config；把其内部 `await mountTunnel(ctx)` 改为 `return mountTunnel(ctx, config)` 并接收参数）：

```ts
import { Config, type TunnelConfig } from '../src/index.ts'

describe('failure paths', () => {
  it('rejects loudly when the binary is missing and leaves no child', async () => {
    ctx = new Context()
    ctx.plugin(WebServer, { host: '127.0.0.1', port: 0 })
    await vi.waitFor(() => {
      if (ctx?.get('webServer') === undefined) throw new Error('webServer not ready')
    })
    await expect(mountTunnel(ctx, { backend: 'cloudflared', binary: '/nonexistent/dsh-tunnel-missing' }))
      .rejects.toThrow(/dsh-tunnel-missing/)
  })

  it('rejects with exit code and output tail on early exit', async () => {
    process.env.DSH_TUNNEL_FAKE_MODE = 'early'
    await expect(bootTunnel()).rejects.toThrow(/exited before a tunnel was established \(code 7\)/)
  })

  it('rejects on startup timeout with the configured budget', async () => {
    process.env.DSH_TUNNEL_FAKE_MODE = 'silent'
    ctx = new Context()
    ctx.plugin(WebServer, { host: '127.0.0.1', port: 0 })
    await vi.waitFor(() => {
      if (ctx?.get('webServer') === undefined) throw new Error('webServer not ready')
    })
    await expect(mountTunnel(ctx, { backend: 'cloudflared', startupTimeoutMs: 150 }))
      .rejects.toThrow(/no quick-tunnel host within 150ms/)
  })

  it('logs an error and stays put when the child dies after establishment (no respawn)', async () => {
    process.env.DSH_TUNNEL_FAKE_MODE = 'dies-after'
    const errors: string[] = []
    const ctx2 = new Context()
    ctx2.plugin(WebServer, { host: '127.0.0.1', port: 0 })
    await vi.waitFor(() => {
      if (ctx2.get('webServer') === undefined) throw new Error('webServer not ready')
    })
    const spy = vi.spyOn(ctx2.logger, 'error').mockImplementation((message) => { errors.push(String(message)) })
    await mountTunnel(ctx2)
    await vi.waitFor(() => {
      if (!errors.some(message => message.includes('remote access is down until dsh restarts'))) throw new Error('waiting')
    })
    expect(ctx2.get('tunnel')).toBeDefined()
    await ctx2.dispose()
  })

  it('Config refuses an unknown backend (frpc arrives as a later union member)', () => {
    expect(() => Config({ backend: 'frpc' } as unknown as Record<string, unknown>)).toThrow()
  })
})
```

- [ ] **Step 2: 跑测试确认现状**

Run: `pnpm vitest run packages/host/tunnel/tests/tunnel.spec.ts`
Expected: 前三例 PASS（Task 2 已实现对应分支）——本任务是把契约钉住；若任一失败，修 `src/index.ts` 而不是测试。重点核对：早退诊断正则、超时文案里的毫秒数、ENOENT 的 reject（spawn ENOENT 触发 'error' 事件——**需要处理**：当前实现只监听 'exit'，spawn 失败时 Node 发 'error' 而非 'exit'。若第三步红，在竞速 Promise 里加 `child.once('error', err => reject(new Error(\`host-tunnel: cannot run ${binary}: ${String(err)}\`)))`，并在 `finally` 摘除）。

- [ ] **Step 3: 补齐/修正实现直至全绿，提交**

Run: `pnpm vitest run packages/host/tunnel/tests/tunnel.spec.ts`
Expected: PASS（3 + 5 例）。

```bash
git add packages/host/tunnel/src/index.ts packages/host/tunnel/tests/tunnel.spec.ts
git commit -m "test(host): pin tunnel failure paths — ENOENT, early exit, timeout, post-establishment death"
```

---

### Task 4: 栅栏集成——动态域名真的进了 trustedHosts

**Files:**
- Create: `packages/host/tunnel/tests/fence.spec.ts`

**Interfaces:**
- Consumes: Task 2 的 `apply`（隧道侧）+ `@deepseek-ai/dsh-client-connection` 的宿主面 `apply`（栅栏侧，只读消费，不改该包）。
- Produces: 无新接口——规格「核心证明」的落地：`ctx.tunnel.host` 作为 trustedHosts 条目让 `/api` 放行隧道域名、拒绝未知 Host。

- [ ] **Step 1: 写失败的测试**

`packages/host/tunnel/tests/fence.spec.ts`：

```ts
/** 栅栏集成：隧道提供的动态域名作为 trustedHosts 条目的放行/拒绝证明。 */

import { request } from 'node:http'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import WebServer from '@deepseek-ai/dsh-host-webserver'
import { apply as mountConnection } from '@deepseek-ai/dsh-client-connection'
import { apply as mountTunnel } from '../src/index.ts'

const FAKE_BIN = fileURLToPath(new URL('./fake-cloudflared.mjs', import.meta.url))
const TUNNEL_HOST = 'fixture-host-7f3k.trycloudflare.com'

let ctx: Context
let workdir: string

beforeEach(() => {
  workdir = mkdtempSync(join(tmpdir(), 'dsh-host-tunnel-fence-'))
  process.env.DSH_TUNNEL_BIN = FAKE_BIN
  process.env.DSH_TUNNEL_FAKE_MODE = 'normal'
  process.env.DSH_TUNNEL_FAKE_PIDFILE = join(workdir, 'pid')
})

afterAll(async () => { await ctx?.dispose() })

function get(path: string, host: string): Promise<number> {
  const port = ctx.get('webServer')!.port
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, path, method: 'GET', headers: { host } }, (res) => {
      res.resume()
      res.once('end', () => { resolve(res.statusCode ?? 0) })
    })
    req.once('error', reject)
    req.end()
  })
}

beforeAll(async () => {
  ctx = new Context()
  ctx.plugin(WebServer, { host: '127.0.0.1', port: 0 })
  await vi.waitFor(() => {
    if (ctx.get('webServer') === undefined) throw new Error('webServer not ready')
  })
  await mountTunnel(ctx, { backend: 'cloudflared', printUrl: false })
  // 叠加层表达式的等价手写形态：trustedHosts 拼接 ctx.tunnel.host。
  mountConnection(ctx, { trustedHosts: [ctx.get('tunnel')!.host] })
})

describe('fence admits the tunneled host only', () => {
  it('passes the fence for the tunnel host (404 from the bare tree, not 403)', async () => {
    // 本组合未挂 apiProxy：connection 对过栅栏的 /api 请求回 404；被拒是 403。
    expect(await get('/api/session.list', TUNNEL_HOST)).toBe(404)
  })

  it('passes with a port suffix on the Host (port-less entry matches any port)', async () => {
    expect(await get('/api/session.list', `${TUNNEL_HOST}:443`)).toBe(404)
  })

  it('rejects an unrelated Host', async () => {
    expect(await get('/api/session.list', 'evil.example')).toBe(403)
  })
})
```

- [ ] **Step 2: 跑测试**

Run: `pnpm vitest run packages/host/tunnel/tests/fence.spec.ts`
Expected: PASS（3 例）——栅栏语义由既有包保证，本测试钉住「隧道→栅栏」这条组合契约；若 `mountConnection` 因缺可选服务在挂载即抛错，按其 README 补最小组合（它只硬性要求 webServer）。

- [ ] **Step 3: 提交**

```bash
git add packages/host/tunnel/tests/fence.spec.ts
git commit -m "test(host): tunnel host drives the /api trust fence (admit/reject)"
```

---

### Task 5: examples 叠加层 + REAL-composition 冒烟

**Files:**
- Create: `examples/web-tunnel/cordis.yml`、`examples/web-tunnel/README.md`、`examples/web-tunnel/README.zh.md`、`examples/web-tunnel/README.i18n.yaml`、`examples/web-cordis/tests/fixtures/host/tunnel/cordis.yml`、`packages/host/tunnel/tests/composition.spec.ts`
- Modify: `examples/package.json`（dependencies）

**Interfaces:**
- Consumes: 两个 `apply`（Task 2/4）、`boot` from `@deepseek-ai/dsh-app-boot`、dsh CLI 的 `--dump-config`。
- Produces: 交付物叠加层（真实用法）与 Loader 真组合冒烟（测试政策：product-visible 插件需非单测 REAL-composition）。

- [ ] **Step 1: 写叠加层与最小冒烟树**

`examples/web-tunnel/cordis.yml`（交付物：web profile 的 patch 叠加层，形状对齐 `examples/web-cordis/cordis.yml`）：

```yaml
# Opt-in remote access for the web profile: dials a cloudflared quick tunnel
# and prints its URL. URL-is-the-credential: anyone holding the printed URL
# drives this machine's agent (shell included); PRIVILEGED_METHODS stay
# loopback-only. Treat this overlay like handing out a shell session.
# Requires the cloudflared binary on PATH (or DSH_TUNNEL_BIN pointing at it).
- insert:
    - id: tunnel
      name: '@deepseek-ai/dsh-host-tunnel'
      config:
        backend: cloudflared
        # 测试/部署可用 env 换掉二进制（冒烟用假 fixture 替身）
        binary: !!js process.env.DSH_TUNNEL_BIN ?? 'cloudflared'

# 重述 connection 行：把隧道域名拼进 /api 信任栅栏。本行 inject tunnel，
# Loader 的惰性表达式解析会等隧道事实服务就绪——动态域名的时序由它解决。
- id: connection
  inject: [webRuntime, tunnel]
  config:
    trustedHosts: !!js [...ctx.webRuntime.trustedHosts, ctx.tunnel.host]
```

`examples/web-cordis/tests/fixtures/host/tunnel/cordis.yml`（包属测试树，驱动在包内）：

```yaml
# REAL-composition smoke tree for @deepseek-ai/dsh-host-tunnel: webserver +
# connection + tunnel, with the fake cloudflared binary selected by the spec.
- id: webserver
  name: '@deepseek-ai/dsh-host-webserver'
  config:
    host: 127.0.0.1
    port: 0

- id: connection
  name: '@deepseek-ai/dsh-client-connection'
  inject: [tunnel]
  config:
    trustedHosts: !!js [ctx.tunnel.host]

- id: tunnel
  name: '@deepseek-ai/dsh-host-tunnel'
  config:
    backend: cloudflared
    binary: !!js process.env.DSH_TUNNEL_BIN ?? 'cloudflared'
    printUrl: true
```

`examples/package.json` dependencies 按字母序补（若无）：`"@deepseek-ai/dsh-client-connection": "workspace:*",` 与 `"@deepseek-ai/dsh-host-tunnel": "workspace:*",`。运行 `pnpm install`。

- [ ] **Step 2: 写失败的冒烟测试**

`packages/host/tunnel/tests/composition.spec.ts`：

```ts
/** REAL-composition 冒烟：Loader 真组合树 + 叠加层 dump 校验。 */

import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Context } from '@deepseek-ai/cordis'
import { boot } from '@deepseek-ai/dsh-app-boot'

const FAKE_BIN = fileURLToPath(new URL('./fake-cloudflared.mjs', import.meta.url))
const SMOKE_CONFIG = fileURLToPath(new URL('../../../../examples/web-cordis/tests/fixtures/host/tunnel/cordis.yml', import.meta.url))
const OVERLAY = fileURLToPath(new URL('../../../../examples/web-tunnel/cordis.yml', import.meta.url))
const TUNNEL_HOST = 'fixture-host-7f3k.trycloudflare.com'

let workdir: string | undefined
let ctx: Context | undefined
const urlLines: string[] = []

beforeEach(() => {
  workdir = mkdtempSync(join(tmpdir(), 'dsh-host-tunnel-comp-'))
  process.env.DSH_TUNNEL_BIN = FAKE_BIN
  process.env.DSH_TUNNEL_FAKE_MODE = 'normal'
  process.env.DSH_TUNNEL_FAKE_PIDFILE = join(workdir, 'pid')
  urlLines.length = 0
  vi.spyOn(console, 'log').mockImplementation((line: unknown) => {
    if (String(line).startsWith('dsh tunnel: ')) urlLines.push(String(line))
  })
})

afterEach(async () => {
  await ctx?.dispose()
  ctx = undefined
  vi.restoreAllMocks()
  delete process.env.DSH_TUNNEL_BIN
  delete process.env.DSH_TUNNEL_FAKE_MODE
  delete process.env.DSH_TUNNEL_FAKE_PIDFILE
  if (workdir !== undefined) rmSync(workdir, { recursive: true, force: true })
  workdir = undefined
})

describe('REAL composition (Loader boot)', () => {
  it('boots the smoke tree, settles, prints the URL line, and serves the fence', async () => {
    ctx = await boot('host-tunnel-smoke', SMOKE_CONFIG)
    const facts = ctx.get('tunnel')
    expect(facts?.host).toBe(TUNNEL_HOST)
    // Loader 树结算后打印（settle 纪律在真 Loader 下被走到）。
    await vi.waitFor(() => {
      if (urlLines.length === 0) throw new Error('waiting for URL line')
    })
    expect(urlLines).toEqual([`dsh tunnel: https://${TUNNEL_HOST}`])
    const port = ctx.get('webServer')!.port
    const status = await new Promise<number>((resolve, reject) => {
      const req = (await import('node:http')).request(
        { host: '127.0.0.1', port, path: '/api/x', headers: { host: TUNNEL_HOST } },
        (res) => { res.resume(); res.once('end', () => { resolve(res.statusCode ?? 0) }) },
      )
      req.once('error', reject)
      req.end()
    })
    expect(status).toBe(404) // 过栅栏、无 apiProxy 的裸树
  }, 30_000)

  it('the shipped overlay merges over the web profile (dump-config, no boot)', () => {
    const dump = spawnSync('pnpm', ['dsh', '--profile', 'web', '--patch', OVERLAY, '--dump-config'], {
      encoding: 'utf8',
      timeout: 120_000,
    })
    expect(dump.status).toBe(0)
    expect(dump.stdout).toContain('@deepseek-ai/dsh-host-tunnel')
    expect(dump.stdout).toContain('ctx.tunnel.host')
  }, 150_000)
})
```

（`execFileSync` 导入未用则删。）

- [ ] **Step 3: 跑测试**

Run: `pnpm vitest run packages/host/tunnel/tests/composition.spec.ts`
Expected: 先 FAIL（树/叠加层未注册或表达式求值问题），按错误修：常见点——fixtures 树里 `inject` 写法需 Loader 支持（对齐 web-app patch 的行形状）；`pnpm dsh` 的启动方式若与 spawn 环境不匹配，改用 `pnpm exec dsh` 或按 `scripts` 里 dsh 的真实 bin 名。修完 PASS（2 例）。

- [ ] **Step 4: 写 example README（EN+ZH）并记录 i18n 配对**

`examples/web-tunnel/README.md`：

```markdown
# web-tunnel example

English | [中文](README.zh.md)

Opt-in remote access for `dsh --profile web`: mount this patch overlay to dial a cloudflared quick tunnel over the machine's local web server and print its public URL. The overlay adds the `host-tunnel` plugin and restates the `connection` row so the tunnel's per-boot random hostname joins the `/api` trust fence at composition time.

## Run

```sh
cloudflared --version            # binary must be on PATH (or set DSH_TUNNEL_BIN)
dsh --profile web --patch examples/web-tunnel/cordis.yml
# → dsh tunnel: https://<random>.trycloudflare.com
```

The URL is the credential: anyone holding it drives this machine's agent, shell tools included; privileged methods stay loopback-only. The URL changes every boot, and if the tunnel process dies, remote access is down until dsh restarts.
```

`README.zh.md` 为其忠实翻译（标题 `# web-tunnel 示例`、`English | [中文]` 反向链接改为 `中文 | [English](README.md)`）。两个文件写好后：

```sh
pnpm run verify-translation-pairing --write examples/web-tunnel/README.md
```

生成 `examples/web-tunnel/README.i18n.yaml` 配对记录。

- [ ] **Step 5: 提交**

```bash
git add examples/web-tunnel examples/web-cordis/tests/fixtures/host/tunnel packages/host/tunnel/tests/composition.spec.ts examples/package.json pnpm-lock.yaml
git commit -m "test(host): tunnel REAL-composition smoke + web-tunnel overlay example"
```

---

### Task 6: 包 README、Agent Note、doc 门禁

**Files:**
- Create: `packages/host/tunnel/README.md`、`packages/host/tunnel/README.zh.md`、`packages/host/tunnel/README.i18n.yaml`、`.agents/notes/implemented/architecture/2026-08-15-host-tunnel-quick-tunnel.md`、`.agents/notes/implemented/architecture/2026-08-15-host-tunnel-quick-tunnel.zh.md`、`.agents/notes/implemented/architecture/2026-08-15-host-tunnel-quick-tunnel.i18n.yaml`
- Modify: `packages/host/README.md`（分组表 `frontend-static/` 行后加 `| [`tunnel/`](tunnel/README.md) | cloudflared quick-tunnel orchestrator feeding the trust fence | provides `ctx.tunnel` |`——与包 README 同 commit，避免死链；commit 路径加入该文件）

**Interfaces:**
- Consumes: Tasks 1–5 全部落地内容。
- Produces: `pnpm run doc-sync` 通过。

- [ ] **Step 1: 写包 README（EN，双入口无——单入口）**

`packages/host/tunnel/README.md`（按 `packages/host/webserver/README.md` 的密度与结构；以下为骨架，每个句子对照实现核实后定稿）：

```markdown
# @deepseek-ai/dsh-host-tunnel

English | [中文](README.zh.md)

cloudflared quick-tunnel orchestrator (function plugin, config `{backend, binary, startupTimeoutMs, printUrl}`): spawns `cloudflared tunnel --url <local webServer> --no-autoupdate` outbound, races the quick-tunnel host out of its output against early exit and a startup timeout, and provides `ctx.tunnel` (`{backend, host, url, target}`) once established. The host is port-less, so a `trustedHosts` entry from it matches any port. The `dsh tunnel:` URL line prints with the web-app settle discipline; the print is this plugin's product surface. A missing binary, an early exit, or a timeout rejects the plugin's fiber — a composition mounting this row has declared it wants the tunnel. After establishment the URL dies with the process and is NOT respawned: the fence sampled this host at composition time, and a restart would mint an unreachable new one; remote access is down until dsh restarts (logged as an error). Spawning goes through `node:child_process` directly — the host's own infrastructure process, not the model-facing subprocess capability.

Compose it with the connection row's `trustedHosts` (see `examples/web-tunnel/cordis.yml`): the row injects `tunnel` so Loader resolves its expression only after the facts exist, which is how the per-boot random hostname joins the fence.

## Model Experience

None, as the package is a network-path orchestrator around the web server; nothing here reaches a model request.

#### KV Cache effect

None; this package neither assembles nor sends a provider request.

## Known Limitations and Deferred Work

- **URL is the credential** — no auth layer exists; a leaked printed URL drives this machine's agent (shell tools included). Privileged methods stay loopback-only, so the settings/credentials plane is not reachable remotely.
- **Hostname is random per boot** — bookmarks break on restart; a stable hostname needs a named tunnel (account-bound, out of scope) or the future frpc backend (own server, fixed host).
- **No respawn after child death** — remote access is down until dsh restarts; structural, see above.
- **Depends on Cloudflare** — the quick tunnel rides Cloudflare's edge and its terms of service; availability is theirs.
- **No frpc backend in v1** — the `backend` config accepts only `cloudflared`; the frpc member extends the union in a later PR (fixed host, own server).
```

`README.zh.md` 忠实翻译；然后：

```sh
pnpm run verify-translation-pairing --write packages/host/tunnel/README.md
```

- [ ] **Step 2: 写 Agent Note**

`.agents/notes/implemented/architecture/2026-08-15-host-tunnel-quick-tunnel.md`（结构照抄 `.agents/notes/implemented/architecture/2026-08-13-session-content-search-opt-in.md`：`Status: implemented`、`English | [中文]`、Problem / Decision / Alternatives considered / Consequences）：

- **Problem**：`--profile web` 只在部署网络可达；手工 `--trusted-host` 与快速隧道的每启动随机域名互锁（标志在启动时解析，域名在进程启动数秒后才存在）。
- **Decision**：单包函数插件把「spawn cloudflared + 竞速解析域名」收敛为一次可失败的 `apply`，成功即 `ctx.provide('tunnel', facts)`；消费端 connection 行 inject 该服务、`trustedHosts` 表达式拼接——复用 webStartup/webRuntime 的惰性配置先例，时序由组合机制而非代码顺序解决。URL 即凭证（用户选定）；不重拉（栅栏采样时刻锁死）；打印对齐 web-app settle 纪律。
- **Alternatives considered**：自建 relay 插件（携带需部署的服务端，违背插件纯度）；tunnel provider registry（无当前第三方消费者）；纯文档手工流程（被随机域名死锁）。
- **Consequences**：桌面零入站端口；特权方法保持 loopback（比 relay 方案多一层）；进程死亡→重启才恢复（结构性）；frpc 后端是 union 的既定第二成员。

`.zh.md` 翻译 + `pnpm run verify-translation-pairing --write <note.md>` 生成 `.i18n.yaml`。

- [ ] **Step 3: doc 门禁并提交**

```sh
pnpm run doc-sync
```

Expected: PASS。常见失败：README 结构/句式（对照 webserver README）、双语配对记录、notes 清单。

```bash
git add packages/host/README.md packages/host/tunnel/README.md packages/host/tunnel/README.zh.md packages/host/tunnel/README.i18n.yaml .agents/notes/implemented/architecture/2026-08-15-host-tunnel-quick-tunnel.md .agents/notes/implemented/architecture/2026-08-15-host-tunnel-quick-tunnel.zh.md .agents/notes/implemented/architecture/2026-08-15-host-tunnel-quick-tunnel.i18n.yaml
git commit -m "docs(host): tunnel README + quick-tunnel Agent Note"
```

---

### Task 7: 终检

**Files:** 无新增；验证 + 按发现的小修。

- [ ] **Step 1: 聚焦检查（dsh-pre-push-checks 的口径）**

```sh
pnpm vitest run packages/host/tunnel
pnpm run typecheck
pnpm run lint
pnpm run constraints
pnpm run build && pnpm run hygiene
```

Expected: 全过。hygiene 审 exports/files 面（无 `ws` 依赖、无多余入口）。

- [ ] **Step 2: 覆盖率门禁**

```sh
pnpm run test:coverage
```

Expected: `packages/host/tunnel/src` per-file 100%。可能缺口：`0.0.0.0` 分支（Task 4/2 测试都用 127.0.0.1——补一例 `host: '0.0.0.0'` 的 webServer 断言 `target` 以 `http://127.0.0.1:` 开头）、`stop()` 的已退出快路径、print 的无 Loader 分支。补聚焦测试至干净，尽量不用 `/* v8 ignore */`。

- [ ] **Step 3: 真实手工烟测（可选但推荐，依赖外网）**

```sh
cloudflared --version   # 真二进制
dsh --profile web --port 3081 --patch examples/web-tunnel/cordis.yml
# 浏览器打开打印的 trycloudflare URL：UI 加载、会话可建
```

若 UI 在兑换后加载失败：检查 `window.__DSH_BOOT__` 是否内嵌 loopback 绝对 URL——验收标准是前端使用同源 `/api` 相对路径；不满足则停下回报，不在本计划范围内改前端。

---

## Self-Review

**Spec coverage**：单包纯插件/函数插件形状（Task 1-2）；Config 四字段与 fail-loud backend（Task 1/2/3）；spawn 命令与 `0.0.0.0` 派生（Task 2，覆盖率任务补分支测试）；parse 纯函数（Task 1）；`ctx.tunnel` 事实服务（Task 2）；settle 打印（Task 2，真 Loader 路径在 Task 5）；四种失败路径与不重拉（Task 2/3）；dispose 杀树（Task 2 pidfile）；栅栏拼接证明（Task 4/5）；叠加层交付物 + dump 校验（Task 5）；REAL-composition（Task 5 Loader boot）；README/限制/Agent Note/doc-sync（Task 6）；门禁与覆盖率（Task 7）。规格「明确非目标」均未实现。无缺口。

**Placeholder scan**：Task 2 Step 2 的导入占位在 Step 4 定稿说明中明确替换方式（非运行占位）；Task 3 Step 2 预先写明 ENOENT 需要补 `error` 事件分支的完整代码；Task 5 Step 3 的修法列了具体候选。无 TBD/「适当处理」类占位。

**Type consistency**：`TunnelFacts {backend,host,url,target}` 贯穿 Task 2/4/5；`extractQuickTunnelHost(output: string): string | undefined` Task 1 定义、Task 2 消费；fixture 域名常量 `fixture-host-7f3k.trycloudflare.com` 在 fake-cloudflared.mjs、tunnel.spec、fence.spec、composition.spec 一致；`TUNNEL_SERVICE='tunnel'` 与声明合并、fixture 树 inject、叠加层表达式一致；`bootTunnel` 辅助在 Task 3 被「改为接收 config 并返回 promise」——Task 2 Step 2 代码里已按该最终形态给出（`await mountTunnel(ctx)` 调用点改为 `return mountTunnel(ctx, config)`），实现时以 Task 3 的描述为准统一。

**已知执行风险**：① `Config({...})` 直接调用做校验测试依赖 vendored schemastery 的可调用校验语义——若不可调用，改为 Loader 面校验（在 Task 5 的 fixture 树里放非法 backend 断言 boot reject）；② `pnpm dsh --dump-config` 的子进程启动方式（pnpm 环境变量透传）在 Task 5 Step 3 有备选写法；③ fixtures 树的 `inject` 行形状若 Loader 不接受，对齐 web-app patch 中 webserver 行的写法。
