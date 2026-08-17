# Agent Note: The web frame adapts to phones by overlaying, not squeezing

Status: implemented

English | [中文](2026-08-15-web-mobile-frame.zh.md)

## Problem

The three-column AppFrame assumed a desktop window. On a 390px phone the auto-collapse rail consumed 56px and a manual sidebar expand dropped the conversation to ~126px; opening tool details squeezed the center to ~34px (or auto-closed it outright); drag handles competed with touch scrolling; the settings modal rendered its 188px nav rail beside a ~150px content column; `height: 100%` tracked the largest-possible viewport, so the composer could sit behind mobile browser toolbars; and notched screens had no safe-area clearance anywhere.

## Decision

The adaptation is frame-owned and breakpoint-driven, mirroring how `SIDEBAR_AUTO_COLLAPSE` already worked: a second contract constant `MOBILE_VIEWPORT_MAX` (767, deepsuite MD minus one) switches AppFrame into mobile mode, decided in the component exactly like the narrow flag so the concession solver stays breakpoint-free.

- **Tracks pin to zero, the center goes full-bleed, overlays layer.** In mobile mode the grid template is always `0px | full center | 0px`: no rail mounts at all. The sidebar renders as a fixed-position overlay drawer (`.frame[data-mobile] .sidebarCol`) slid off-screen by `transform` while closed — transform, not width, carries the slide so the drawer content never reflows mid-gesture — dismissed by a scrim and auto-closed when the current session id changes; details renders as a full-screen sheet (`.frame[data-mobile-details]`) driven by the same stored preference the wide mode uses. No drag handles mount. Because the columns become `position: fixed`, they escape the frame's overflow clip — safe today because no ancestor between the frame and the viewport carries a transform (the composer's flex-not-transform decision documents the same hazard); the in-flow center column keeps an explicit `grid-column: 2` so auto-placement cannot drop it into a zero-width side track.
- **The drawer trigger renders through the conversation's `conversation.nav` seat.** ui-conversation declares and renders the seat (a `NavTrigger` button whose toggle verb rides `ctx.layout`); the conversation root is session-maybe, so one seat covers both the active header's top row (beside the centered title, in the root's mobile grid) and the blank hero's own row. The first cut floated a frame-owned button over the content; it overlaid the transcript, joined the z-index ladder, and forced a header-clearance variable — all three costs vanished when the trigger became inline chrome.
- **State reuses the narrow pair.** The drawer is `narrowExpanded` — mobile is strictly below the auto-collapse breakpoint, so `toggleSidebar` already flips it and no new toggle semantics exist. One primitive action was added, `setNarrowExpanded(open)`, because the drawer's navigation close needs a direct write where a toggle would force the drawer open first. `setNarrow` keeps dropping the override on every breakpoint crossing, so a stale write while wide cannot leak into the narrow regime.
- **The drawer width keeps one source.** AppFrame writes the rendered column width into a `--dsh-sidebar-col-width` custom property (clamped preference, capped at viewport minus the 56px scrim minimum); CSS reads it rather than restating 280 in a sheet.
- **Viewport contract changes live at the shell.** `apps/web/index.html` gains `viewport-fit=cover` (safe areas become addressable) and `interactive-widget=resizes-content` (Chromium resizes the layout under the soft keyboard); the shell's `base.css` puts `html` on `100dvh` behind an `@supports` so the app tracks the visible viewport. Safe-area insets are consumed where geometry is owned: the frame's fixed columns and floating trigger, the conversation header's top pad (`max()` with the existing 12px), and the composer seat's bottom pad (covers the input card and takeover panels alike).
- **The settings modal goes near-full-bleed below 720px** — the nav rail becomes a horizontal scroll row above the content (with `min-height: 0` on the content column: a column-direction flex item without it refuses to shrink, so the options area grows past the panel and gets clipped instead of scrolling), the panel insets 12px, because the 188px rail plus centered modal cannot coexist at phone width.

## Alternatives considered

- **A hamburger menu button in the session-scoped header alone** — rejected: the strict header unmounts on the blank hero (the cold-start screen where workspace picking happens). The seat went to the session-maybe conversation ROOT instead: it renders beside the header's title row while active and above the hero stack while blank, one declaration covering both.
- **Keeping the 56px rail in flow as the drawer trigger** — shipped first, then dropped: the rail spent 14% of a 390px viewport on six icon controls and kept the conversation off full-bleed; product review found it unfriendly on phones. The drawer already carried every control the rail duplicated.
- **Making mobile mode a solver output** — rejected: the concession chain's contract is center-minimum negotiation between columns; mobile has nothing to negotiate (both panels overlay), so the decision stays in AppFrame beside the narrow flag.
- **`visualViewport`-driven keyboard compensation** — deferred: Chromium is covered by the meta flag and iOS pans acceptably today; a JS compensation layer would add a reactive source outside the framework's hook seats for one platform's residual offset.

## Consequences

- The center column owns the full viewport on phones, in any panel state; the sidebar and details stay reachable on touch devices as overlays.
- Wide-mode behavior is untouched below the layout package: same solver, same store fields, same owner props — the sidebar occupant renders wide drawer content because AppFrame passes `collapsed: false` with the drawer width, which is what it already rendered for a narrow re-expand; while closed it keeps the (hidden) rail posture.
- Package tests pin the mobile tracks, drawer/scrim lifecycle, navigation close, and breakpoint crossings (`app-frame.client.spec.tsx`); the keyless e2e `apps/web/tests/mobile-layout.e2e.ts` drives the real engine at 390px for the geometry relations and scrim dismissal. The landscape rule (height at or below `MOBILE_LANDSCAPE_HEIGHT_MAX`) folds wide-but-short phone viewports into the same mode.
- Drawer geometry remains transient with the rest of the panel store; reload returns to the closed trigger state.
