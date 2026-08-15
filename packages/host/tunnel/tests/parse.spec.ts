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

  it('skips an api endpoint split mid-token and returns the banner host', () => {
    const split = 'INF Requesting https://a pi.trycloudflare.com/assign\n' + BANNER
    expect(extractQuickTunnelHost(split)).toBe('example-words-here-try.trycloudflare.com')
  })
})
