/**
 * cloudflared backend: spawn `cloudflared tunnel --url <target>` outbound,
 * race the quick-tunnel host out of its output against early exit, spawn
 * failure, and a startup timeout, and clean the child up on dispose.
 * @module @deepseek-ai/dsh-host-tunnel/cloudflared
 */

import { spawn, type ChildProcess } from 'node:child_process'
import type { Context } from '@deepseek-ai/cordis'
import type { CloudflaredConfig, TunnelFacts } from './types.ts'
import { extractQuickTunnelHost } from './parse.ts'

/** Bound on the child output kept for diagnostics (rolling tail). */
const MAX_OUTPUT_BYTES = 64 * 1024

/** Grace period from SIGTERM to SIGKILL on teardown, in ms. */
const KILL_GRACE_MS = 5_000

/**
 * Establish a cloudflared quick tunnel for `target`.
 * @param ctx - plugin context (registers the child-cleanup effect, logs post-death).
 * @param config - cloudflared backend config (schema defaults may be absent on direct calls).
 * @param target - local origin cloudflared forwards to.
 * @returns the established tunnel facts.
 * @throws on missing binary, early exit, or startup timeout — fail-loud.
 */
export async function establishCloudflared(
  ctx: Context, config: CloudflaredConfig, target: string,
): Promise<TunnelFacts> {
  const binary = config.binary ?? 'cloudflared'
  const startupTimeoutMs = config.startupTimeoutMs ?? 30_000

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

  return { backend: 'cloudflared', host, url: `https://${host}`, target }
}
