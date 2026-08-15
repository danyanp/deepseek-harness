#!/usr/bin/env node
// Fake cloudflared for the tunnel suites. Ignores its argv (the real client
// gets `tunnel --url <target> --no-autoupdate`), records its pid for teardown
// assertions, and misbehaves per DSH_TUNNEL_FAKE_MODE:
//   normal     — print the quick-tunnel banner, stay alive
//   early      — exit(7) before printing anything
//   silent     — print nothing, stay alive
//   dies-after — print the banner, then exit(0) after 30 ms
import { writeFileSync } from 'node:fs'

const mode = process.env.DSH_TUNNEL_FAKE_MODE ?? 'normal'
if (process.env.DSH_TUNNEL_FAKE_PIDFILE !== undefined) {
  writeFileSync(process.env.DSH_TUNNEL_FAKE_PIDFILE, String(process.pid), 'utf8')
}
if (mode === 'early') process.exit(7)
const BANNER = '2026-08-15T00:00:00Z INF |  https://fixture-host-7f3k.trycloudflare.com |\n'
if (mode === 'normal' || mode === 'dies-after') process.stderr.write(BANNER)
if (mode === 'dies-after') setTimeout(() => process.exit(0), 30)
setInterval(() => {}, 60_000)
