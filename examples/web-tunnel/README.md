# web-tunnel example

English | [中文](README.zh.md)

Opt-in remote access for `dsh --profile web`: mount a patch overlay to publish the machine's local web server under a public URL. Two overlays ship: `cordis.yml` dials a cloudflared quick tunnel (random hostname per boot); `frp.cordis.yml` resolves an already-running frp mapping (stable authority). Both add the `host-tunnel` plugin and restate the `connection` row so the tunnel's authority joins the `/api` trust fence at composition time.

## Run (cloudflared)

A packaged (non-source) install must first add the plugin to the profile — `dsh plugin --profile web add @deepseek-ai/dsh-host-tunnel`; a source checkout already resolves it.

```sh
cloudflared --version            # binary must be on PATH (or set DSH_TUNNEL_BIN)
dsh --profile web --patch examples/web-tunnel/cordis.yml
# → dsh tunnel: https://<random>.trycloudflare.com
```

The URL is the credential: anyone holding it drives this machine's agent, shell tools included; privileged methods stay loopback-only. The URL changes every boot, and if the tunnel process dies, remote access is down until dsh restarts.

## Run (own frp)

Requires an already-running frp: frpc connected to frps, one TCP proxy forwarding a public port to this machine. `--port` must equal the proxy's local port; the public authority defaults to `DSH_TUNNEL_FRP_HOST ?? '<your-server>:38523'` — edit or export it.

```sh
dsh --profile web --patch examples/web-tunnel/frp.cordis.yml --port 8523
# → dsh tunnel: http://<your-server>:38523
```

The authority is stable across boots and boots fail loudly while it is unreachable. The link is plain HTTP (frps forwards raw TCP): front it with a TLS-terminating proxy for confidentiality.
