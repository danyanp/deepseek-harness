/**
 * Three-column shell frame, registered into the built-in 'root' slot (the web
 * shell renders only 'root'). Owns the grid tracks (sidebar | center |
 * details), the drag handles (pointer capture + rAF throttle), the concession
 * chain (columns.ts), and the child-slot render decisions: the sidebar slot
 * renders HERE with live parameters from the concession solve, and the
 * session-aware occupants render in fixed column positions; strict entries
 * gate themselves on current-session availability while session-maybe
 * entries retain identity. In mobile mode (viewport width at or below
 * MOBILE_VIEWPORT_MAX, or height at/below MOBILE_LANDSCAPE_HEIGHT_MAX —
 * phones held sideways): no rail and no drag handles — the center column is
 * full-bleed, the sidebar renders as a transform-slid overlay drawer behind
 * the conversation header's navigation seat (scrim-dismissed, auto-closed on
 * navigation), and details renders as a full-screen sheet. Pure component:
 * everything arrives through the framework shares — zero cordis or framework
 * imports, zero self-made hooks.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import type { PropsRenderSlots, PropsRuntime, PropsStore } from '@deepseek-ai/dsh-client-ui-slots'
import { computeColumns, MOBILE_LANDSCAPE_HEIGHT_MAX, MOBILE_VIEWPORT_MAX, SIDEBAR_AUTO_COLLAPSE, SIDEBAR_COLLAPSED, SIDEBAR_DEFAULT } from './columns.ts'
import type { createLayoutStore } from './stores.ts'
import css from './AppFrame.module.css'

/** Full composed props: runtime share + child-slot render share + store share. */
export type AppFrameProps =
  & PropsRuntime<'root'>
  & PropsRenderSlots<'sidebar' | 'conversation' | 'details' | 'shell.overlay'>
  & PropsStore<ReturnType<typeof createLayoutStore>>

/** Center column grid item (session-body building block). */
function CenterColumn(props: { children?: ReactNode }) {
  return <div className={css.centerCol}>{props.children}</div>
}

/** Details column grid item; width 0 keeps the subtree mounted (never unmount on close). */
function DetailsColumn(props: { children?: ReactNode }) {
  return <div className={css.detailsCol}>{props.children}</div>
}

/**
 * One drag handle: pointer capture, rAF-throttled dx reports against the drag-start origin.
 * `side` keys the hover-reveal CSS to the owning column.
 */
function DragHandle(props: { side: 'sidebar' | 'details'; left: number; onStart: () => void; onDrag: (dx: number) => void; onEnd: () => void }) {
  const [dragging, setDragging] = useState(false)
  const origin = useRef(0)
  const latest = useRef(0)
  const frame = useRef<number | null>(null)
  const callbacks = useRef({ onStart: props.onStart, onDrag: props.onDrag, onEnd: props.onEnd })
  callbacks.current = { onStart: props.onStart, onDrag: props.onDrag, onEnd: props.onEnd }

  const onPointerDown = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    origin.current = e.clientX
    latest.current = e.clientX
    callbacks.current.onStart()
    setDragging(true)
  }, [])
  const onPointerMove = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
    latest.current = e.clientX
    frame.current ??= requestAnimationFrame(() => {
      frame.current = null
      callbacks.current.onDrag(latest.current - origin.current)
    })
  }, [])
  const onPointerUp = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
    e.currentTarget.releasePointerCapture(e.pointerId)
    if (frame.current !== null) { cancelAnimationFrame(frame.current); frame.current = null }
    callbacks.current.onDrag(latest.current - origin.current)
    setDragging(false)
    callbacks.current.onEnd()
  }, [])

  return (
    <div
      className={css.handle}
      style={{ left: props.left }}
      data-side={props.side}
      data-dragging={dragging || undefined}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
    />
  )
}

