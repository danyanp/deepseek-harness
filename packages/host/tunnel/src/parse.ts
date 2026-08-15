/**
 * Pure extraction of the cloudflared quick-tunnel public host from the
 * child's accumulated output. The caller re-runs this on every output chunk
 * against the full accumulated text, so a URL split across pipe writes still
 * matches once complete. `api.trycloudflare.com` is the client's own
 * registration endpoint and appears in its logs before the assigned host;
 * it is not a tunnel host.
 * @module @deepseek-ai/dsh-host-tunnel/parse
 */

const QUICK_TUNNEL = /https:\/\/([a-z0-9-][a-z0-9 \t-]*?\.trycloudflare\.com)/g

/**
 * Extract the first assigned quick-tunnel hostname.
 * @param output - accumulated stdout+stderr text of the child process.
 * @returns the bare hostname (no scheme, no port), or undefined when absent.
 */
export function extractQuickTunnelHost(output: string): string | undefined {
  for (const match of output.matchAll(QUICK_TUNNEL)) {
    const raw = match[1]
    if (raw === undefined) continue
    // Two-stream accumulation can interleave foreign text mid-URL; the class
    // admits blanks/tabs so a split candidate still matches, then strips back
    // to a hostname. The registration endpoint is skipped, never returned.
    const candidate = raw.replace(/[ \t]+/g, '')
    if (candidate !== 'api.trycloudflare.com') return candidate
  }
  return undefined
}
