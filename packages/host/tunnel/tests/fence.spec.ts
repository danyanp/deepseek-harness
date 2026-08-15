/** 栅栏集成：隧道提供的动态域名作为 trustedHosts 条目的放行/拒绝证明。 */

import { request } from 'node:http'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import WebServer from '@deepseek-ai/dsh-host-webserver'
import { apply as mountConnection } from '@deepseek-ai/dsh-client-connection'
import { apply as mountTunnel } from '../src/index.ts'

const FAKE_BIN = fileURLToPath(new URL('./fake-cloudflared.mjs', import.meta.url))
const TUNNEL_HOST = 'fixture-host-7f3k.trycloudflare.com'

let ctx: Context | undefined
let workdir: string

afterAll(async () => {
  delete process.env.DSH_TUNNEL_BIN
  delete process.env.DSH_TUNNEL_FAKE_MODE
  delete process.env.DSH_TUNNEL_FAKE_PIDFILE
  await ctx?.fiber.dispose()
  if (workdir !== undefined) rmSync(workdir, { recursive: true, force: true })
})

function get(path: string, host: string): Promise<number> {
  const port = ctx!.get('webServer')!.port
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
  workdir = mkdtempSync(join(tmpdir(), 'dsh-host-tunnel-fence-'))
  process.env.DSH_TUNNEL_BIN = FAKE_BIN
  process.env.DSH_TUNNEL_FAKE_MODE = 'normal'
  process.env.DSH_TUNNEL_FAKE_PIDFILE = join(workdir, 'pid')
  ctx = new Context()
  ctx.plugin(WebServer, { host: '127.0.0.1', port: 0 })
  await vi.waitFor(() => {
    if (ctx!.get('webServer') === undefined) throw new Error('webServer not ready')
  })
  await mountTunnel(ctx, { backend: 'cloudflared', binary: FAKE_BIN, printUrl: false })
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
