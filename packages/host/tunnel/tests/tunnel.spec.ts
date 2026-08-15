/** 插件成功路径与 teardown：真 webServer + 假 cloudflared 子进程。 */

import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import WebServer from '@deepseek-ai/dsh-host-webserver'
import { apply as mountTunnel } from '../src/index.ts'
import type { TunnelConfig } from '../src/index.ts'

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
  await ctx?.fiber.dispose()
  ctx = undefined
  if (workdir !== undefined) rmSync(workdir, { recursive: true, force: true })
  workdir = undefined
  vi.restoreAllMocks()
})

/**
 * Boot a real webServer, then return the tunnel plugin's apply promise for
 * the fake binary, letting `config` override any default.
 * @param config - plugin config overrides over `{ backend: 'cloudflared', binary: FAKE_BIN }`.
 * @returns the `apply(ctx, config)` promise, so failure-path tests can reject it.
 */
async function bootTunnel(config: Partial<TunnelConfig> = {}): Promise<void> {
  ctx = new Context()
  ctx.plugin(WebServer, { host: '127.0.0.1', port: 0 })
  await vi.waitFor(() => {
    if (ctx?.get('webServer') === undefined) throw new Error('webServer not ready')
  })
  return mountTunnel(ctx, { backend: 'cloudflared', binary: FAKE_BIN, ...config })
}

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
    await ctx!.fiber.dispose()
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
