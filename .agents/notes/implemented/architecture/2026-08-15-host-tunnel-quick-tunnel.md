# Agent Note: Remote web access dials a cloudflared quick tunnel into the trust fence

Status: implemented

English | [中文](2026-08-15-host-tunnel-quick-tunnel.zh.md)

## Problem

`dsh --profile web` is reachable only on the network the machine sits on: the `/api` trust fence admits loopback plus the authorities a deployment declares, and serving beyond that network means an inbound port most deployments cannot grant. A cloudflared quick tunnel removes the inbound requirement — the machine dials out and receives a public `*.trycloudflare.com` hostname — but that hostname is minted seconds after the client process starts and changes on every boot. Manual configuration deadlocks with it: a startup-resolved flag (`--trusted-host`) names a hostname that does not exist yet, and anything written ahead of the boot names one that no longer resolves.

## Decision

One installable function plugin, `@deepseek-ai/dsh-host-tunnel`, collapses spawn-and-parse into a single failable `apply`: it injects `webServer`, spawns `cloudflared tunnel --url http://127.0.0.1:<port> --no-autoupdate` through `node:child_process` (the host's own infrastructure process, not the model-facing subprocess capability), races the hostname out of the child's output against a spawn failure, an early exit, and a startup timeout — every loss rejects the plugin's fiber, because a composition that mounts the row has declared it wants the tunnel — and on success provides the one-shot `ctx.tunnel` facts (`{backend, host, url, target}`).

The timing gap closes in composition, not in code order: the consumer `connection` row restates with `inject: [webRuntime, tunnel]` and a `trustedHosts` expression that concatenates `ctx.tunnel.host`, so Loader defers resolving the expression until the tunnel facts exist — the same lazy-configuration precedent `webStartup`/`webRuntime` already use. The published hostname is port-less, which the fence's port-less entry form matches on any port.

The URL is the credential (the user's explicit choice): the quick tunnel carries no authentication, so the plugin's only product surface is the `dsh tunnel: <url>` line, printed under the web-app settle discipline — after the Loader tree settles, and never when the webServer row is already gone or the boot failed. After establishment the URL dies with the process and is not respawned: the fence sampled this host at composition time, and a restart would mint a hostname the fence has not admitted; the child's death logs an error, and remote access is down until dsh restarts. Privileged methods keep their loopback pin, so the settings and credential planes are not reachable through the tunnel. Teardown SIGTERMs the child and escalates to SIGKILL after a 5 s grace.

The second union member landed as external frp: a deployment already runs frpc against frps with one TCP proxy forwarding a public port to this machine's webServer port, and the plugin never spawns frpc — a second client would collide with the live one on the public port. It canonicalizes the configured `publicHost` as a bare `host[:port]` authority (WHATWG round-trip rules mirroring the connection fence's, deliberately not imported from the client package) and fails the boot unless one TCP connect to that authority succeeds, so a typo or a dead frp cannot announce a dead URL. The probe is point-in-time: later frp death is not monitored, and the link is plain HTTP because frps forwards raw TCP — TLS termination is the deployment's to front. Backend code splits into `src/cloudflared.ts` and `src/frpc.ts` behind a discriminated `switch` ending in `assertNever`.

Three delivery constraints the gates own, recorded with the decision. A `!!js` expression that begins a YAML flow indicator (the `trustedHosts` concatenation starts with `[`) must be a quoted scalar, because the include dialect registers `!!js` as a scalar-only YAML type; the unquoted form does not parse as one expression. The REAL-composition smoke's fixture names `@deepseek-ai/dsh-client-connection`, so the root build graph must cover it: `tsconfig.host.json` references `packages/client/connection/tsconfig.host.json`, and `verify-cordis-config`'s reference BFS records a `.json` reference's own directory, so a face-split reference counts as a covered leaf and the gate's covered set matches the root build graph. Package test files compile under `tsc -b tsconfig.host.json` (the aggregate includes `packages/*/*/tests/**/*.ts`); vitest does not typecheck, so strict-mode casts and `ctx` guards in the fence spec exist for that aggregate to read.

## Alternatives considered

- **A self-hosted relay plugin** (the harness relaying `/api` to a server the user deploys) — rejected: it carries a server component that must be deployed and reachable, which an installable row cannot assume; the quick tunnel needs only an outbound connection and a binary on PATH.
- **A tunnel provider registry** (Service Definition plus cloudflared and frpc providers) — rejected: no current consumer needs a runtime-chosen or second backend; `backend` stays a config field on one plugin until a real second member lands.
- **Documented manual procedure** (run `cloudflared` yourself, then paste the hostname into configuration) — rejected: the hostname is random per boot and exists only seconds after startup, so no static configuration can admit it through the fence; that deadlock is the problem this plugin exists to break.

## Consequences

- A desktop machine needs zero inbound ports for remote web access; mounting the [`examples/web-tunnel`](../../../../examples/web-tunnel/README.md) overlay is the entire opt-in.
- Privileged methods stay loopback-pinned, so the tunnel cannot reach the settings or credential planes — one layer of isolation less than a relay with its own authentication, paid for by the URL being the credential: anyone holding the printed URL drives this machine's agent, shell tools included.
- A dead tunnel child leaves remote access down until dsh restarts; no respawn exists, because the fence's composition-time sample is the admitted authority.
- The frpc backend (external frp, fixed authority, fail-loud probe, plain HTTP unless TLS-fronted) extends the `backend` union exactly as reserved: the random-per-boot hostname limitation disappears on that member, while the URL-is-the-credential tradeoff stays.
- Coverage: a REAL-composition smoke boots the fixture tree through the Loader with a fake cloudflared binary and asserts the printed URL line plus the fence admitting the tunnel host and rejecting a foreign one; package tests pin the parse rules and the spawn-failure, early-exit, timeout, and post-establishment-death paths.
