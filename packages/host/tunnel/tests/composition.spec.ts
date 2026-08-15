/** REAL-composition 冒烟：Loader 真组合树 + 叠加层 dump 校验。 */

import { spawnSync } from 'node:child_process'
import { request } from 'node:http'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Context } from '@deepseek-ai/cordis'
import { boot } from '@deepseek-ai/dsh-app-boot'
import WebServer from '@deepseek-ai/dsh-host-webserver'
import * as Connection from '@deepseek-ai/dsh-client-connection'
import * as Tunnel from '../src/index.ts'

const FAKE_BIN = fileURLToPath(new URL('./fake-cloudflared.mjs', import.meta.url))
const SMOKE_CONFIG = fileURLToPath(new URL('../../../../examples/web-cordis/tests/fixtures/host/tunnel/cordis.yml', import.meta.url))
const OVERLAY = fileURLToPath(new URL('../../../../examples/web-tunnel/cordis.yml', import.meta.url))
const TUNNEL_HOST = 'fixture-host-7f3k.trycloudflare.com'

// 源面解析：vitest worker 里 Loader 的 Node internal loader 按 package exports
// 解析裸包名到 built lib/（干净树上不存在）。把 fixture 树的三个裸包名映射到
// 静态导入的源模块——与各包 loader-composition spec 相同的 module-map 接缝；
// entry 生命周期、config 插值与 inject 语义仍是 Loader 自己的。
const SOURCE_MODULES = new Map<string, unknown>([
  ['@deepseek-ai/dsh-host-webserver', WebServer],
  ['@deepseek-ai/dsh-client-connection', Connection],
  ['@deepseek-ai/dsh-host-tunnel', Tunnel],
])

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
  await ctx?.fiber.dispose()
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
    ctx = await boot('host-tunnel-smoke', SMOKE_CONFIG, undefined, (hostCtx) => {
      hostCtx.loader.internal = {
        version: 'v2',
        async import(specifier: string) {
          if (!SOURCE_MODULES.has(specifier)) throw new Error(`unexpected Loader import: ${specifier}`)
          return SOURCE_MODULES.get(specifier)
        },
      } as unknown as NonNullable<typeof hostCtx.loader.internal>
    })
    const facts = ctx.get('tunnel')
    expect(facts?.host).toBe(TUNNEL_HOST)
    // Loader 树结算后打印（settle 纪律在真 Loader 下被走到）。
    await vi.waitFor(() => {
      if (urlLines.length === 0) throw new Error('waiting for URL line')
    })
    expect(urlLines).toEqual([`dsh tunnel: https://${TUNNEL_HOST}`])
    const port = ctx.get('webServer')!.port
    const status = await new Promise<number>((resolve, reject) => {
      const req = request(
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
