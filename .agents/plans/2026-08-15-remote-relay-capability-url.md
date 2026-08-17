# Remote Relay + Capability URL Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replicate zcode's Remote Control for dsh as ONE deepseek-harness plugin package: `@deepseek-ai/dsh-api-relay`, where a time-limited capability URL (`sid` + HMAC `hash` + `t`) grants browser access to the local `--profile web` UI through an outbound-only tunnel — no inbound ports on the desktop.

**Architecture:** One new package in the `api` group with two plugin entries. The root entry (`src/index.ts`) is the **relay** — run on any publicly reachable host via a one-line `cordis.yml`; it mounts on `webServer` and owns `/s/:sid` (capability entry: validate `hash`/`t`, set a signed cookie), `/api` HTTP tunneling, the two events WebSocket tunnels, the SPA fallback tunnel, and the desktop `/uplink` WebSocket. The `./link` entry (`src/link.ts`) is the **desktop plugin** — composed into the web profile with `--patch`; it mints the capability URL, dials the relay's `/uplink` outbound, and re-issues every tunneled request against `http://127.0.0.1:<webServer.port>` with browser-marker headers stripped — so the existing `/api` trust fence in `packages/client/connection` sees pure loopback traffic and needs **zero changes**. Shared modules (capability signing, wire protocol, loopback re-issue) live in the same package; the two entries share the wire version constant and evolve together (the reason this is one package, per the capability-seam split rule).

**Tech Stack:** TypeScript (strict, ESM, `.ts` import specifiers), vendored Cordis plugin API, `ws` for WebSockets, `node:crypto` HMAC, `fetch`/`ReadableStream` for loopback re-issue, vitest, schemastery config.

## Global Constraints

- Node `^22.19 || >=24`, pnpm workspaces. The new package: `@deepseek-ai/dsh-api-relay`, version `0.1.0-rc.5` (match root `package.json`), `"type": "module"`, `private: true`, `main: "lib/index.js"`, `types: "lib/types/index.d.ts"`, `exports` with `.`/`./link`/`./invariant`/`./src/*`/`./package.json` faces, `files` exactly `["lib/index.js", "lib/link.js", "lib/invariant.js", "lib/types/**/*.d.ts"]`, `@deepseek-ai/cordis` in BOTH `peerDependencies` and `devDependencies`, `@deepseek-ai/dsh-host-webserver` + `@deepseek-ai/dsh-invariants` in peers (mirrored in devDependencies), `@deepseek-ai/schemastery` in `dependencies`, `ws` in `dependencies` (copy `packages/host/webserver/package.json` and adjust).
- The `./link` second-entry pattern follows `@deepseek-ai/dsh-web-app` (its `/startup` entry). After scaffolding, run `pnpm run build` and verify `lib/link.js` is emitted; if the root tsdown glob does not pick the entry up, add a per-package `tsdown.config.ts` mirroring `packages/client/connection/tsdown.config.ts`. `pnpm run constraints` validates the `exports`/`files` consistency.
- Package invariants: `src/invariant.ts` registers the package name with an `InvariantInstaller` — copy the shape from `packages/host/webserver/src/invariant.ts`.
- Source plane: in-package relative imports use explicit `.ts` specifiers; workspace imports use package names. `strict: true` must pass with `noImplicitAny`/`exactOptionalPropertyTypes`/`noUncheckedIndexedAccess`.
- Wire unions switch on a discriminant `type` tag and end in a `default` throw (wire boundary — unknown future types must fail); every frame parses through one validation function that throws on unknown shapes (runtime validation is required at wire boundaries per repo policy).
- Registrations are effects: routes and sockets go through `ctx.effect(...)` disposers; teardown closes tracked sockets and awaits pumps (follow `packages/client/connection/src/websocket-downlink.ts` `close()` shape).
- Tests at package level under `tests/`, named `*.spec.ts`. REAL-composition requirement: the assembled path gets a keyless Loader-booted smoke through `examples/` (Task 6), not only hand-mounted contexts.
- Docs: the README (one EN+ZH pair, documenting BOTH entries) ends with `## Model Experience` (use the audited `None, as …` sentence + `#### KV Cache effect` paragraph, like `packages/host/webserver/README.md`) and `## Known Limitations and Deferred Work`. Run `pnpm run verify-translation-pairing --write packages/api/relay/README.md` to record the pair.
- Non-trivial change ships an Agent Note in the same PR: `.agents/notes/implemented/architecture/2026-08-15-remote-relay-capability-url.md` (+ `.zh.md` + `.i18n.yaml`), status `implemented`, following `.agents/notes/implemented/architecture/2026-08-13-session-content-search-opt-in.md`.
- Register the package: add `{ "path": "./packages/api/relay/tsconfig.json" }` to `tsconfig.host.json` `references`; add a row to `packages/api/README.md` group table. The example declares `@deepseek-ai/dsh-api-relay` in `examples/package.json` and root `tsconfig.json` references.
- Commit format: `feat: <desc>` / `test: <desc>` / `docs: <desc>`; no attribution footer.
- Run gates from repo root. Per-task commands use `pnpm vitest run <path>` (focused) — never the full suite; CI owns exhaustive coverage.

---

### Task 1: Scaffold `dsh-api-relay` + capability URL module

**Files:**
- Create: `packages/api/relay/package.json`, `packages/api/relay/tsconfig.json`, `packages/api/relay/src/invariant.ts`, `packages/api/relay/src/capability.ts`, `packages/api/relay/tests/capability.spec.ts`
- Modify: `tsconfig.host.json` (add reference), `packages/api/README.md` (add group-table row)

**Interfaces:**
- Produces (consumed by Tasks 3, 5, 7):
  - `signCapability(secret: string, sid: string, issuedAtMs: number): string` — base64url HMAC tag
  - `verifyCapability(secret: string, sid: string, hash: string, issuedAtMs: number, nowMs: number, redeemWindowMs: number): boolean`
  - `newSid(): string` — 128-bit base64url random id
  - `mintCapabilityUrl(secret: string, sid: string, publicBase: string, nowMs: number): string` — pure URL builder (lives here because BOTH entries mint: the relay for tests/ops, the link for its printed URL)
  - `SESSION_COOKIE = 'dsh_relay_session'`, `signSession(secret, sid, expiresAtMs): string`, `verifySession(secret, cookieValue, nowMs): { sid: string } | undefined`

- [ ] **Step 1: Scaffold package files**

`packages/api/relay/package.json`:

```json
{
  "name": "@deepseek-ai/dsh-api-relay",
  "description": "Remote-access relay: capability-URL entry, /api and WebSocket tunneling over a desktop outbound uplink (root entry = relay, ./link entry = desktop link)",
  "version": "0.1.0-rc.5",
  "publishConfig": { "access": "public" },
  "repository": { "type": "git", "url": "git+https://github.com/deepseek-ai/deepseek-harness.git", "directory": "packages/api/relay" },
  "type": "module",
  "main": "lib/index.js",
  "types": "lib/types/index.d.ts",
  "exports": {
    ".": { "types": "./lib/types/index.d.ts", "default": "./lib/index.js" },
    "./link": { "types": "./lib/types/link.d.ts", "default": "./lib/link.js" },
    "./invariant": { "types": "./lib/types/invariant.d.ts", "default": "./lib/invariant.js" },
    "./src/*": "./src/*",
    "./package.json": "./package.json"
  },
  "files": ["lib/index.js", "lib/link.js", "lib/invariant.js", "lib/types/**/*.d.ts"],
  "license": "MIT",
  "peerDependencies": {
    "@deepseek-ai/cordis": "workspace:^",
    "@deepseek-ai/dsh-host-webserver": "workspace:^",
    "@deepseek-ai/dsh-invariants": "workspace:^"
  },
  "dependencies": {
    "@deepseek-ai/schemastery": "workspace:^",
    "ws": "^8.21.0"
  },
  "devDependencies": {
    "@deepseek-ai/cordis": "workspace:^",
    "@deepseek-ai/dsh-host-webserver": "workspace:^",
    "@deepseek-ai/dsh-invariants": "workspace:^",
    "@types/ws": "^8.18.1"
  }
}
```

`packages/api/relay/tsconfig.json` — same shape as `packages/host/webserver/tsconfig.json`, references to `../../../vendor/cordis`, `../../../vendor/schemastery`, `../../host/webserver`, `../../runtime-diagnostics/invariants`.

`packages/api/relay/src/invariant.ts` — copy `packages/host/webserver/src/invariant.ts` verbatim, change `PACKAGE_NAME` to `'@deepseek-ai/dsh-api-relay'` and `name` to `'api-relay-invariant'`. The webServer dispose-probe invariant covers our routes too (they register on the same service).

