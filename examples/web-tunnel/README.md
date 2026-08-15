# web-tunnel example

English | [中文](README.zh.md)

Opt-in remote access for `dsh --profile web`: mount this patch overlay to dial a cloudflared quick tunnel over the machine's local web server and print its public URL. The overlay adds the `host-tunnel` plugin and restates the `connection` row so the tunnel's per-boot random hostname joins the `/api` trust fence at composition time.

## Run

```sh
cloudflared --version            # binary must be on PATH (or set DSH_TUNNEL_BIN)
dsh --profile web --patch examples/web-tunnel/cordis.yml
# → dsh tunnel: https://<random>.trycloudflare.com
```

The URL is the credential: anyone holding it drives this machine's agent, shell tools included; privileged methods stay loopback-only. The URL changes every boot, and if the tunnel process dies, remote access is down until dsh restarts.
