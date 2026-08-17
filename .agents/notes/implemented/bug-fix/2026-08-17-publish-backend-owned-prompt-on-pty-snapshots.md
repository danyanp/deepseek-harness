# Agent Note: Publish the backend-owned prompt on PTY session snapshots

Status: implemented

English | [中文](2026-08-17-publish-backend-owned-prompt-on-pty-snapshots.zh.md)

## Problem

`tool-bash-persistent` initialized each shell with `stty -echo; PS1=$'__DSH_PERSISTENT_BASH_PROMPT__ '`, but `terminal-bash` accepts its exact-idle readiness path only when the printable tail after its OSC 133;D marker equals its own controlled `PS1` (`dsh> `). Under the override that equality never held, and the exact-probe path cannot rescue instant commands: it requires observing the shell's foreground group leave and return to a stdin wait, and the 50 ms readiness polls never observe the departure while `pwd` or `ls` runs for a few milliseconds. Every send — the `stty`/`PS1` setup included — therefore settled through the silence fallback `idleSilenceMs + handoffGraceMs` (3.5 s at defaults), and `executeCommand` awaits send settlement before it inspects markers, so every persistent `bash` call cost at least 3.5 s and the first call about 7 s. No test observed this: the stub-backed unit suite replaces backend readiness entirely, and the Loader composition test tuned `idleSilenceMs` down to 100 ms, which turns the same defect into a 200 ms fallback.

## Decision

The controlled prompt is a backend-owned fact carried by the seam, not a value a consumer may install or assume. `TerminalBackendSession` gains optional `prompt`; `TerminalSessionService` publishes it on every session snapshot (spawn result and `list`); `terminal-bash` sets it to `CONTROLLED_PROMPT`. `tool-bash-persistent` never rewrites `PS1` — its setup send only disables echo — and prompt stripping plus the prompt-completion fallback use the prompt the spawn published; a backend without one keeps marker-only detection. A Loader composition test with default idle timing bounds setup plus two commands at 2.5 s, which the per-send 3.5 s regression fails.

## Alternatives considered

**Import `CONTROLLED_PROMPT` from `terminal-bash` into the tool.** Rejected: a Consumer taking a value import from one provider crosses the capability seam and would still pin every other backend to `terminal-bash`'s prompt.

**Add a spawn-request `prompt` parameter the backend installs.** Rejected: a backend that silently ignores the field reproduces the same drift, and fail-loud support declaration is more machinery than publishing one fact the backend already owns.

**Relax `terminal-bash` readiness to accept any prompt text after the marker.** Rejected: the exact-tail equality is the guard against an interactive child that inherits `PROMPT_COMMAND` forging readiness; loosening settled readiness semantics to fix one consumer inverts the ownership.

**Edit the built `dsh-terminal-bash/lib` `CONTROLLED_PROMPT` to equal the tool's prompt (community patch, upstream discussion #2656).** Rejected: it patches a build artifact that the next build overwrites, renames the visible prompt for every PTY consumer, and keeps two definitions that can drift again; the defect was the two definitions, not their values.

## Consequences

Persistent `bash` settles on the backend's exact-idle path; the default-timing composition test completes setup plus two commands well inside its 2.5 s bound. Snapshot consumers see one new optional field — additive, and declared in `tool-terminal`'s model-boundary snapshot schema. A backend that owns no prompt loses prompt stripping and the prompt-completion fallback only; end markers remain authoritative.