Register in `tsconfig.host.json` `references` (after the `./packages/api/remotes/tsconfig.host.json` line): `{ "path": "./packages/api/relay/tsconfig.json" }`. Add to `packages/api/README.md` group table: `| [`relay/`](relay/README.md) | Remote-access relay: capability URL entry and /api tunneling over a desktop uplink; `./link` entry is the desktop dialer | Product — experimental |` (match the table's existing columns).

Run `pnpm install`, then `pnpm run build` and confirm `packages/api/relay/lib/link.js` will be emitted once `src/link.ts` exists (Task 5); if the glob misses it then, add the per-package `tsdown.config.ts` (Global Constraints).

- [ ] **Step 2: Write the failing capability tests**

`packages/api/relay/tests/capability.spec.ts`:

```ts
/** Capability-URL and session-cookie signing behavior (HMAC, TTL, canonical inputs). */

import { createHmac } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  mintCapabilityUrl, newSid, SESSION_COOKIE, signCapability, signSession, verifyCapability, verifySession,
} from '../src/capability.ts'

const SECRET = 'test-secret'

describe('capability URL', () => {
  it('round-trips a freshly signed capability', () => {
    const sid = newSid()
    const t = 1_786_528_154_810
    expect(verifyCapability(SECRET, sid, signCapability(SECRET, sid, t), t, t, 60_000)).toBe(true)
  })

  it('rejects a wrong sid, wrong secret, or tampered timestamp', () => {
    const sid = newSid()
    const hash = signCapability(SECRET, sid, 1000)
    expect(verifyCapability(SECRET, newSid(), hash, 1000, 1000, 60_000)).toBe(false)
    expect(verifyCapability('other', sid, hash, 1000, 1000, 60_000)).toBe(false)
    expect(verifyCapability(SECRET, sid, hash, 1001, 1001, 60_000)).toBe(false)
  })

  it('refuses redemption outside the window and non-numeric inputs', () => {
    const sid = newSid()
    const hash = signCapability(SECRET, sid, 1000)
    expect(verifyCapability(SECRET, sid, hash, 1000, 1000 + 60_000, 60_000)).toBe(false)
    expect(verifyCapability(SECRET, sid, hash, 1000, 999, 60_000)).toBe(false)
    expect(verifyCapability(SECRET, sid, hash, Number.NaN, 1000, 60_000)).toBe(false)
  })

  it('tags bind sid and t in a fixed order (signature is a function of both)', () => {
    const sid = newSid()
    // A tag signed for (sid, 2000) must not validate as (sid, 3000).
    expect(verifyCapability(SECRET, sid, signCapability(SECRET, sid, 2000), 3000, 3000, 60_000)).toBe(false)
  })

  it('newSid produces 22-char base64url ids with negligible collision shape', () => {
    const seen = new Set(Array.from({ length: 1000 }, () => newSid()))
    expect(seen.size).toBe(1000)
    for (const sid of seen) expect(sid).toMatch(/^[A-Za-z0-9_-]{22}$/)
  })

  it('mintCapabilityUrl builds the canonical URL (trailing slash stripped, hash encoded, t as string)', () => {
    const sid = newSid()
    const url = mintCapabilityUrl(SECRET, sid, 'https://relay.example.com/', 1_786_528_154_810)
    const parsed = new URL(url)
    expect(parsed.origin).toBe('https://relay.example.com')
    expect(parsed.pathname).toBe(`/s/${sid}`)
    expect(parsed.searchParams.get('t')).toBe('1786528154810')
    expect(parsed.searchParams.get('hash')).toBe(signCapability(SECRET, sid, 1_786_528_154_810))
  })
})

describe('relay session cookie', () => {
  it('round-trips and later expires', () => {
    const sid = newSid()
    const cookie = signSession(SECRET, sid, 5000)
    expect(verifySession(SECRET, cookie, 4999)).toEqual({ sid })
    expect(verifySession(SECRET, cookie, 5001)).toBeUndefined()
  })

  it('refuses foreign secrets and garbage cookie values', () => {
    const cookie = signSession(SECRET, newSid(), 5000)
    expect(verifySession('other', cookie, 0)).toBeUndefined()
    expect(verifySession(SECRET, 'garbage', 0)).toBeUndefined()
    expect(verifySession(SECRET, '', 0)).toBeUndefined()
  })

  it('binds the expiry into the tag (re-signing cannot extend an old cookie)', () => {
    const sid = newSid()
    expect(verifySession(SECRET, signSession(SECRET, sid, 9000), 8000)).toEqual({ sid })
    expect(verifySession(SECRET, signSession(SECRET, sid, 5000), 8000)).toBeUndefined()
  })

  it('exposes the stable cookie name', () => {
    expect(SESSION_COOKIE).toBe('dsh_relay_session')
  })

  it('does not use an unkeyed digest (HMAC-SHA256 with the secret in the key)', () => {
    const sid = newSid()
    const manual = createHmac('sha256', SECRET).update(`${sid}.1000`).digest('base64url').slice(0, 22)
    expect(signCapability(SECRET, sid, 1000)).toBe(manual)
  })
})
```

- [ ] **Step 3: Run tests to verify they fail**

Run: `pnpm vitest run packages/api/relay/tests/capability.spec.ts`
Expected: FAIL — `Cannot find module '../src/capability.ts'`.

- [ ] **Step 4: Implement `src/capability.ts`**

```ts
/**
 * Capability-URL and session-cookie credentials for the remote relay. Both are
 * HMAC-SHA256 tags over canonical `sid`/timestamp inputs under the relay's
 * `secret`; nothing here stores state — verification is a pure recomputation.
 * The capability tag is 22 base64url characters (128 bits), the full HMAC
 * truncated, matching the unguessable-id requirement of a URL-is-the-credential
 * scheme: guessing is 2^-128 per attempt, and the redeem window bounds replay.
 * Shared by both package entries: the relay redeems these values, the desktop
 * link mints the URL it prints.
 * @module @deepseek-ai/dsh-api-relay/capability
 */

import { createHmac, randomBytes } from 'node:crypto'

/** Cookie carrying the redeemed relay session. */
export const SESSION_COOKIE = 'dsh_relay_session'

/** Capability-entry path prefix the URL builder owns. */
export const S_PATH = '/s/'

/** Tag length in base64url characters (128 bits of HMAC-SHA256). */
const TAG_CHARS = 22

/** Unpadded base64url tag of `payload` keyed by `secret`, truncated to {@link TAG_CHARS}. */
function tag(secret: string, payload: string): string {
  return createHmac('sha256', secret).update(payload).digest('base64url').slice(0, TAG_CHARS)
}

/** Fresh 128-bit unguessable session id. */
export function newSid(): string {
  return randomBytes(16).toString('base64url')
}

/**
 * Sign one capability: the tag binds `sid` and its issue time together, so a
 * captured tag cannot be replayed against a different timestamp.
 * @param secret - relay signing secret.
 * @param sid - capability id.
 * @param issuedAtMs - issue time in epoch milliseconds.
 * @returns the `hash` query parameter for the capability URL.
 */
export function signCapability(secret: string, sid: string, issuedAtMs: number): string {
  return tag(secret, `${sid}.${issuedAtMs}`)
}

/**
 * Verify one capability redemption.
 * @param secret - relay signing secret.
 * @param sid - capability id from the path.
 * @param hash - `hash` query parameter, verbatim.
 * @param issuedAtMs - `t` query parameter.
 * @param nowMs - verification time in epoch milliseconds.
 * @param redeemWindowMs - how long after issuance redemption stays valid.
 * @returns true when the tag recomputes and redemption is inside the window.
 */
export function verifyCapability(
  secret: string, sid: string, hash: string, issuedAtMs: number, nowMs: number, redeemWindowMs: number,
): boolean {
  if (!Number.isFinite(issuedAtMs)) return false
  if (issuedAtMs > nowMs || nowMs - issuedAtMs > redeemWindowMs) return false
  // Constant-time compare over equal-length strings; length mismatch is public (22 chars).
  return timingSafeEqualString(signCapability(secret, sid, issuedAtMs), hash)
}

/**
 * Build the capability URL the desktop prints or encodes as a QR code.
 * @param secret - relay signing secret.
 * @param sid - fresh capability id.
 * @param publicBase - origin the browser will reach (`https://relay.example.com`).
 * @param nowMs - issuance time in epoch milliseconds.
 * @returns the full capability URL.
 */
export function mintCapabilityUrl(secret: string, sid: string, publicBase: string, nowMs: number): string {
  const t = String(nowMs)
  const hash = encodeURIComponent(signCapability(secret, sid, nowMs))
  return `${publicBase.replace(/\/+$/, '')}${S_PATH}${sid}?hash=${hash}&t=${t}`
}

/**
 * Mint the cookie value for a redeemed capability session.
 * @param secret - relay signing secret.
 * @param sid - capability id the URL named.
 * @param expiresAtMs - session expiry in epoch milliseconds.
 * @returns opaque cookie value binding sid and expiry.
 */
export function signSession(secret: string, sid: string, expiresAtMs: number): string {
  return `${sid}.${expiresAtMs}.${tag(secret, `session.${sid}.${expiresAtMs}`)}`
}

/**
 * Verify a relay session cookie.
 * @param secret - relay signing secret.
 * @param cookieValue - cookie value, verbatim (may be attacker-controlled).
 * @param nowMs - verification time in epoch milliseconds.
 * @returns the bound sid, or undefined for any unparsable/stale/forged value.
 */
export function verifySession(secret: string, cookieValue: string, nowMs: number): { sid: string } | undefined {
  const match = /^([A-Za-z0-9_-]{22})\.(\d+)\.([A-Za-z0-9_-]{22})$/.exec(cookieValue)
  if (match === null) return undefined
  const sid = match[1] as string
  const expiresAtMs = Number(match[2])
  if (!Number.isSafeInteger(expiresAtMs) || nowMs >= expiresAtMs) return undefined
  return timingSafeEqualString(signSession(secret, sid, expiresAtMs), cookieValue) ? { sid } : undefined
}

/** Constant-time equality for same-charset strings; unequal length cannot match. */
function timingSafeEqualString(expected: string, actual: string): boolean {
  const a = Buffer.from(expected)
  const b = Buffer.from(actual)
  return a.length === b.length && a.timingSafeEqual(b)
}
```

- [ ] **Step 5: Run tests to verify they pass, then commit**

Run: `pnpm vitest run packages/api/relay/tests/capability.spec.ts`
Expected: PASS (all 12).

```bash
git add packages/api/relay packages/api/README.md tsconfig.host.json pnpm-lock.yaml
git commit -m "feat(api): relay capability-URL and session-cookie credentials"
```

---

### Task 2: Wire protocol frames

**Files:**
- Create: `packages/api/relay/src/wire.ts`, `packages/api/relay/tests/wire.spec.ts`

**Interfaces:**
- Consumes: nothing (leaf module).
- Produces (used by Tasks 3, 5): discriminated union `UplinkFrame` / `RelayFrame`, and:
  - `encodeFrame(frame: UplinkFrame | RelayFrame): string`
  - `decodeUplinkFrame(raw: string): UplinkFrame` (throws `WireError` on malformed)
  - `decodeRelayFrame(raw: string): RelayFrame` (throws `WireError` on malformed)
  - `UPLINK_VERSION = 1`, `WireError extends Error` with `code: 'wire/invalid-frame'`

- [ ] **Step 1: Write the failing wire tests**

`packages/api/relay/tests/wire.spec.ts`:

```ts
/** Wire-frame validation: both directions, every frame kind, malformed inputs. */

import { describe, expect, it } from 'vitest'
import { decodeRelayFrame, decodeUplinkFrame, encodeFrame, WireError } from '../src/wire.ts'

const base64url = /^[A-Za-z0-9_-]*$/

describe('decodeUplinkFrame', () => {
  it('accepts each uplink frame kind with its exact field set', () => {
    const frames = [
      { type: 'register', linkVersion: 1 },
      { type: 'response', requestId: 'r1', status: 200, headers: { 'content-type': 'text/html' } },
      { type: 'response-chunk', requestId: 'r1', chunk: 'aGk', last: true },
    ] as const
    for (const frame of frames) {
      expect(decodeUplinkFrame(encodeFrame(frame))).toEqual(frame)
    }
  })

  it('refuses malformed JSON, non-objects, unknown types, and wrong-typed fields', () => {
    for (const raw of [
      'not json', 'null', '42', '"str"', '[]',
      JSON.stringify({ type: 'nope' }),
      JSON.stringify({ type: 'response' }),
      JSON.stringify({ type: 'response', requestId: 7, status: 200, headers: {} }),
      JSON.stringify({ type: 'response', requestId: 'r', status: '200', headers: {} }),
      JSON.stringify({ type: 'response-chunk', requestId: 'r', chunk: 3, last: true }),
      JSON.stringify({ type: 'register', linkVersion: '1' }),
    ]) {
      expect(() => { decodeUplinkFrame(raw) }).toThrow(WireError)
    }
  })

  it('refuses non-base64url chunk payloads (binary must arrive as base64url, never raw)', () => {
    const raw = JSON.stringify({ type: 'response-chunk', requestId: 'r', chunk: 'not+base64/url!!', last: true })
    expect(() => { decodeUplinkFrame(raw) }).toThrow(WireError)
  })

  it('accepts base64url chunk payloads', () => {
    const frame = { type: 'response-chunk', requestId: 'r', chunk: 'aGk-_0', last: false } as const
    expect(decodeUplinkFrame(encodeFrame(frame))).toEqual(frame)
    expect(base64url.test('aGk-_0')).toBe(true)
  })
})

describe('decodeRelayFrame', () => {
  it('accepts each relay frame kind with its exact field set', () => {
    const frames = [
      { type: 'registered', relayVersion: 1, publicBase: 'https://relay.example.com' },
      { type: 'request', requestId: 'r1', method: 'GET', path: '/api/session.list', headers: {}, hasBody: false },
      { type: 'request-chunk', requestId: 'r1', chunk: 'aGk', last: true },
      { type: 'conn-open', connId: 'c1', path: '/api/events.mux', headers: {} },
      { type: 'conn-data', connId: 'c1', chunk: 'aGk' },
      { type: 'conn-close', connId: 'c1' },
    ] as const
    for (const frame of frames) {
      expect(decodeRelayFrame(encodeFrame(frame))).toEqual(frame)
    }
  })

  it('refuses cross-direction frames (uplink frames are not relay frames) and malformed ones', () => {
    expect(() => { decodeRelayFrame(JSON.stringify({ type: 'register', linkVersion: 1 })) }).toThrow(WireError)
    expect(() => { decodeRelayFrame('nope') }).toThrow(WireError)
    expect(() => { decodeRelayFrame(JSON.stringify({ type: 'request', requestId: 'r', method: 'GOT', path: '/', headers: {}, hasBody: false })) }).toThrow(WireError)
  })
})
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm vitest run packages/api/relay/tests/wire.spec.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `src/wire.ts`**

```ts
/**
 * Wire protocol between the relay and one desktop uplink: one WebSocket, JSON
 * text frames, chunked bodies. This is a process/wire boundary — every frame
 * is validated here regardless of the TypeScript types on either side, and a
 * malformed frame throws {@link WireError} (the caller closes the socket).
 * `register`/`registered` carry versions so a mismatched pair fails loudly.
 * Shared by both package entries; the version constant is the reason this
 * module exists once for both.
 * @module @deepseek-ai/dsh-api-relay/wire
 */

/** Error thrown when a frame does not parse; the owning socket must close. */
export class WireError extends Error {
  readonly code = 'wire/invalid-frame' as const
  constructor(reason: string) {
    super(`relay wire: ${reason}`)
  }
}

/** Protocol version of {@link UplinkFrame.register}. */
export const UPLINK_VERSION = 1

/** Frames the desktop link sends to the relay. */
export type UplinkFrame =
  | { type: 'register'; linkVersion: number }
  | { type: 'response'; requestId: string; status: number; headers: Record<string, string> }
  | { type: 'response-chunk'; requestId: string; chunk: string; last: boolean }

/** Frames the relay sends to the desktop link. */
export type RelayFrame =
  | { type: 'registered'; relayVersion: number; publicBase: string }
  | { type: 'request'; requestId: string; method: string; path: string; headers: Record<string, string>; hasBody: boolean }
  | { type: 'request-chunk'; requestId: string; chunk: string; last: boolean }
  | { type: 'conn-open'; connId: string; path: string; headers: Record<string, string> }
  | { type: 'conn-data'; connId: string; chunk: string }
  | { type: 'conn-close'; connId: string }

/** Shared frame vocabulary (only for JSDoc; never accept this union on the wire). */
export type AnyFrame = UplinkFrame | RelayFrame

const BASE64URL = /^[A-Za-z0-9_-]*$/
const HTTP_METHOD = /^[A-Z]+$/
const PATH = /^\/[^\s]*$/
const HEADER_NAME = /^[A-Za-z0-9-]+$/

/** Serialize one frame; only called with already-typed values. */
export function encodeFrame(frame: AnyFrame): string {
  return JSON.stringify(frame)
}

/** Parse `raw` and narrow to one known shape. */
function parse(raw: string): Record<string, unknown> {
  let value: unknown
  try {
    value = JSON.parse(raw)
  } catch {
    throw new WireError('frame is not JSON')
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new WireError('frame is not an object')
  }
  return value as Record<string, unknown>
}

function str(frame: Record<string, unknown>, key: string): string {
  const value = frame[key]
  if (typeof value !== 'string') throw new WireError(`${key} is not a string`)
  return value
}

function num(frame: Record<string, unknown>, key: string): number {
  const value = frame[key]
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) throw new WireError(`${key} is not a safe integer`)
  return value
}

function bool(frame: Record<string, unknown>, key: string): boolean {
  const value = frame[key]
  if (typeof value !== 'boolean') throw new WireError(`${key} is not a boolean`)
  return value
}

function headers(frame: Record<string, unknown>, key: string): Record<string, string> {
  const value = frame[key]
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new WireError(`${key} is not a record`)
  }
  const out: Record<string, string> = {}
  for (const [name, entry] of Object.entries(value)) {
    if (typeof entry !== 'string' || !HEADER_NAME.test(name)) throw new WireError(`${key}[${name}] is invalid`)
    out[name] = entry
  }
  return out
}

function chunk(frame: Record<string, unknown>, key: string): string {
  const value = str(frame, key)
  if (!BASE64URL.test(value)) throw new WireError(`${key} is not base64url`)
  return value
}

/** Missing keys are a wire break. */
function assertKeys(frame: Record<string, unknown>, keys: readonly string[]): void {
  for (const key of keys) {
    if (!(key in frame)) throw new WireError(`missing ${key}`)
  }
}

/** Excess keys are a wire break just like missing ones. */
function assertExactKeys(frame: Record<string, unknown>, keys: readonly string[]): void {
  assertKeys(frame, keys)
  for (const key of Object.keys(frame)) {
    if (!keys.includes(key)) throw new WireError(`unexpected ${key}`)
  }
}

/**
 * Decode one desktop→relay frame.
 * @param raw - the WebSocket text message, verbatim.
 * @returns the narrowed frame.
 * @throws {WireError} when the frame is malformed or unknown.
 */
export function decodeUplinkFrame(raw: string): UplinkFrame {
  const frame = parse(raw)
  switch (frame['type']) {
    case 'register':
      assertExactKeys(frame, ['type', 'linkVersion'])
      return { type: 'register', linkVersion: num(frame, 'linkVersion') }
    case 'response':
      assertExactKeys(frame, ['type', 'requestId', 'status', 'headers'])
      return {
        type: 'response', requestId: str(frame, 'requestId'), status: num(frame, 'status'), headers: headers(frame, 'headers'),
      }
    case 'response-chunk': {
      assertExactKeys(frame, ['type', 'requestId', 'chunk', 'last'])
      return { type: 'response-chunk', requestId: str(frame, 'requestId'), chunk: chunk(frame, 'chunk'), last: bool(frame, 'last') }
    }
    default:
      throw new WireError('unknown uplink frame type')
  }
}

/**
 * Decode one relay→desktop frame.
 * @param raw - the WebSocket text message, verbatim.
 * @returns the narrowed frame.
 * @throws {WireError} when the frame is malformed or unknown.
 */
export function decodeRelayFrame(raw: string): RelayFrame {
  const frame = parse(raw)
  switch (frame['type']) {
    case 'registered':
      assertExactKeys(frame, ['type', 'relayVersion', 'publicBase'])
      return { type: 'registered', relayVersion: num(frame, 'relayVersion'), publicBase: str(frame, 'publicBase') }
    case 'request': {
      assertExactKeys(frame, ['type', 'requestId', 'method', 'path', 'headers', 'hasBody'])
      const method = str(frame, 'method')
      const path = str(frame, 'path')
      if (!HTTP_METHOD.test(method)) throw new WireError('method is not an HTTP token')
      if (!PATH.test(path)) throw new WireError('path is not an absolute path')
      return {
        type: 'request', requestId: str(frame, 'requestId'), method, path, headers: headers(frame, 'headers'), hasBody: bool(frame, 'hasBody'),
      }
    }
    case 'request-chunk': {
      assertExactKeys(frame, ['type', 'requestId', 'chunk', 'last'])
      return { type: 'request-chunk', requestId: str(frame, 'requestId'), chunk: chunk(frame, 'chunk'), last: bool(frame, 'last') }
    }
    case 'conn-open': {
      assertExactKeys(frame, ['type', 'connId', 'path', 'headers'])
      const path = str(frame, 'path')
      if (!PATH.test(path)) throw new WireError('path is not an absolute path')
      return { type: 'conn-open', connId: str(frame, 'connId'), path, headers: headers(frame, 'headers') }
    }
    case 'conn-data':
      assertExactKeys(frame, ['type', 'connId', 'chunk'])
      return { type: 'conn-data', connId: str(frame, 'connId'), chunk: chunk(frame, 'chunk') }
    case 'conn-close':
      assertExactKeys(frame, ['type', 'connId'])
      return { type: 'conn-close', connId: str(frame, 'connId') }
    default:
      throw new WireError('unknown relay frame type')
  }
}
```

Note: both decoders end in a `default` throw rather than `assertNever` — the correct merge-closed form for a wire boundary (unknown future types must fail, not fall through).

- [ ] **Step 4: Run tests to verify they pass, then commit**

Run: `pnpm vitest run packages/api/relay/tests/wire.spec.ts`
Expected: PASS.

```bash
git add packages/api/relay/src/wire.ts packages/api/relay/tests/wire.spec.ts
git commit -m "feat(api): relay uplink wire protocol with strict frame validation"
```

---

### Task 3: Relay plugin entry — capability entry, tunnels, uplink

**Files:**
- Create: `packages/api/relay/src/index.ts`, `packages/api/relay/tests/relay.spec.ts`

**Interfaces:**
- Consumes: capability module (Task 1), wire frames (Task 2), `ctx.webServer` (`register`, `registerUpgrade`, `registerFallback` from `@deepseek-ai/dsh-host-webserver`).
- Produces (root entry, consumed by Task 6 example and Task 5's test):
  - `name = 'api-relay'`, `inject = ['webServer']`, `Config` with fields `secret: string` (required), `uplinkToken?: string`, `sessionTtlMs?: number` (default `3_600_000`), `redeemWindowMs?: number` (default `600_000`), `publicBase?: string` (default: derived at runtime from the uplink's `Host` header).
  - Re-exports of the capability and wire vocabulary for same-package and external tests.

- [ ] **Step 1: Write the failing relay route tests**

These cover route behavior against a real listening server with a scripted uplink (Task 6's example smoke covers the Loader path — the REAL-composition rule). `packages/api/relay/tests/relay.spec.ts`:

```ts
/** Relay route behavior against a listening webServer: capability entry, /api tunnel, session fence, uplink auth. */

import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import WebSocket from 'ws'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import WebServer from '@deepseek-ai/dsh-host-webserver'
import relay, * as relayApi from '../src/index.ts'

const SECRET = 'relay-spec-secret'
const TOKEN = 'uplink-token'

let ctx: Context | undefined
let base: string | undefined
let desktop: FakeDesktop | undefined

// The scripted desktop: collect frames the relay sends, let tests reply.
class FakeDesktop {
  relayFrames: unknown[] = []
  constructor(public ws: WebSocket) {}
}

async function connectUplink(token: string | undefined = TOKEN): Promise<FakeDesktop> {
  const ws = new WebSocket(`ws://127.0.0.1:${port()}/uplink${token === undefined ? '' : `?token=${token}`}`)
  await once(ws, 'open')
  desktop = new FakeDesktop(ws)
  ws.on('message', (data) => { desktop?.relayFrames.push(JSON.parse(String(data))) })
  ws.send(JSON.stringify({ type: 'register', linkVersion: 1 }))
  return desktop
}

function port(): number {
  return Number(new URL(base ?? '').port)
}

beforeAll(async () => {
  ctx = new Context()
  ctx.plugin(WebServer, { host: '127.0.0.1', port: 0 })
  await vi.waitFor(() => { if (ctx?.get('webServer') === undefined) throw new Error('not ready') })
  ctx.plugin(relay, { secret: SECRET, uplinkToken: TOKEN, publicBase: 'https://relay.example.com', sessionTtlMs: 60_000 })
  base = `http://127.0.0.1:${ctx.get('webServer')!.port}`
})

afterEach(() => {
  desktop?.ws.close()
  desktop = undefined
})

afterAll(async () => { await ctx?.dispose() })

describe('uplink endpoint', () => {
  it('accepts a version-matched registered uplink', async () => {
    const d = await connectUplink()
    await vi.waitFor(() => { if (d.relayFrames.length === 0) throw new Error('waiting') })
    expect(d.relayFrames[0]).toEqual({ type: 'registered', relayVersion: 1, publicBase: 'https://relay.example.com' })
  })

  it('refuses a wrong uplink token before any frame flows', async () => {
    const ws = new WebSocket(`ws://127.0.0.1:${port()}/uplink?token=wrong`)
    const [failed] = await once(ws, 'unexpected-response') as [{ statusCode?: number }, unknown]
    expect(failed.statusCode).toBe(401)
  })

  it('closes the socket on a malformed frame', async () => {
    const d = await connectUplink()
    d.ws.send('not json')
    const [code] = await once(d.ws, 'close') as [number, unknown]
    expect(code).toBe(1008)
  })
})

describe('capability entry /s/:sid', () => {
  it('redeems a valid URL to a session cookie and redirects to /', async () => {
    const sid = relayApi.newSid()
    const t = Date.now()
    const hash = relayApi.signCapability(SECRET, sid, t)
    const res = await fetch(`${base}/s/${sid}?hash=${encodeURIComponent(hash)}&t=${t}`, { redirect: 'manual' })
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe('/')
    expect(res.headers.get('set-cookie')).toContain('dsh_relay_session=')
    expect(res.headers.get('set-cookie')).toContain('HttpOnly')
  })

  it('refuses stale, forged, and non-numeric t without a cookie', async () => {
    const sid = relayApi.newSid()
    const t = Date.now() - 61 * 60_000 // older than the spec redeem window of 10 min
    const hash = relayApi.signCapability(SECRET, sid, t)
    for (const query of [
      `hash=${encodeURIComponent(hash)}&t=${t}`,
      `hash=${encodeURIComponent(hash)}&t=abc`,
      `hash=forged&t=${Date.now()}`,
    ]) {
      const res = await fetch(`${base}/s/${sid}?${query}`, { redirect: 'manual' })
      expect(res.status).toBe(403)
      expect(res.headers.get('set-cookie')).toBeNull()
    }
  })
})

describe('tunneled /api requests', () => {
  it('rejects tunnel use without a session cookie', async () => {
    await connectUplink()
    const res = await fetch(`${base}/api/session.list`)
    expect(res.status).toBe(403)
  })

  it('forwards a tunneled request to the uplink and streams the response back', async () => {
    const d = await connectUplink()
    const sid = relayApi.newSid()
    const cookie = relayApi.signSession(SECRET, sid, Date.now() + 60_000)
    const pending = fetch(`${base}/api/session.list`, { headers: { cookie: `${relayApi.SESSION_COOKIE}=${cookie}` } })
    // The relay emits one request frame; reply with a response + one chunk.
    await vi.waitFor(() => { if (d.relayFrames.filter(f => (f as { type?: string }).type === 'request').length === 0) throw new Error('waiting') })
    const req = d.relayFrames.find(f => (f as { type?: string }).type === 'request') as { requestId: string; method: string; path: string }
    expect(req.method).toBe('GET')
    expect(req.path).toBe('/api/session.list')
    d.ws.send(JSON.stringify({ type: 'response', requestId: req.requestId, status: 200, headers: { 'content-type': 'application/json' } }))
    d.ws.send(JSON.stringify({ type: 'response-chunk', requestId: req.requestId, chunk: Buffer.from('{"ok":true}').toString('base64url'), last: true }))
    const res = await pending
    expect(res.status).toBe(200)
    expect(await res.text()).toBe('{"ok":true}')
  })

  it('answers 502 when no uplink is connected', async () => {
    const sid = relayApi.newSid()
    const cookie = relayApi.signSession(SECRET, sid, Date.now() + 60_000)
    const res = await fetch(`${base}/api/session.list`, { headers: { cookie: `${relayApi.SESSION_COOKIE}=${cookie}` } })
    expect(res.status).toBe(502)
  })
})
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm vitest run packages/api/relay/tests/relay.spec.ts`
Expected: FAIL — `../src/index.ts` has no plugin export yet.

- [ ] **Step 3: Implement `src/index.ts`**

```ts
/**
 * @deepseek-ai/dsh-api-relay — remote-access relay (root entry): mounts on
 * the deployment's webServer and bridges public browser sessions to one
 * outbound desktop uplink. Authentication is the capability URL
 * (`/s/<sid>?hash=…&t=…`), redeemed once into a signed HttpOnly session
 * cookie; every tunneled route requires it. The desktop link (`./link`
 * entry) connects outbound to `/uplink` (token-gated) and answers tunneled
 * requests; with no uplink the relay answers 502. This entry is the
 * wire-exposed face: it validates every frame and request.
 */

import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Duplex } from 'node:stream'
import { randomUUID } from 'node:crypto'
import WebSocket, { WebSocketServer } from 'ws'
import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { S_PATH, SESSION_COOKIE, signSession, verifyCapability, verifySession } from './capability.ts'
import {
  decodeUplinkFrame, encodeFrame, UPLINK_VERSION, WireError, type RelayFrame, type UplinkFrame,
} from './wire.ts'

/** Stable Cordis plugin name. */
export const name = 'api-relay'

/** Services required before the relay can register its routes. */
export const inject = ['webServer']

export {
  mintCapabilityUrl, newSid, S_PATH, SESSION_COOKIE, signCapability, signSession, verifyCapability, verifySession,
} from './capability.ts'
export { UPLINK_VERSION, WireError } from './wire.ts'
export type { RelayFrame, UplinkFrame } from './wire.ts'

/** Plugin config. */
export interface RelayConfig {
  /** Signing secret for capability tags and session cookies. */
  secret: string
  /** Required token on the desktop uplink query string. */
  uplinkToken?: string
  /** Redeemed session lifetime. Default 1 hour. */
  sessionTtlMs?: number
  /** How long after issuance a capability URL may be redeemed. Default 10 minutes. */
  redeemWindowMs?: number
  /** Public origin announced to the link for minted capability URLs. Default: the uplink request's own Host. */
  publicBase?: string
}

export const Config: z<RelayConfig> = z.object({
  secret: z.string().required(),
  uplinkToken: z.string(),
  sessionTtlMs: z.natural().default(3_600_000),
  redeemWindowMs: z.natural().default(600_000),
  publicBase: z.string(),
})

/** One in-flight tunneled HTTP exchange. */
interface TunnelRequest {
  resolveHead: (head: { status: number; headers: Record<string, string> }) => void
  sink: (chunk: Buffer | undefined) => void
}

/** One tunneled WebSocket connection. */
interface TunnelConn {
  socket: Duplex
}

/**
 * Mount the relay routes. `/uplink` accepts exactly one desktop link; a second
 * registration replaces the first (the link reconnects after network loss).
 * @param ctx - host plugin context carrying the webServer service.
 * @param config - resolved plugin config (schema defaults applied).
 */
export function apply(ctx: Context, config?: RelayConfig): void {
  const secret = config?.secret ?? ''
  const uplinkToken = config?.uplinkToken
  const sessionTtlMs = config?.sessionTtlMs ?? 3_600_000
  const redeemWindowMs = config?.redeemWindowMs ?? 600_000
  const publicBase = config?.publicBase

  const wss = new WebSocketServer({ noServer: true })
  const requests = new Map<string, TunnelRequest>()
  const conns = new Map<string, TunnelConn>()
  const pumps = new Set<Promise<void>>()
  let uplink: WebSocket | undefined

  const send = (frame: RelayFrame): void => { uplink?.send(encodeFrame(frame)) }

  ctx.effect(() => () => {
    uplink?.close(1001, 'relay disposing')
    for (const c of conns.values()) c.socket.destroy()
    conns.clear()
    wss.close()
    void Promise.allSettled(pumps)
  }, 'api-relay: uplink and tunnels')

  ctx.effect(() => ctx.webServer.registerUpgrade({
    path: '/uplink',
    handler: (req, socket, head) => {
      const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'relay.invalid'}`)
      if (uplinkToken !== undefined && url.searchParams.get('token') !== uplinkToken) {
        socket.end('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\nContent-Length: 9\r\n\r\nunauthorized')
        return
      }
      wss.handleUpgrade(req, socket, head, (ws) => { acceptUplink(ws) })
    },
  }), 'api-relay: /uplink upgrade')

  function acceptUplink(ws: WebSocket): void {
    const registered = { value: false }
    ws.on('message', (data, isBinary) => {
      if (isBinary) { ws.close(1008, 'binary frame'); return }
      let frame: UplinkFrame
      try {
        frame = decodeUplinkFrame(String(data))
      } catch (error) {
        if (!(error instanceof WireError)) throw error
        ws.close(1008, 'malformed frame')
        return
      }
      if (frame.type === 'register') {
        if (frame.linkVersion !== UPLINK_VERSION) { ws.close(1003, 'version mismatch'); return }
        uplink?.close(4000, 'replaced by a newer uplink')
        uplink = ws
        registered.value = true
        ws.send(encodeFrame({ type: 'registered', relayVersion: UPLINK_VERSION, publicBase: publicBase ?? authorityOf(ws) }))
        return
      }
      if (!registered.value) { ws.close(1008, 'frame before register'); return }
      if (frame.type === 'response') {
        requests.get(frame.requestId)?.resolveHead({ status: frame.status, headers: frame.headers })
      } else if (frame.type === 'response-chunk') {
        const pending = requests.get(frame.requestId)
        if (pending === undefined) return
        pending.sink(frame.last ? undefined : Buffer.from(frame.chunk, 'base64url'))
        if (frame.last) requests.delete(frame.requestId)
      }
    })
    ws.on('close', () => { if (uplink === ws) uplink = undefined })
  }

  function authorityOf(ws: WebSocket): string {
    const host = (ws as unknown as { _req?: { headers?: { host?: string } } })._req?.headers?.host
    return host ?? 'localhost'
  }

  /** Resolve the caller's session from the cookie fence; undefined = refuse. */
  function sessionOf(req: IncomingMessage): { sid: string } | undefined {
    const cookie = req.headers.cookie
    if (typeof cookie !== 'string') return undefined
    const match = cookie.split(';').map(part => part.trim()).find(part => part.startsWith(`${SESSION_COOKIE}=`))
    if (match === undefined) return undefined
    return verifySession(secret, match.slice(SESSION_COOKIE.length + 1), Date.now())
  }

  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    path: '/s',
    handler: async (req, res) => {
      const url = new URL(req.url ?? '/', 'http://relay.invalid')
      const sid = url.pathname.slice(S_PATH.length)
      const hash = url.searchParams.get('hash') ?? ''
      const t = Number(url.searchParams.get('t'))
      if (sid === '' || sid.includes('/') || !verifyCapability(secret, sid, hash, t, Date.now(), redeemWindowMs)) {
        res.writeHead(403).end('forbidden')
        return
      }
      const cookie = signSession(secret, sid, Date.now() + sessionTtlMs)
      res.writeHead(302, {
        location: '/',
        'set-cookie': `${SESSION_COOKIE}=${cookie}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${Math.floor(sessionTtlMs / 1000)}`,
      })
      res.end()
    },
  }), 'api-relay: /s capability entry')

  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    path: '/api',
    handler: (req, res) => {
      if (sessionOf(req) === undefined) {
        res.writeHead(403).end('forbidden')
        return
      }
      if (uplink === undefined || uplink.readyState !== WebSocket.OPEN) {
        res.writeHead(502).end('desktop offline')
        return
      }
      void tunnelRequest(req, res)
    },
  }), 'api-relay: /api tunnel')

  async function tunnelRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const requestId = randomUUID()
    const forward: Record<string, string> = {}
    for (const [name, value] of Object.entries(req.headers)) {
      // Hop-by-hop and credential headers stay at the relay.
      if (typeof value !== 'string' || HOP_BY_HOP.has(name)) continue
      forward[name] = value
    }
    let resolveHead: TunnelRequest['resolveHead'] = () => {}
    const headP = new Promise<{ status: number; headers: Record<string, string> }>(r1 => { resolveHead = r1 })
    const chunks = new AsyncSink<Buffer | undefined>()
    requests.set(requestId, { resolveHead, sink: c => { void chunks.push(c) } })
    send({
      type: 'request', requestId, method: req.method ?? 'GET', path: req.url ?? '/',
      headers: forward, hasBody: req.method !== 'GET' && req.method !== 'HEAD',
    })
    const pumpBody = (async () => {
      for await (const chunk of req) {
        send({ type: 'request-chunk', requestId, chunk: Buffer.from(chunk as Buffer).toString('base64url'), last: false })
      }
      send({ type: 'request-chunk', requestId, chunk: '', last: true })
    })()
    pumps.add(pumpBody)
    void pumpBody.finally(() => { pumps.delete(pumpBody) })
    const head = await headP
    const headers = Object.fromEntries(Object.entries(head.headers).filter(([name]) => !HOP_BY_HOP.has(name)))
    res.writeHead(head.status, headers)
    for await (const chunk of chunks) {
      if (chunk === undefined) break
      res.write(chunk)
    }
    res.end()
  }

  const upgradeTunnel = (path: string): void => {
    ctx.effect(() => ctx.webServer.registerUpgrade({
      path,
      handler: (req, socket, head) => {
        if (sessionOf(req) === undefined) {
          socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 9\r\n\r\nforbidden')
          return
        }
        if (uplink === undefined || uplink.readyState !== WebSocket.OPEN) {
          socket.end('HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\nContent-Length: 15\r\n\r\ndesktop offline')
          return
        }
        const connId = randomUUID()
        const forward: Record<string, string> = {}
        for (const [name, value] of Object.entries(req.headers)) {
          if (typeof value !== 'string' || HOP_BY_HOP.has(name)) continue
          forward[name] = value
        }
        send({ type: 'conn-open', connId, path: req.url ?? path, headers: forward })
        socket.on('data', data => { send({ type: 'conn-data', connId, chunk: data.toString('base64url') }) })
        socket.on('close', () => { send({ type: 'conn-close', connId }); conns.delete(connId) })
        socket.on('error', () => { send({ type: 'conn-close', connId }); conns.delete(connId) })
        conns.set(connId, { socket })
        if (head.length > 0) socket.unshift(head)
      },
    }), `api-relay: ${path} upgrade tunnel`)
  }
  upgradeTunnel('/api/events.mux')
  upgradeTunnel('/api/events.host')

  ctx.effect(() => ctx.webServer.registerFallback(async (req, res) => {
    if (sessionOf(req) === undefined) {
      res.writeHead(403).end('forbidden')
      return
    }
    if (uplink === undefined || uplink.readyState !== WebSocket.OPEN) {
      res.writeHead(502).end('desktop offline')
      return
    }
    await tunnelRequest(req, res)
  }), 'api-relay: fallback tunnel')
}

/** Headers the relay terminates; they never cross the tunnel. */
const HOP_BY_HOP = new Set([
  'connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization',
  'te', 'trailer', 'transfer-encoding', 'upgrade', 'host', 'cookie', 'content-length',
])

/** Minimal async queue: one consumer awaiting the next push. */
class AsyncSink<T> implements AsyncIterable<T> {
  private readonly buffered: T[] = []
  private resolver: ((value: IteratorResult<T>) => void) | undefined
  push(value: T): Promise<void> {
    if (this.resolver !== undefined) {
      const resolve = this.resolver
      this.resolver = undefined
      resolve(value === undefined ? done() : { value, done: false })
    } else {
      this.buffered.push(value)
    }
    return Promise.resolve()
  }
  [Symbol.asyncIterator](): AsyncIterator<T> {
    return {
      next: (): Promise<IteratorResult<T>> => {
        const value = this.buffered.shift()
        if (value !== undefined) return Promise.resolve({ value, done: false })
        return new Promise(resolve => { this.resolver = resolve })
      },
    }
  }
}

/** The done-result must be a fresh object per close (IteratorResult identity). */
function done(): IteratorResult<never> {
  return { value: undefined, done: true }
}
```

Implementation notes:
- `content-length` is dropped from forwarding (the link re-issues without it; undici recomputes it). Keep this in the README.
- If the tunneled-response test hangs, check `AsyncSink` push-then-iterate ordering — `sink(undefined)` must resolve the pending `next()` as done, not buffer it (the `value === undefined ? done()` branch).

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm vitest run packages/api/relay/tests/relay.spec.ts`
Expected: PASS (8 tests).

- [ ] **Step 5: Commit**

```bash
git add packages/api/relay/src/index.ts packages/api/relay/tests/relay.spec.ts
git commit -m "feat(api): relay entry — capability entry, /api and WebSocket tunnels, uplink auth"
```

---

### Task 4: Loopback re-issue client (shared module)

**Files:**
- Create: `packages/api/relay/src/loopback.ts`, `packages/api/relay/tests/loopback.spec.ts`

**Interfaces:**
- Consumes: nothing (leaf module).
- Produces (used by Task 5): `reissueToLoopback(loopbackBase: string, request: { method: string; path: string; headers: Record<string, string>; body?: ReadableStream<Uint8Array> | undefined }): Promise<{ status: number; headers: Record<string, string>; streamBody: ReadableStream<Uint8Array> | null }>` and `STRIP_HEADERS: ReadonlySet<string>` (browser markers + hop-by-hop).

- [ ] **Step 1: Write the failing loopback tests**

`packages/api/relay/tests/loopback.spec.ts`:

```ts
/** Loopback re-issue: header stripping, URL composition, streaming. */

import { createServer, type Server } from 'node:http'
import { afterEach, describe, expect, it } from 'vitest'
import { reissueToLoopback, STRIP_HEADERS } from '../src/loopback.ts'

let server: Server | undefined

afterEach(() => { server?.closeAllConnections(); server?.close(); server = undefined })

async function echoServer(): Promise<{ base: string; seen: Array<Record<string, string>> }> {
  const seen: Array<Record<string, string>> = []
  server = createServer((req, res) => {
    const headers: Record<string, string> = {}
    for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers[k] = v
    seen.push({ method: req.method ?? '', url: req.url ?? '', ...headers })
    res.writeHead(200, { 'content-type': 'text/plain' })
    res.end('ok')
  })
  await new Promise<void>(resolve => { server!.listen(0, '127.0.0.1', resolve) })
  return { base: `http://127.0.0.1:${(server!.address() as { port: number }).port}`, seen }
}

describe('STRIP_HEADERS', () => {
  it('strips browser trust markers, hop-by-hop, and relay credentials', () => {
    for (const name of ['origin', 'sec-fetch-site', 'sec-fetch-mode', 'sec-fetch-dest', 'sec-fetch-user', 'cookie', 'host', 'connection', 'upgrade', 'content-length']) {
      expect(STRIP_HEADERS.has(name)).toBe(true)
    }
    expect(STRIP_HEADERS.has('content-type')).toBe(false)
  })
})

describe('reissueToLoopback', () => {
  it('composes the loopback URL from path+query and strips disallowed headers', async () => {
    const { base, seen } = await echoServer()
    await reissueToLoopback(base, {
      method: 'POST', path: '/api/session.create?x=1',
      headers: { origin: 'https://relay.example.com', 'sec-fetch-site': 'same-origin', 'content-type': 'application/json', cookie: 'x=1' },
      body: undefined,
    })
    expect(seen[0]).toMatchObject({ method: 'POST', url: '/api/session.create?x=1' })
    expect(seen[0]['host']).toBe(new URL(base).host) // loopback Host, not the relay's
    expect(seen[0]['origin']).toBeUndefined()
    expect(seen[0]['sec-fetch-site']).toBeUndefined()
    expect(seen[0]['cookie']).toBeUndefined()
    expect(seen[0]['content-type']).toBe('application/json')
  })

  it('forwards a body stream and returns the response head + stream', async () => {
    const { base } = await echoServer()
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('{"a":1}'))
        controller.close()
      },
    })
    const head = await reissueToLoopback(base, { method: 'POST', path: '/api/x', headers: {}, body })
    expect(head.status).toBe(200)
    const text = head.streamBody === null ? '' : await new Response(head.streamBody).text()
    expect(text).toBe('ok')
  })
})
```

- [ ] **Step 2: Run to verify failure**

Run: `pnpm vitest run packages/api/relay/tests/loopback.spec.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `src/loopback.ts`**

```ts
/**
 * Loopback re-issue: one tunneled request → one fetch against the desktop's
 * own web server on 127.0.0.1. Stripping `origin`/`sec-fetch-*` is what lets
 * the existing client-connection trust fence pass this traffic as a
 * non-browser loopback client (its documented admission path) with zero
 * changes there: the fence's Host check sees a loopback Host we never set
 * ourselves (undici derives it from the URL), and browser markers never
 * arrive. `cookie`/`host`/`content-length` would fight the re-issued request.
 * @module @deepseek-ai/dsh-api-relay/loopback
 */

/** Header names never forwarded to loopback. */
export const STRIP_HEADERS: ReadonlySet<string> = new Set([
  'origin', 'sec-fetch-site', 'sec-fetch-mode', 'sec-fetch-dest', 'sec-fetch-user',
  'cookie', 'host', 'connection', 'upgrade', 'content-length',
])

/** One tunneled request, wire-decoded, ready to re-issue. */
export interface LoopbackRequest {
  method: string
  path: string
  headers: Record<string, string>
  body?: ReadableStream<Uint8Array> | undefined
}

/** The re-issued response head; the body stays a stream for SSE passthrough. */
export interface LoopbackResponse {
  status: number
  headers: Record<string, string>
  streamBody: ReadableStream<Uint8Array> | null
}

/**
 * Re-issue one tunneled request against the loopback web server.
 * @param loopbackBase - origin of the desktop web server (`http://127.0.0.1:<port>`).
 * @param request - the wire-decoded request.
 * @returns response head with the body as a lazy stream (null when bodiless).
 */
export async function reissueToLoopback(
  loopbackBase: string, request: LoopbackRequest,
): Promise<LoopbackResponse> {
  const headers: Record<string, string> = {}
  for (const [name, value] of Object.entries(request.headers)) {
    if (!STRIP_HEADERS.has(name.toLowerCase())) headers[name] = value
  }
  const response = await fetch(new URL(request.path, loopbackBase), {
    method: request.method,
    headers,
    ...request.body !== undefined ? { body: request.body, duplex: 'half' } : {},
  })
  const outHeaders: Record<string, string> = {}
  response.headers.forEach((value, name) => { outHeaders[name] = value })
  return { status: response.status, headers: outHeaders, streamBody: response.body }
}
```

- [ ] **Step 4: Run tests, commit**

Run: `pnpm vitest run packages/api/relay/tests/loopback.spec.ts`
Expected: PASS.

```bash
git add packages/api/relay/src/loopback.ts packages/api/relay/tests/loopback.spec.ts
git commit -m "feat(api): relay loopback re-issue with browser-marker stripping"
```

---

### Task 5: `./link` entry — dial relay, serve frames, print capability URL

**Files:**
- Create: `packages/api/relay/src/link.ts`, `packages/api/relay/tests/link.spec.ts`

**Interfaces:**
- Consumes: `decodeRelayFrame`/`encodeFrame`/`UPLINK_VERSION`/`WireError` from `./wire.ts`, `mintCapabilityUrl`/`newSid` from `./capability.ts` (all same package), `reissueToLoopback` from `./loopback.ts` (Task 4), `ctx.webServer.port`.
- Produces: `name = 'api-relay-link'`, `inject = ['webServer']`, `Config { relayUrl: string (required, wss://…/uplink), secret: string (required — the relay's secret, for minting the printed URL), uplinkToken?: string, publicBase?: string, reconnectDelayMs?: number (default 3000), printUrl?: boolean (default true), onUrl?: (url: string) => void (print/test seam) }`, and `buildRegisterFrame(): UplinkFrame` (test seam + protocol pin). Exported through the package's `./link` face.

- [ ] **Step 1: Write the failing link tests**

`packages/api/relay/tests/link.spec.ts` — boots webserver + the REAL relay entry + the link, then asserts the loop:

```ts
/** Full in-process loop: relay + link entries over real WebSockets, requests answered by a loopback route. */

import { describe, expect, it, beforeAll, afterAll, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import WebServer from '@deepseek-ai/dsh-host-webserver'
import relay from '../src/index.ts'
import link from '../src/link.ts'
import { newSid, SESSION_COOKIE, signCapability, signSession } from '../src/capability.ts'

const SECRET = 'link-spec-secret'
const TOKEN = 'spec-token'

let relayCtx: Context
let linkCtx: Context
let relayBase: string
const printed: string[] = []

beforeAll(async () => {
  relayCtx = new Context()
  relayCtx.plugin(WebServer, { host: '127.0.0.1', port: 0 })
  await vi.waitFor(() => { if (relayCtx.get('webServer') === undefined) throw new Error('waiting') })
  relayCtx.plugin(relay, { secret: SECRET, uplinkToken: TOKEN, publicBase: 'https://relay.example.com' })
  relayBase = `http://127.0.0.1:${relayCtx.get('webServer')!.port}`

  linkCtx = new Context()
  linkCtx.plugin(WebServer, { host: '127.0.0.1', port: 0 })
  await vi.waitFor(() => { if (linkCtx.get('webServer') === undefined) throw new Error('waiting') })
  linkCtx.effect(() => linkCtx.webServer.register({
    kind: 'exact', path: '/api/spec.echo',
    handler: (_req, res) => { res.writeHead(200, { 'content-type': 'text/plain' }).end('from-desktop') },
  }), 'spec route')
  linkCtx.plugin(link, {
    relayUrl: `ws://127.0.0.1:${new URL(relayBase).port}/uplink`,
    uplinkToken: TOKEN,
    secret: SECRET,
    publicBase: 'https://relay.example.com',
    printUrl: false,
    onUrl: (url: string) => { printed.push(url) },
  })
  await vi.waitFor(() => { if (printed.length === 0) throw new Error('waiting for url line') })
})

afterAll(async () => { await linkCtx.dispose(); await relayCtx.dispose() })

describe('end-to-end tunnel', () => {
  it('serves a loopback route through the relay with a valid session', async () => {
    const sid = newSid()
    const t = Date.now()
    const hash = signCapability(SECRET, sid, t)
    // Redeem for the cookie (the browser's flow), then call through the tunnel.
    const redeem = await fetch(`${relayBase}/s/${sid}?hash=${encodeURIComponent(hash)}&t=${t}`, { redirect: 'manual' })
    const setCookie = redeem.headers.get('set-cookie')?.split(';')[0] ?? ''
    const res = await fetch(`${relayBase}/api/spec.echo`, { headers: { cookie: setCookie } })
    expect(res.status).toBe(200)
    expect(await res.text()).toBe('from-desktop')
  })

  it('mints the capability URL under the configured public base', () => {
    expect(printed[0]).toMatch(/^https:\/\/relay\.example\.com\/s\/[A-Za-z0-9_-]{22}\?hash=[^&]+&t=\d+$/)
  })
})
```

- [ ] **Step 2: Run to verify failure**

Run: `pnpm vitest run packages/api/relay/tests/link.spec.ts`
Expected: FAIL — `../src/link.ts` not found.

- [ ] **Step 3: Implement `src/link.ts`**

```ts
/**
 * @deepseek-ai/dsh-api-relay/link — the desktop half of the remote relay:
 * dials the relay's `/uplink` outbound (reconnecting with a fixed delay),
 * re-issues every tunneled HTTP request against this process's own loopback
 * web server (browser markers stripped — see [loopback.ts](./loopback.ts)),
 * bridges tunneled WebSocket upgrades, and emits the relay-minted capability
 * URL (printed via `ctx.logger.info` when `printUrl` is true). This entry
 * MAY print: the URL line is its product surface, like the web shell's.
 */

import WebSocket from 'ws'
import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { mintCapabilityUrl, newSid } from './capability.ts'
import { decodeRelayFrame, encodeFrame, UPLINK_VERSION, WireError, type UplinkFrame } from './wire.ts'
import { reissueToLoopback } from './loopback.ts'

/** Stable Cordis plugin name. */
export const name = 'api-relay-link'

/** Services required before the link can resolve its loopback port. */
export const inject = ['webServer']

/** Plugin config. */
export interface LinkConfig {
  /** Relay uplink WebSocket URL (`wss://relay.example.com/uplink`). */
  relayUrl: string
  /** Relay signing secret, for minting the printed capability URL. */
  secret: string
  /** Token the relay requires on the uplink query string. */
  uplinkToken?: string
  /** Public origin used in the printed URL. Default: the relay's own origin from `relayUrl`. */
  publicBase?: string
  /** Reconnect delay after a lost uplink. Default 3 s. */
  reconnectDelayMs?: number
  /** Whether to print the capability URL line. Default true. */
  printUrl?: boolean
  /** Receives the minted URL (the print/test seam). */
  onUrl?: (url: string) => void
}

export const Config: z<LinkConfig> = z.object({
  relayUrl: z.string().required(),
  secret: z.string().required(),
  uplinkToken: z.string(),
  publicBase: z.string(),
  reconnectDelayMs: z.natural().default(3000),
  printUrl: z.boolean().default(true),
  onUrl: z.function(),
})

/** The register frame this link version sends (test seam + protocol pin). */
export function buildRegisterFrame(): UplinkFrame {
  return { type: 'register', linkVersion: UPLINK_VERSION }
}

/** One tunneled WebSocket bridged onto a local client socket. */
interface Bridge {
  client: WebSocket
}

/**
 * Dial the relay and serve tunneled traffic until the context disposes.
 * @param ctx - host plugin context carrying the webServer service.
 * @param config - resolved plugin config (schema defaults applied).
 */
export function apply(ctx: Context, config?: LinkConfig): void {
  const relayUrl = config?.relayUrl ?? ''
  const secret = config?.secret ?? ''
  const uplinkToken = config?.uplinkToken
  const publicBase = config?.publicBase ?? new URL(relayUrl).origin
  const reconnectDelayMs = config?.reconnectDelayMs ?? 3000
  const printUrl = config?.printUrl ?? true
  const onUrl = config?.onUrl

  const url = new URL(relayUrl)
  if (uplinkToken !== undefined) url.searchParams.set('token', uplinkToken)

  const loopbackBase = `http://127.0.0.1:${ctx.webServer.port}`
  let disposed = false

  // Per-plugin-instance tunnel state (deliberately inside apply).
  const bodyPushers = new Map<string, (chunk: Uint8Array | undefined) => void>()
  const connBridges = new Map<string, Bridge>()
  const uplinks = new Set<WebSocket>()

  ctx.effect(() => () => {
    disposed = true
    for (const ws of uplinks) ws.close(1001, 'link disposing')
    for (const bridge of connBridges.values()) bridge.client.close()
  }, 'api-relay-link: uplink and bridges')

  const dial = (): void => {
    if (disposed) return
    const ws = new WebSocket(url)
    uplinks.add(ws)
    let registered = false
    ws.once('open', () => {
      ws.send(encodeFrame(buildRegisterFrame()))
    })
    ws.on('message', (data, isBinary) => {
      if (isBinary) { ws.close(1008, 'binary frame'); return }
      let frame
      try {
        frame = decodeRelayFrame(String(data))
      } catch (error) {
        if (!(error instanceof WireError)) throw error
        ws.close(1008, 'malformed frame')
        return
      }
      if (frame.type === 'registered') {
        if (frame.relayVersion !== UPLINK_VERSION) { ws.close(1003, 'version mismatch'); return }
        registered = true
        const capability = mintCapabilityUrl(secret, newSid(), publicBase, Date.now())
        onUrl?.(capability)
        if (printUrl) ctx.logger.info(`dsh remote: ${capability}`)
        return
      }
      if (!registered) { ws.close(1008, 'frame before registered'); return }
      if (frame.type === 'request') void serveRequest(ws, frame.requestId, frame.method, frame.path, frame.headers, frame.hasBody)
      else if (frame.type === 'request-chunk') {
        const push = bodyPushers.get(frame.requestId)
        if (push === undefined) return
        push(frame.last ? undefined : new Uint8Array(Buffer.from(frame.chunk, 'base64url')))
        if (frame.last) bodyPushers.delete(frame.requestId)
      } else if (frame.type === 'conn-open') void serveConn(ws, frame.connId, frame.path, frame.headers)
      else if (frame.type === 'conn-data') {
        const bridge = connBridges.get(frame.connId)
        bridge?.client.send(Buffer.from(frame.chunk, 'base64url'))
      } else if (frame.type === 'conn-close') {
        const bridge = connBridges.get(frame.connId)
        bridge?.client.close()
        connBridges.delete(frame.connId)
      }
    })
    ws.once('close', () => {
      uplinks.delete(ws)
      for (const push of bodyPushers.values()) push(undefined)
      bodyPushers.clear()
      if (!disposed) ctx.setTimeout(() => { dial() }, reconnectDelayMs)
    })
  }
  dial()

  async function serveRequest(
    ws: WebSocket, requestId: string, method: string, path: string, headers: Record<string, string>, hasBody: boolean,
  ): Promise<void> {
    let bodyStream: ReadableStream<Uint8Array> | undefined
    if (hasBody) {
      let pusher: ((chunk: Uint8Array | undefined) => void) | undefined
      bodyStream = new ReadableStream<Uint8Array>({
        start(controller) {
          pusher = (chunk) => {
            if (chunk === undefined) { void controller.close(); return }
            controller.enqueue(chunk)
          },
        },
      })
      bodyPushers.set(requestId, pusher!)
    }
    let head: Awaited<ReturnType<typeof reissueToLoopback>>
    try {
      head = await reissueToLoopback(loopbackBase, { method, path, headers, body: bodyStream })
    } catch {
      ws.send(encodeFrame({ type: 'response', requestId, status: 502, headers: {} }))
      ws.send(encodeFrame({ type: 'response-chunk', requestId, chunk: '', last: true }))
      bodyPushers.delete(requestId)
      return
    }
    ws.send(encodeFrame({ type: 'response', requestId, status: head.status, headers: head.headers }))
    if (head.streamBody === null) {
      ws.send(encodeFrame({ type: 'response-chunk', requestId, chunk: '', last: true }))
      return
    }
    const reader = head.streamBody.getReader()
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      ws.send(encodeFrame({ type: 'response-chunk', requestId, chunk: Buffer.from(value).toString('base64url'), last: false }))
    }
    ws.send(encodeFrame({ type: 'response-chunk', requestId, chunk: '', last: true }))
  }

  async function serveConn(ws: WebSocket, connId: string, path: string, headers: Record<string, string>): Promise<void> {
    // The tunneled upgrade targets the desktop's own webServer upgrade table;
    // the cleanest re-issue is a WebSocket client to loopback.
    const url = new URL(path, loopbackBase)
    const client = new WebSocket(url, { headers: pickTunnelHeaders(headers) })
    const bridge: Bridge = { client }
    connBridges.set(connId, bridge)
    client.on('message', (data, isBinary) => {
      // The dsh downlink sends JSON text frames; preserve the coding on the wire.
      ws.send(encodeFrame({
        type: 'conn-data', connId,
        chunk: Buffer.from(data as Buffer).toString(isBinary ? 'base64url' : 'utf8'),
      }))
    })
    client.on('close', () => { ws.send(encodeFrame({ type: 'conn-close', connId })); connBridges.delete(connId) })
    client.on('error', () => { ws.send(encodeFrame({ type: 'conn-close', connId })); connBridges.delete(connId) })
  }

  function pickTunnelHeaders(headers: Record<string, string>): Record<string, string> {
    const out: Record<string, string> = {}
    for (const [name, value] of Object.entries(headers)) {
      const lower = name.toLowerCase()
      if (!lower.startsWith('sec-fetch-') && lower !== 'origin' && lower !== 'cookie' && lower !== 'host') out[name] = value
    }
    return out
  }
}
```

Known gaps the implementer MUST close (the tests only pass after gap 1; the rest are correctness follow-ups verified by review/coverage):
1. **`request-chunk` backpressure/cancellation**: `controller.enqueue` after close throws — guard the pusher against a closed controller (`try/catch` naming what it swallows, or a `closed` flag) so a response that ends before its request body does cannot crash the link.
2. **binary WebSocket frames over the bridge**: the `ws` downlink (`events.mux`/`events.host`) sends JSON text, so `utf8` coding is correct; assert it with one focused test driving a real upgrade through the tunnel (extend link.spec.ts) — v1 may defer this test only if the relay.spec upgrade tunnel already covers the relay half.
3. **backpressure**: `ws.send` on a buffered socket can grow unboundedly. For v1, check `ws.bufferedAmount` and yield (`await new Promise(r => ctx.setTimeout(r, 0))`) when it exceeds 4 MiB. Note this in the README limitations section.

- [ ] **Step 4: Run tests**

Run: `pnpm vitest run packages/api/relay/tests/link.spec.ts`
Expected: PASS (2).

- [ ] **Step 5: Verify the `./link` face builds, commit**

Run `pnpm run build` — confirm `packages/api/relay/lib/link.js` exists (per Global Constraints; add the per-package `tsdown.config.ts` if not).

```bash
git add packages/api/relay/src/link.ts packages/api/relay/tests/link.spec.ts
git commit -m "feat(api): relay ./link entry — outbound dial, tunnel serving, capability URL"
```

---

### Task 6: e2e example — relay server + web overlay

**Files:**
- Create: `examples/relay-server/cordis.yml`, `examples/relay-server/README.md`, `examples/relay-server/README.zh.md`, `examples/relay-server/README.i18n.yaml`, `examples/relay-agent/cordis.yml`, `examples/relay-agent/README.md`, `examples/relay-agent/README.zh.md`, `examples/relay-agent/README.i18n.yaml`, `examples/relay-agent/tests/relay.spec.ts`
- Modify: `examples/package.json` (declare `@deepseek-ai/dsh-api-relay`), root `tsconfig.json` (reference `packages/api/relay`).

**Interfaces:**
- Consumes: both plugin entries (Tasks 3, 5).
- Produces: a keyless Loader-booted smoke proving the assembled path (REAL-composition requirement), and the two runnable leaves.

- [ ] **Step 1: Write the example configs**

`examples/relay-server/cordis.yml` (the public relay — run on the VPS):

```yaml
# Standalone relay: mounts only the webserver and the relay plugin. Deploy on
# a host browsers can reach (front with TLS in production — the relay itself
# is plain HTTP; a reverse proxy terminates TLS for wss://).
# The secret signs capability URLs and session cookies; the token gates the
# desktop uplink. Both are deployment secrets: pass them through the
# environment, not this file, in any real deployment.
- id: webserver
  name: '@deepseek-ai/dsh-host-webserver'
  config:
    host: 0.0.0.0
    port: 8787

- id: relay
  name: '@deepseek-ai/dsh-api-relay'
  config:
    secret: !!js process.env.DSH_RELAY_SECRET ?? 'relay-dev-secret'
    uplinkToken: !!js process.env.DSH_RELAY_UPLINK_TOKEN ?? 'relay-dev-token'
    publicBase: !!js process.env.DSH_RELAY_PUBLIC_BASE ?? 'http://127.0.0.1:8787'
```

`examples/relay-agent/cordis.yml` (the desktop overlay — `dsh --profile web --patch examples/relay-agent/cordis.yml`):

```yaml
# Desktop overlay over the web profile: dials the relay and prints a
# capability URL. The desktop opens NO inbound ports; all traffic flows over
# the outbound uplink. secret must match the relay's. The web profile's
# webserver stays loopback — the link re-issues tunneled traffic to it.
- insert:
    - id: relay-link
      name: '@deepseek-ai/dsh-api-relay/link'
      config:
        relayUrl: !!js process.env.DSH_RELAY_URL ?? 'ws://127.0.0.1:8787/uplink'
        secret: !!js process.env.DSH_RELAY_SECRET ?? 'relay-dev-secret'
        uplinkToken: !!js process.env.DSH_RELAY_UPLINK_TOKEN ?? 'relay-dev-token'
        printUrl: true
```

Patch semantics check before committing: `examples/web-cordis/cordis.yml` uses top-level `- id:` rows to patch EXISTING rows and `- insert:` for new ones. `relay-link` is new, so `- insert:` with the full row is right.

- [ ] **Step 2: Write the failing keyless smoke**

`examples/relay-agent/tests/relay.spec.ts`:

```ts
/** Keyless e2e: relay + desktop composition through the Loader; capability redemption and tunnel round-trip. */

import { describe, expect, it } from 'vitest'
// Implementation contract (write the real spawn/scan/redeem code following
// packages/test-support/loader-smoke/tests/loader-smoke.spec.ts — temp dirs,
// captured output, kill on finish):
//
// 1. Spawn the relay composition: the dsh bin (src mode via the examples'
//    launch convention) with examples/relay-server/cordis.yml; wait for the
//    webserver listen (poll http://127.0.0.1:8787 with a probe GET).
// 2. Spawn the desktop: same bin, profile web, --patch examples/relay-agent/cordis.yml,
//    env DSH_RELAY_URL=ws://127.0.0.1:8787/uplink, DSH_RELAY_SECRET/DSH_RELAY_UPLINK_TOKEN
//    matching the relay. Pin --port to a free port to avoid colliding with a
//    developer's running web profile. DEEPSEEK_API_KEY stays unset — the web
//    profile boots without it (no session started).
// 3. Scan desktop stderr for /^dsh remote: (\S+)$/ → capabilityUrl.
// 4. fetch(capabilityUrl, redirect:'manual') → 302 + set-cookie containing dsh_relay_session.
// 5. fetch(relayBase + '/api/session.list') with the cookie → NOT 403
//    (404/502 acceptable without a model key; 403 would mean the fence
//    rejected the tunnel — the failure this smoke exists to catch).
// 6. fetch(relayBase + '/api/session.list') without the cookie → 403.

describe('relay e2e (keyless)', () => {
  it('round-trips a capability URL through both compositions', async () => {
    expect(capabilityUrl).toBeDefined()
  }, 120_000)
})
```

- [ ] **Step 3: Run the smoke to verify it fails first, then passes**

Run: `pnpm vitest run examples/relay-agent/tests/relay.spec.ts`
Expected: FAIL before the wiring lands (no `dsh remote:` line), PASS after. If the desktop boots but no URL prints, check `relayUrl` env plumbing and the relay's `/uplink` 401 (token mismatch).

- [ ] **Step 4: Register the example and commit**

`examples/package.json` dependencies: `"@deepseek-ai/dsh-api-relay": "workspace:*"`. Root `tsconfig.json` references: add `packages/api/relay` (follow existing entries). Run `pnpm install`.

```bash
git add examples/relay-server examples/relay-agent examples/package.json tsconfig.json pnpm-lock.yaml
git commit -m "test(examples): keyless relay e2e — relay + web overlay round-trip"
```

---

### Task 7: README, Agent Note, doc gates

**Files:**
- Create: `packages/api/relay/README.md`, `packages/api/relay/README.zh.md`, `packages/api/relay/README.i18n.yaml`, `.agents/notes/implemented/architecture/2026-08-15-remote-relay-capability-url.md`, `.agents/notes/implemented/architecture/2026-08-15-remote-relay-capability-url.zh.md`, `.agents/notes/implemented/architecture/2026-08-15-remote-relay-capability-url.i18n.yaml`

**Interfaces:**
- Consumes: everything landed (Tasks 1–6).
- Produces: passing `pnpm run doc-sync`.

- [ ] **Step 1: Write the package README (EN + ZH pair, documenting BOTH entries)**

Structure after `packages/host/webserver/README.md`: title, `English | [中文]` line, one dense paragraph per entry (root = relay: config keys, routes `/s/:sid` `/api` `/api/events.mux` `/api/events.host` fallback `/uplink`, one-uplink semantics, 401/403/502 behavior, disposal; `./link` = desktop: config keys, dial/reconnect, loopback re-issue and why the trust fence passes it, the printed URL line), then:

```markdown
## Model Experience

None, as the package is a network relay between a browser and the desktop uplink; nothing here reaches a model request.

#### KV Cache effect

None; this package neither assembles nor sends a provider request.

## Known Limitations and Deferred Work
```

Limitations (each bullet: gap — consequence — constraint):
- **Capability URL is full machine access** — a redeemed URL drives the same agent (shell included) as the local UI, and PRIVILEGED_METHODS pass through the tunnel because the desktop side sees loopback; the URL holder is trusted like a local user. v1 has no narrower scope. Short `redeemWindowMs`/`sessionTtlMs` and out-of-band `secret` rotation are the mitigations; treat a leaked URL like a leaked shell session.
- **No TLS termination** — front with a reverse proxy for `wss://`; the relay speaks plain HTTP/WS by design.
- **Single uplink** — one desktop per relay process; multi-tenant routing (sid → uplink pool) is deferred until a consumer needs it.
- **Clock skew bounds redemption** — `verifyCapability` refuses `t` in the future or older than `redeemWindowMs`; desktop and relay clocks must agree within that window.
- **Backpressure is bounded, not negotiated** — the link yields on `bufferedAmount` thresholds rather than applying flow control.
- **Reconnect is fixed-delay** — each reconnect mints a NEW capability URL (fresh `sid`); old URLs stay redeemable until their own `t` window passes. A revocation list and jittered backoff are deferred.

The ZH README translates faithfully (equal authority — see `docs/i18n/README.md`); record the pair: `pnpm run verify-translation-pairing --write packages/api/relay/README.md`.

- [ ] **Step 2: Write the Agent Note**

Follow `.agents/notes/implemented/architecture/2026-08-13-session-content-search-opt-in.md` exactly: `# Agent Note: Remote relay ships capability-URL remote control`, `Status: implemented`, `English | [中文]`, sections `## Problem` (remote use of `--profile web` needs inbound reachability or per-network tunnels; zcode's Remote Control proves the URL-is-the-credential + outbound-relay model), `## Decision` (one package, two entries — the shared wire version is why they did not split; loopback re-issue as the zero-change trust-fence path, citing `packages/client/connection/src/api-request-trust.ts`'s documented non-browser loopback admission; HMAC capability tags, redeem window vs session TTL), `## Alternatives considered` (two packages — rejected, the entries share the wire protocol and evolve together; Tailscale/frp per-machine tunnels — no deployable product surface and per-network setup; extending `client-connection`'s fence with an auth mode — touches a security-critical file for a deployment-specific need; a fixed-host reverse proxy on the desktop — inbound port), `## Consequences` (desktop stays inbound-free; the relay is a new trust anchor — its `secret` mints machine access; snapshot/e2e coverage lives in the example smoke). Plus the `.zh.md` translation and `.i18n.yaml` pair record.

- [ ] **Step 3: Run doc gates, fix, commit**

```sh
pnpm run doc-sync
```

Expected: PASS. Common failures: missing ZH pair, Model Experience section shape, limitations allowlist, i18n hash records.

```bash
git add packages/api/relay/README* .agents/notes
git commit -m "docs(api): relay README + remote-relay Agent Note"
```

---

### Task 8: Final verification sweep

**Files:** none created; verification only.

- [ ] **Step 1: Focused checks per the pre-push discipline**

```sh
pnpm vitest run packages/api/relay examples/relay-agent
pnpm run typecheck
pnpm run lint
pnpm run constraints
pnpm run build && pnpm run hygiene
```

Expected: all PASS. `hygiene` runs knip + publint + workspace constraints + NodeNext consumer check — the package's `exports`/`files` faces (including `./link`) are what it audits.

- [ ] **Step 2: Coverage gate on the new package**

```sh
pnpm run test:coverage
```

Expected: per-file 100% on `packages/api/relay/src`. Likely gaps: `authorityOf` fallback, `AsyncSink` buffered path, reconnect branch, the loopback 502 catch. Add focused tests (not `/* v8 ignore */`) until clean.

- [ ] **Step 3: Manual smoke against a real browser flow (optional but recommended)**

Run the relay locally (`DSH_RELAY_SECRET=s DSH_RELAY_UPLINK_TOKEN=t node --import tsx/esm apps/cli/src/bin.ts --config examples/relay-server/cordis.yml`), then the desktop (`DSH_RELAY_URL=ws://127.0.0.1:8787/uplink DSH_RELAY_SECRET=s DSH_RELAY_UPLINK_TOKEN=t pnpm dsh --profile web --port 3081 --patch examples/relay-agent/cordis.yml`), open the printed URL in a browser, confirm the UI loads and a session starts. If the UI fails to boot after redemption, check the boot manifest (`window.__DSH_BOOT__`) for absolute loopback URLs — the acceptance criterion is that the frontend uses same-origin `/api` paths; if it doesn't, STOP and report rather than patching the frontend in this plan's scope.

---

## Self-Review

**Spec coverage** — ONE dsh plugin package: Task 1 scaffolds it; capability URL (`sid`+`hash`+`t`): Tasks 1, 3, 5; outbound-only desktop: Tasks 3 (`/uplink`), 5 (dial); relay-hosted browser entry: Task 3 (`/s/:sid`, fallback tunnel); time-limited: Task 1 (`redeemWindowMs`/`sessionTtlMs`); zero `client-connection` changes: Task 4 (loopback re-issue + strip); REAL-composition keyless smoke: Task 6; docs/Agent Note: Task 7; coverage: Task 8. Gaps: none.

**Placeholder scan** — Task 6 Step 2 carries an intentionally abbreviated spec body (comment contract) because the exact spawn shape depends on the examples' launch convention; the note points to the concrete exemplar. Everything else carries complete code.

**Type consistency** — `signCapability(secret, sid, issuedAtMs)` consistent (Tasks 1, 3, 5); `mintCapabilityUrl` defined Task 1 (capability.ts), re-exported Task 3, consumed Task 5 — no cross-package import left; `reissueToLoopback(loopbackBase, request)` defined Task 4, consumed Task 5; `UplinkFrame`/`RelayFrame`/`UPLINK_VERSION` defined Task 2, consumed Tasks 3/5; `S_PATH` defined Task 1 (capability.ts), consumed Task 3. `AsyncSink.done()` returns a fresh `IteratorResult` per close, avoiding the `satisfies IteratorResult<never>` singleton problem.

**Known risks carried into execution**:
1. The relay entry's `apply` is ~230 lines in one function — acceptable for a route-mounting plugin (it mirrors `client/connection`'s size); `tunnelRequest` + `AsyncSink` lift cleanly into `tunnel.ts` if review prefers.
2. Task 5's implementation lists three gaps; gap 1 (closed-controller guard) is correctness-critical, gaps 2–3 are review/coverage items.
3. The `./link` second-entry emission must be verified against the root tsdown glob (Task 5 Step 5) — if it misses, add the per-package tsdown config.
4. `ws`'s `_req` internal access in `authorityOf` is undocumented API; if lint or review objects, take the Host from the upgrade `req` before `handleUpgrade` instead (pass it into `acceptUplink`).
