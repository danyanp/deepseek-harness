/**
 * Type-only contracts for the tunnel plugin: the backend config union and the
 * published facts. No runtime code lives here.
 * @module @deepseek-ai/dsh-host-tunnel/types
 */

/** cloudflared quick-tunnel backend: the plugin spawns the client itself. */
export interface CloudflaredConfig {
  backend: 'cloudflared'
  /** Executable to spawn; resolved from PATH by default. */
  binary?: string
  /** Establishment deadline in ms. Default 30 s. */
  startupTimeoutMs?: number
  /** Whether to print the `dsh tunnel:` URL line. Default true. */
  printUrl?: boolean
}

/**
 * frp backend: the deployment already runs its own frp (frpc → frps TCP
 * proxy forwarding a public port to this machine); the plugin only resolves
 * the configured public authority into facts and probes it fail-loud.
 */
export interface FrpcConfig {
  backend: 'frpc'
  /** Public authority browsers use: bare `host` or `host:port`. */
  publicHost: string
  /** TCP connect deadline for the authority probe in ms. Default 5 s. */
  probeTimeoutMs?: number
  /** Whether to print the `dsh tunnel:` URL line. Default true. */
  printUrl?: boolean
}

/** Discriminated backend union; `backend` picks the member. */
export type TunnelConfig = CloudflaredConfig | FrpcConfig

/** Backend discriminant values. */
export type TunnelBackend = TunnelConfig['backend']

/** Startup facts about one established tunnel. */
export interface TunnelFacts {
  /** The backend that produced this tunnel. */
  backend: TunnelBackend
  /**
   * Public authority for the /api trust fence: bare hostname when the backend
   * serves the default port (cloudflared's edge serves 443), `host:port`
   * when the backend names one (frp's forwarded port).
   */
  host: string
  /** Full public URL for humans. */
  url: string
  /** Local origin the public side forwards to (`http://<bind-host>:<port>`). */
  target: string
}
