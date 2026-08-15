/**
 * Pure extraction of the cloudflared quick-tunnel public host from the
 * child's accumulated output. The caller re-runs this on every output chunk
 * against the full accumulated text, so a URL split across pipe writes still
 * matches once complete. `api.trycloudflare.com` is the client's own
 * registration endpoint and appears in its logs before the assigned host;
 * it is not a tunnel host.
 * @module @deepseek-ai/dsh-host-tunnel/parse
 */

const QUICK_TUNNEL = /https:\/\/(?!\s*api\.\s*)([a-z0-9][a-z0-9\s-]*[a-z0-9]\.trycloudflare\.com)/

/**
 * Extract the first assigned quick-tunnel hostname.
 * @param output - accumulated stdout+stderr text of the child process.
 * @returns the bare hostname (no scheme, no port), or undefined when absent.
 */
export function extractQuickTunnelHost(output: string): string | undefined {
  const match = QUICK_TUNNEL.exec(output)
  return match?.[1]?.replace(/\s+/g, '')
}