/** The three-column frame (see module doc). */
export function AppFrame({
  useStore,
  useSessions,
  actions,
  renderSlot,
}: AppFrameProps) {
  const panels = useStore(s => s)
  const detailsSession = useSessions((s) => {
    const current = s.current
    return current !== undefined && s.byId[current]?.blank === false ? current : undefined
  })
  const frameRef = useRef<HTMLDivElement | null>(null)
  const [viewport, setViewport] = useState(() => window.innerWidth)
  // Landscape phones: the frame is wide but short; the mobile mode decision
  // reads both box dimensions off the same resize observer.
  const [frameHeight, setFrameHeight] = useState(() => window.innerHeight)

  const lastSession = useRef(detailsSession)
  useLayoutEffect(() => {
    if (detailsSession === undefined) return
    if (lastSession.current !== undefined && lastSession.current !== detailsSession) {
      actions.closeDetails()
    }
    lastSession.current = detailsSession
  }, [actions, detailsSession])

  // Track the frame's own box (not the window): rAF-throttled ResizeObserver.
  useEffect(() => {
    const el = frameRef.current
    /* v8 ignore next -- the ref is always attached by effect time: the frame div renders unconditionally. */
    if (el === null) return
    let raf: number | null = null
    const observer = new ResizeObserver(() => {
      raf ??= requestAnimationFrame(() => {
        raf = null
        const rect = el.getBoundingClientRect()
        const width = rect.width
        if (width > 0) setViewport(width)
        if (rect.height > 0) setFrameHeight(rect.height)
      })
    })
    observer.observe(el)
    return () => {
      observer.disconnect()
      if (raf !== null) cancelAnimationFrame(raf)
    }
  }, [])

  // Narrow viewports auto-collapse the sidebar; the store mirror keeps
  // toggleSidebar's semantics right (narrow toggles flip the manual
  // re-expand override, stores.ts). Collapsed is decided here, so the
  // solver stays breakpoint-free: a narrow re-expand passes the preference
  // (or the default when the wide preference is closed) and the center
  // absorbs the squeeze.
  const narrow = viewport < SIDEBAR_AUTO_COLLAPSE
  useEffect(() => { actions.setNarrow(narrow) }, [actions, narrow])
  const sidebarCollapsed = narrow ? !panels.narrowExpanded : panels.sidebar === 0
  const sidebarPreference = sidebarCollapsed
    ? 0
    : panels.sidebar === 0 ? SIDEBAR_DEFAULT : panels.sidebar
  const cols = computeColumns(viewport, sidebarPreference, detailsSession === undefined ? 0 : panels.details)
  const colsRef = useRef(cols)
  colsRef.current = cols

  // Mobile mode (viewport width at/below MOBILE_VIEWPORT_MAX — phones held
  // tall — or height at/below MOBILE_LANDSCAPE_HEIGHT_MAX — phones held
  // sideways): the center column is full-bleed (all three tracks pin to
  // zero-width side columns), the sidebar renders as a transform-slid
  // overlay drawer opened from the conversation header's navigation seat,
  // and details as a full-screen sheet. The solver's clamped preference
  // still feeds the drawer's width; the drawer keeps at least
  // SIDEBAR_COLLAPSED of scrim for dismissal.
  const mobile = viewport <= MOBILE_VIEWPORT_MAX || frameHeight <= MOBILE_LANDSCAPE_HEIGHT_MAX
  const drawerOpen = mobile && panels.narrowExpanded
  const mobileDetailsOpen = mobile && panels.details > 0 && detailsSession !== undefined
  const drawerWidth = Math.max(SIDEBAR_COLLAPSED, Math.min(cols.sidebar, viewport - SIDEBAR_COLLAPSED))
  const sidebarWidth = mobile ? (drawerOpen ? drawerWidth : SIDEBAR_COLLAPSED) : cols.sidebar
  const detailsOpen = mobile ? mobileDetailsOpen : cols.details > 0

  // The raw current-session id drives the drawer's navigation close: unlike
  // detailsSession it also moves when the target is a blank session.
  const currentSession = useSessions(s => s.current)
  const lastCurrent = useRef(currentSession)
  useEffect(() => {
    if (lastCurrent.current !== undefined && lastCurrent.current !== currentSession && drawerOpen) {
      actions.setNarrowExpanded(false)
    }
    lastCurrent.current = currentSession
  }, [actions, currentSession, drawerOpen])

  // The drag base is the rendered width captured at drag start (grabbing a
  // concession-clamped panel must not jump back to the stored preference);
  // it stays frozen for the whole gesture so dx deltas do not compound.
  const sidebarBase = useRef(0)
  const detailsBase = useRef(0)
  // Track-level transitions pause for the whole gesture: eased tracks would
  // detach the column edge from the pointer (AppFrame.module.css).
  const [dragging, setDragging] = useState(false)
  const onDragEnd = useCallback(() => { setDragging(false) }, [])
  const onSidebarStart = useCallback(() => { sidebarBase.current = colsRef.current.sidebar; setDragging(true) }, [])
  const onDetailsStart = useCallback(() => { detailsBase.current = colsRef.current.details; setDragging(true) }, [])
  const onSidebarDrag = useCallback((dx: number) => {
    actions.setSidebar(sidebarBase.current + dx)
  }, [actions])
  const onDetailsDrag = useCallback((dx: number) => {
    actions.setDetails(detailsBase.current - dx)
  }, [actions])
  const onBackdropClick = useCallback(() => { actions.setNarrowExpanded(false) }, [actions])

  return (
    <div
      ref={frameRef}
      className={css.frame}
      style={{
        gridTemplateColumns: mobile
          ? '0px minmax(0, 1fr) 0px'
          : `${cols.sidebar}px minmax(0, 1fr) ${cols.details}px`,
        // The mobile drawer's fixed column reads its width here (one source:
        // the TS constant, not a CSS twin). Wide mode leaves it unset.
        ...(mobile ? { '--dsh-sidebar-col-width': `${sidebarWidth}px` } as CSSProperties : {}),
      }}
      data-sidebar-collapsed={sidebarCollapsed || undefined}
      data-details-collapsed={!detailsOpen || undefined}
      data-dragging={dragging || undefined}
      data-mobile={mobile || undefined}
      data-mobile-drawer={drawerOpen || undefined}
      data-mobile-details={mobileDetailsOpen || undefined}
    >
      {/* Drawer dismiss scrim (mobile only): same mask recipe as the settings
          overlay. The details sheet covers it fully and carries its own close
          control, so the scrim serves the drawer alone. The drawer's opening
          control lives in the conversation header (conversation.nav seat). */}
      {drawerOpen && (
        <div className={css.mobileBackdrop} aria-hidden="true" onClick={onBackdropClick} />
      )}
      <div className={css.sidebarCol}>
        {/* Render-site slot call with live concession output: a closed
            sidebar keeps the mounted slot at the compact-rail width, and the
            component sees its rendered state as owner params decided here
            (collapsed follows the resolved rail, so a derived auto-collapse
            renders the rail UI too). */}
        {renderSlot('sidebar', {
          collapsed: sidebarCollapsed,
          width: sidebarWidth,
        })}
      </div>
      <>
        {/* Both column occupants stay at fixed tree positions from first
            paint — no loading gate: a bare status line reads worse than
            the shell's own pending rendering. The conversation
            is session-maybe; the strict details entry naturally renders
            empty while no session is current. */}
        <CenterColumn>{renderSlot('conversation', {})}</CenterColumn>
        <DetailsColumn>{renderSlot('details', {})}</DetailsColumn>
      </>
      <div className={css.overlayLayer} data-shell-overlay>
        {renderSlot('shell.overlay', {})}
      </div>
      {/* The collapsed rail is fixed-width: no resize handle while closed.
          Mobile has no resizable tracks at all: the drawer overlays and the
          details sheet is full-screen. */}
      {!mobile && !sidebarCollapsed && <DragHandle side="sidebar" left={cols.sidebar} onStart={onSidebarStart} onDrag={onSidebarDrag} onEnd={onDragEnd} />}
      {!mobile && cols.details > 0 && <DragHandle side="details" left={viewport - cols.details} onStart={onDetailsStart} onDrag={onDetailsDrag} onEnd={onDragEnd} />}
    </div>
  )
}
