/**
 * frp backend: the deployment already runs its own frp — frpc stays
 * connected to frps, and a TCP proxy forwards one public port to this
 * machine's webServer port. The plugin never spawns frpc (a second client
 * would collide with the live one on the public port); it resolves the
 * configured public authority into tunnel facts and refuses loudly when the
 * authority is malformed or not currently reachable, so a typo or a dead
 * frp fails the boot instead of announcing a dead URL.
 * @module @deepseek-ai/dsh-host-tunnel/frpc
 */

import { connect } from 'node:net'
import type { FrpcConfig, TunnelFacts } from './types.ts'

/**
 * Canonicalize a bare public authority (`host` or `host:port`).
 * Mirrors the connection plugin's `assertTrustedAuthority` semantics (same
 * fence vocabulary, deliberately not imported: a host package does not
 * depend on the client package) — anything WHATWG parsing would silently
 * rewrite is refused as a typo instead of authorizing a different host.
 * @param entry - the configured value, verbatim.
 * @returns the canonical authority, hostname lowercased.
 * @throws when the entry is not a bare canonical `host[:port]` authority.
 */
export function canonicalAuthority(entry: string): string {
  let entryUrl: URL
  try {
    // http: is a WHATWG special scheme: parsing yields a non-empty hostname or throws.
    entryUrl = new URL(`http://${entry}`)
  } catch {
    throw new Error(`host-tunnel: publicHost ${JSON.stringify(entry)} is not a bare canonical host[:port] authority`)
  }
  // Port explicitness is judged under https as well: the http parse strips
  // that scheme's own default (`:80`), and an authority that wrote its
  // default port still counts as explicit — the connection fence's rule.
  const port = entryUrl.port !== '' ? entryUrl.port : new URL(`https://${entry}`).port
  const canonical = port === '' ? entryUrl.hostname : `${entryUrl.hostname}:${port}`
  if (canonical !== entry.toLowerCase()) {
    throw new Error(`host-tunnel: publicHost ${JSON.stringify(entry)} is not a bare canonical host[:port] authority`)
  }
  return canonical
}

/**
 * Prove the public authority currently accepts a TCP connection.
 * @param authority - canonical `host` or `host:port` (port 80 when absent).
 * @param timeoutMs - connect deadline in ms.
 * @throws when no connection completes within the deadline.
 */
function probeAuthority(authority: string, timeoutMs: number): Promise<void> {
  const url = new URL(`http://${authority}`)
  const port = Number(url.port === '' ? 80 : url.port)
  return new Promise<void>((resolve, reject) => {
    const socket = connect({ host: url.hostname, port })
    const fail = (reason: string): void => {
      socket.destroy()
      reject(new Error(`host-tunnel: frpc public host ${authority} is not reachable: ${reason}`))
    }
    socket.setTimeout(timeoutMs, () => { fail(`no TCP connect within ${String(timeoutMs)}ms`) })
    socket.once('error', (err: Error) => { fail(String(err)) })
    socket.once('connect', () => { socket.destroy(); resolve() })
  })
}

/**
 * Establish tunnel facts from the deployment's frp mapping.
 * @param config - frpc backend config.
 * @param target - local origin the public port forwards to.
 * @returns the established tunnel facts.
 * @throws when the authority is malformed or unreachable — fail-loud.
 */
export async function establishFrpc(config: FrpcConfig, target: string): Promise<TunnelFacts> {
  const authority = canonicalAuthority(config.publicHost)
  await probeAuthority(authority, config.probeTimeoutMs ?? 5_000)
  // frps forwards plain TCP; TLS is the deployment's to front (nginx/caddy).
  return { backend: 'frpc', host: authority, url: `http://${authority}`, target }
}
