# dsh-random-uuid

English | [中文](README.zh.md)

A zero-dependency, one-function library that mints RFC 4122 version 4 UUIDs from `crypto.getRandomValues`. It exists because `crypto.randomUUID` is a secure-context API in browsers: on an insecure origin (plain-HTTP deployments, such as the frpc tunnel backend) the method is absent, and every RPC the web client sends — the api proxy's request correlation ids, the connection plugin's generic channels, the conversation composer's draft attachment ids — would throw `TypeError: crypto.randomUUID is not a function` before reaching the host. `crypto.getRandomValues` is available wherever a `crypto` object exists at all: browsers on both origin classes and Node ≥ 19 (`globalThis.crypto`). [Agent Note](../../../.agents/notes/implemented/bug-fix/2026-08-17-insecure-origin-uuid.md).

It is a **library, not a service or plugin**: no `ctx`, registers nothing, holds no state. Any code that mints browser-reachable ids uses this instead of bare `crypto.randomUUID`.

## API

```ts
import { randomUuid } from '@deepseek-ai/dsh-random-uuid'
```

| Export | Role |
|---|---|
| `randomUuid()` | RFC 4122 v4 UUID from `globalThis.crypto.getRandomValues`; sets the version and variant bits over the random bytes. |

Host-only code with no browser reach keeps using `randomUUID` from `node:crypto`, which is always present there.

## Model Experience

None. This package is never named in, nor shapes the content of, a model request.

#### KV Cache effect

None; no request prefix changes.

## Known Limitations and Deferred Work

- **Randomness only** — ids carry no ordering or monotonicity; anything needing sort keys derives them elsewhere.
- **Requires a `crypto` global** — environments without one (older browsers, exotic runtimes) throw on call; every supported runtime of this repository exposes it.
