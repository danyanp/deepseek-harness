# Agent Note: Mint browser-reachable UUIDs from getRandomValues

Status: implemented

English | [中文](2026-08-17-insecure-origin-uuid.zh.md)

## Problem

Browsers expose `crypto.randomUUID` only in secure contexts: on an insecure origin the method does not exist. Plain-HTTP deployments are supported — the frpc tunnel backend publishes exactly such an authority — and there every RPC the web client sends threw `TypeError: crypto.randomUUID is not a function` before reaching the host: `AbstractApiClient.mintRpcId` minted its correlation id with a bare `crypto.randomUUID()` call, so the whole main API surface failed (settings showed "provider catalog failed to load", the session list stayed empty), and the conversation composer's draft attachment ids failed the same way. `ede278d0c7` had already fixed this shape for the connection plugin's generic RPC channels, but the fix lived as a private copy inside `client/connection` and the two other call sites were missed.

## Decision

`@deepseek-ai/dsh-random-uuid` (`packages/util/random-uuid`) owns one `randomUuid()`: an RFC 4122 v4 UUID built from `crypto.getRandomValues`, which browsers expose on both origin classes and Node ≥ 19 exposes as `globalThis.crypto`. All three browser-reachable minting sites use it: the api proxy's `mintRpcId`, the connection plugin's generic channels and fixtures, and the conversation composer's draft attachments. The package joins the client bundle purity gate's `INLINE_SAFE` list (`packages/client/tsdown.client.ts`): a pure function shares no runtime identity, the property that category exists for. The standing constraint: code that mints a browser-reachable id must not call `crypto.randomUUID` directly; host-only code keeps `randomUUID` from `node:crypto`, which always exists there.

## Alternatives considered

**Keep the private copy in `client/connection` and duplicate it into the other two packages.** Rejected: one function with three copies violates symmetry, and the copies would drift exactly the way the original fix failed to propagate.

**Place the shared helper in `dsh-host-apiproxy`.** Rejected: `client/connection` already depends on `apiproxy`, and `ui-conversation` must not take a plugin-to-plugin value import into its bundle; the dependency-free `packages/util/` group is the only acyclic home all three consumers can reach.

**Inline `crypto.randomUUID?.() ?? fallback` at each call site.** Rejected: it scatters the same fallback across three packages instead of testing it once, and the optional-call form hides from type checking that the fallback is the load-bearing path on insecure origins.

**Require TLS termination in front of frpc instead.** Rejected: plain-HTTP forwarding is a supported mode of the tunnel backend, so browser-side platform compatibility is the client's responsibility; the transport-confidentiality recommendation in the tunnel README stands on its own and is unaffected.

## Consequences

The frpc backend's plain-HTTP deployments serve a working web UI again. Insecure-origin minting is enforced by unit tests at the utility and at both previously broken call sites (stubbing `crypto` down to `getRandomValues` only), so the regression the misleading "browser + Node ≥19" comment invited cannot silently return. New browser-reachable id minting has exactly one home and one test suite.
