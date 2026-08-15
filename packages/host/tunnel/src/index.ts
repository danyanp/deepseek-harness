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
import type {} from '@deepseek-ai/cordis-plugin-loader'
import type {} from '@deepseek-ai/dsh-host-webserver'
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

  const child: ChildProcess = spawn(binary, ['tunnel', '--url', target, '--no-autoupdate'], {
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let output = ''
  let exited = false
  let stopping = false
  const onChunk = (chunk: Buffer): void => {
    output = (output + chunk.toString('utf8')).slice(-MAX_OUTPUT_BYTES)
  }
  child.stdout?.on('data', onChunk)
  child.stderr?.on('data', onChunk)
  child.once('exit', () => { exited = true })

  // Registered before the race: a rejected apply must still clean the child
  // (fiber rollback runs effects), and dispose must reach quiescence.
  const stop = (): Promise<void> => new Promise<void>((resolve) => {
    stopping = true
    if (exited) { resolve(); return }
    child.once('exit', () => { resolve() })
    child.kill('SIGTERM')
    const escalate = setTimeout(() => { child.kill('SIGKILL') }, KILL_GRACE_MS)
    child.once('exit', () => { clearTimeout(escalate) })
    // SIGKILL guarantees exit on every supported platform; the first exit
    // listener resolves. No path leaves this promise pending.
  })
  ctx.effect(() => () => { void stop() }, 'host-tunnel: cloudflared child')

  let timer: NodeJS.Timeout | undefined
  let onExit: ((code: number | null) => void) | undefined
  let onError: ((err: Error) => void) | undefined
  const host = await new Promise<string>((resolve, reject) => {
    onError = (err: Error): void => {
      reject(new Error(`host-tunnel: cannot run ${binary}: ${String(err)}`))
    }
    child.once('error', onError)
    const probe = (): void => {
      const foundLate = extractQuickTunnelHost(output)
      if (foundLate !== undefined) resolve(foundLate)
    }
    child.stdout?.on('data', probe)
    child.stderr?.on('data', probe)
    onExit = (code) => {
      reject(new Error(`host-tunnel: ${binary} exited before a tunnel was established (code ${String(code)}); output tail: ${output.slice(-512)}`))
    }
    child.once('exit', onExit)
    timer = setTimeout(() => {
      reject(new Error(`host-tunnel: no quick-tunnel host within ${String(startupTimeoutMs)}ms from ${binary}; output tail: ${output.slice(-512)}`))
    }, startupTimeoutMs)
  }).finally(() => {
    clearTimeout(timer)
    if (onExit !== undefined) child.off('exit', onExit)
    if (onError !== undefined) child.off('error', onError)
  })
  child.once('exit', (code, _signal) => {
    if (stopping) return
    // Quick-tunnel URLs die with the process, and the fence already sampled
    // this host; a restart would mint an unreachable new one. Loud, no respawn.
    ctx.logger.error(`host-tunnel: cloudflared exited (code ${String(code)}); remote access is down until dsh restarts`)
  })

  const facts: TunnelFacts = { backend: 'cloudflared', host, url: `https://${host}`, target }
  ctx.provide(TUNNEL_SERVICE, facts)
  if (printUrl) {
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
