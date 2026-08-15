/**
 * @deepseek-ai/dsh-host-tunnel — remote-access tunnel orchestrator. One
 * plugin, two backends selected by the `backend` config discriminant:
 * cloudflared spawns the quick-tunnel client and races its random public
 * host out of the output ([cloudflared.ts](./cloudflared.ts)); frpc turns
 * the deployment's already-running frp mapping into facts and probes it
 * fail-loud ([frpc.ts](./frpc.ts)). Either way the result is published as
 * the one-shot `ctx.tunnel` fact so a composing row can concatenate the host
 * into the /api trust fence before the fence serves. The printed
 * `dsh tunnel:` line is a readiness signal with web-app's settle discipline.
 * Failure is loud: a failed tunnel rejects this plugin's fiber, because a
 * composition that mounts this row has declared it wants the tunnel.
 */

import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import type {} from '@deepseek-ai/cordis-plugin-loader'
import type {} from '@deepseek-ai/dsh-host-webserver'
import { establishCloudflared } from './cloudflared.ts'
import { establishFrpc } from './frpc.ts'
import type { TunnelConfig, TunnelFacts } from './types.ts'

/** Stable Cordis plugin name. */
export const name = 'host-tunnel'

/** Services required before the local tunnel target exists. */
export const inject = ['webServer']

/** Cordis service key for the published tunnel facts. */
export const TUNNEL_SERVICE = 'tunnel'

export type { CloudflaredConfig, FrpcConfig, TunnelBackend, TunnelConfig, TunnelFacts } from './types.ts'

export const Config: z<TunnelConfig> = z.union([
  z.object({
    backend: z.const('cloudflared').default('cloudflared'),
    binary: z.string().default('cloudflared'),
    startupTimeoutMs: z.natural().default(30_000),
    printUrl: z.boolean().default(true),
  }),
  z.object({
    backend: z.const('frpc').required(),
    publicHost: z.string().required(),
    probeTimeoutMs: z.natural().default(5_000),
    printUrl: z.boolean().default(true),
  }),
])

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Provided once the tunnel is established; see {@link TunnelFacts}. */
    tunnel: TunnelFacts
  }
}

/** Exhaustiveness guard for the closed backend union. */
function assertNever(value: never, context: string): never {
  throw new Error(`host-tunnel: unknown ${context}: ${JSON.stringify(value)}`)
}

/**
 * Establish the configured tunnel and publish its public host.
 * @param ctx - plugin context carrying the webServer service.
 * @param config - resolved plugin config (schema defaults applied; omitted
 *   backend defaults to cloudflared for hand-built trees).
 * @throws on establishment failure — the fiber fails loud.
 */
export async function apply(ctx: Context, config?: TunnelConfig): Promise<void> {
  const bindHost = ctx.webServer.host === '0.0.0.0' ? '127.0.0.1' : ctx.webServer.host
  const target = `http://${bindHost}:${String(ctx.webServer.port)}`

  // Hand-built trees may omit config entirely; the schema's cloudflared
  // default applies here too.
  const resolved: TunnelConfig = config ?? { backend: 'cloudflared' }
  let facts: TunnelFacts
  switch (resolved.backend) {
    case 'cloudflared':
      facts = await establishCloudflared(ctx, resolved, target)
      break
    case 'frpc':
      facts = await establishFrpc(resolved, target)
      break
    default:
      assertNever(resolved, 'tunnel backend')
  }

  ctx.provide(TUNNEL_SERVICE, facts)
  if (resolved.printUrl ?? true) {
    // Settle discipline from web-app: never announce a URL while sibling rows
    // are still mounting; hand-built trees print at once.
    const print = (): void => { console.log(`dsh tunnel: ${facts.url}`) }
    const settled = ctx.get('loader')?.await()
    if (settled === undefined) print()
    else {
      // Loader reports a failed boot; this row only stays quiet.
      void settled.then(() => { if (ctx.get('webServer') !== undefined) print() }, () => {})
    }
  }
}
