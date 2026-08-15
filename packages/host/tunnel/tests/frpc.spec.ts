/** frpc 后端：外部 frp 权威的规范化、fail-loud 探活、事实发布。 */

import { createServer, type Server } from 'node:http'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import WebServer from '@deepseek-ai/dsh-host-webserver'
import { apply as mountTunnel, Config, type TunnelConfig } from '../src/index.ts'
import { canonicalAuthority } from '../src/frpc.ts'

let ctx: Context | undefined
let probeTarget: Server | undefined
const urlLines: string[] = []

beforeEach(() => {
  urlLines.length = 0
  vi.spyOn(console, 'log').mockImplementation((line: unknown) => {
    if (String(line).startsWith('dsh tunnel: ')) urlLines.push(String(line))
  })
})

afterEach(async () => {
  vi.restoreAllMocks()
  await ctx?.fiber.dispose()
  ctx = undefined
  probeTarget?.close()
  probeTarget = undefined
})

/** 起一个一次性监听器当作「公网权威」，返回它的 authority。 */
async function listeningAuthority(): Promise<string> {
  probeTarget = createServer((_req, res) => { res.end('probe') })
  await new Promise<void>((resolve) => { probeTarget!.listen(0, '127.0.0.1', resolve) })
  const { port } = probeTarget.address() as { port: number }
  return `127.0.0.1:${String(port)}`
}

async function bootWebServer(): Promise<void> {
  ctx = new Context()
  ctx.plugin(WebServer, { host: '127.0.0.1', port: 0 })
  await vi.waitFor(() => {
    if (ctx?.get('webServer') === undefined) throw new Error('webServer not ready')
  })
}

describe('canonicalAuthority', () => {
  it('accepts bare hosts and host:port authorities unchanged (case aside)', () => {
    expect(canonicalAuthority('example.com')).toBe('example.com')
    expect(canonicalAuthority('example.com:38523')).toBe('example.com:38523')
    expect(canonicalAuthority('10.0.0.9:80')).toBe('10.0.0.9:80')
    expect(canonicalAuthority('[::1]:38523')).toBe('[::1]:38523')
    expect(canonicalAuthority('EXAMPLE.com')).toBe('example.com')
  })

  it('refuses anything a URL parse would silently rewrite', () => {
    for (const entry of [
      'example.com/path', 'user@example.com', 'example.com?x', 'example.com#f',
      'example.com:085', ' example.com', 'example.com ', '', 'not a url',
    ]) {
      expect(() => { canonicalAuthority(entry) }).toThrow(/not a bare canonical host\[:port\] authority/)
    }
  })
})

describe('Config union', () => {
  it('resolves the frpc member with its defaults', () => {
    expect(Config({ backend: 'frpc', publicHost: 'relay.example:38523' })).toEqual({
      backend: 'frpc', publicHost: 'relay.example:38523', probeTimeoutMs: 5_000, printUrl: true,
    })
  })

  it('refuses frpc without publicHost, and unknown backends outright', () => {
    expect(() => { Config({ backend: 'frpc' } as unknown as TunnelConfig) }).toThrow()
    expect(() => { Config({ backend: 'ngrok' } as unknown as TunnelConfig) }).toThrow()
  })

  it('still resolves the cloudflared member (defaults unchanged)', () => {
    expect(Config({ backend: 'cloudflared' })).toEqual({
      backend: 'cloudflared', binary: 'cloudflared', startupTimeoutMs: 30_000, printUrl: true,
    })
  })
})

describe('apply with the frpc backend', () => {
  it('publishes facts from the canonical authority and prints the URL line', async () => {
    await bootWebServer()
    const authority = await listeningAuthority()
    await mountTunnel(ctx!, { backend: 'frpc', publicHost: authority })
    const facts = ctx!.get('tunnel')
    const port = ctx!.get('webServer')!.port
    expect(facts).toEqual({
      backend: 'frpc', host: authority, url: `http://${authority}`, target: `http://127.0.0.1:${String(port)}`,
    })
    expect(urlLines).toEqual([`dsh tunnel: http://${authority}`])
  })

  it('rejects loudly when the public authority is not reachable', async () => {
    await bootWebServer()
    // 端口 1 是特权端口、本环境必然拒绝连接：探活的 fail-loud 路径。
    await expect(mountTunnel(ctx!, { backend: 'frpc', publicHost: '127.0.0.1:1', probeTimeoutMs: 1_000 }))
      .rejects.toThrow(/not reachable/)
    expect(ctx!.get('tunnel')).toBeUndefined()
  })
})
