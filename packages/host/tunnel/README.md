# @deepseek-ai/dsh-host-tunnel

English | [中文](README.zh.md)

Remote-access tunnel orchestrator (function plugin). The `backend` config discriminant selects one of two backends, and the established tunnel is published once as `ctx.tunnel` (`{backend, host, url, target}`) — the same facts shape both ways. The `cloudflared` member (`{binary, startupTimeoutMs, printUrl}`, with `binary` defaulting to `cloudflared`, `startupTimeoutMs` to 30 s, and `printUrl` to on): injects `webServer`, spawns `cloudflared tunnel --url http://127.0.0.1:<port> --no-autoupdate` outbound through `node:child_process` — the host's own infrastructure process, not the model-facing subprocess capability — and races the public hostname out of the child's combined output against a spawn failure (missing binary), an early exit, and the startup timeout. Output is re-probed on every chunk, so a URL split across pipe writes still matches; the client's own registration endpoint `api.trycloudflare.com` is skipped, never returned. The first established hostname becomes `ctx.tunnel` (`{backend, host, url, target}`): `host` is the bare port-less hostname (the edge serves 443), `url` is `https://<host>`, and `target` is the local origin, with a `0.0.0.0` bind forwarded as `127.0.0.1`. Any race loss rejects the plugin's fiber — a composition mounting this row has declared it wants the tunnel. The hostname is port-less, so a `trustedHosts` entry built from it matches any port. The `dsh tunnel: <url>` line prints with the web-app settle discipline — after the Loader tree settles, and never when the webServer row is already gone or the boot failed; the print is this plugin's product surface. After establishment the URL dies with the process and is not respawned: the fence sampled this host at composition time, and a restart would mint an unreachable new one; the child's death logs an error, and remote access is down until dsh restarts. Teardown SIGTERMs the child and escalates to SIGKILL after a 5 s grace.

The `frpc` member (`{publicHost, probeTimeoutMs, printUrl}`) targets a deployment that already runs its own frp — frpc connected to frps, one TCP proxy forwarding a public port to this machine's webServer port. The plugin never spawns frpc (a second client would collide with the live one on the public port); it canonicalizes `publicHost` as a bare `host[:port]` authority — anything a WHATWG parse would silently rewrite is refused as a typo, mirroring the connection fence's authority rules — and probes it with one TCP connect (`probeTimeoutMs`, default 5 s) so a dead authority fails the boot instead of announcing a dead URL. Facts carry `host` as the canonical authority and `url` as `http://<authority>`; an omitted `backend` defaults to `cloudflared` for hand-built trees.

Compose it with the connection row's `trustedHosts` (see `examples/web-tunnel/cordis.yml` for cloudflared, `examples/web-tunnel/frp.cordis.yml` for frpc): the row restates with `inject: [webRuntime, tunnel]`, so Loader resolves its expression only after the tunnel facts exist, and `[...ctx.webRuntime.trustedHosts, ctx.tunnel.host]` is how the per-boot random hostname joins the fence. A packaged (non-source) install must first add the plugin to the profile — `dsh plugin --profile web add @deepseek-ai/dsh-host-tunnel`; a source checkout already resolves it.

## Model Experience

None, as the package is a network-path orchestrator around the web server; nothing here reaches a model request.

#### KV Cache effect

None; this package neither assembles nor sends a provider request.

## Known Limitations and Deferred Work

- **URL is the credential** — neither backend carries authentication; a leaked printed URL drives this machine's agent, shell tools included. Privileged methods stay pinned to loopback, so the settings/credentials plane is not reachable through the tunnel.
- **cloudflared hostname is random per boot** — bookmarks break on restart; a stable authority needs a named tunnel (account-bound, out of scope) or the frpc backend (own server, fixed authority).
- **frpc rides plain HTTP** — frps forwards raw TCP; without a TLS-terminating proxy in front, session content crosses the public internet unencrypted.
- **frpc is point-in-time verified** — the authority is probed once at boot; an frp that dies later is not monitored, and remote access stays down until dsh restarts.
- **No respawn after child death** — remote access is down until dsh restarts; structural, from the fence's composition-time sampling.
- **cloudflared depends on Cloudflare** — the quick tunnel rides Cloudflare's edge and its terms of service; availability is theirs.
