/**
 * Package-owned invariant companion for `@deepseek-ai/dsh-host-tunnel`.
 * @module @deepseek-ai/dsh-host-tunnel/invariant
 */

/* jscpd:ignore-start */
import type { Context } from '@deepseek-ai/cordis'
import type { InvariantInstaller } from '@deepseek-ai/dsh-invariants'

const PACKAGE_NAME = '@deepseek-ai/dsh-host-tunnel'

/** Cordis companion plugin name. */
export const name = 'host-tunnel-invariant'
/** Service required before the companion can reserve package ownership. */
export const inject = ['invariants']

/**
 * No runtime invariant: the plugin owns one subprocess and one provided
 * startup fact, both process-local; teardown symmetry is asserted by the
 * package suites (pidfile kill check) and the REAL-composition smoke.
 */
const install: InvariantInstaller = () => {}

/**
 * Register this package's invariant companion.
 * @param ctx - Cordis context carrying the invariant service.
 * @returns the installed registration's disposer after setup succeeds.
 */
export const apply = (ctx: Context): Promise<() => void> =>
  Promise.resolve(ctx.invariants.register(PACKAGE_NAME, install))
/* jscpd:ignore-end */
