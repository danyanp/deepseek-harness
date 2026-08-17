// HeaderMoreMenu: the mobile header's view switcher surface. The header's
// view tabs collapse into this menu on narrow columns; rows stay live
// controls (activation dispatches through the chat store). Open state is
// component-local viewing state; the surface anchors to the ⋯ trigger and
// closes on outside pointer-down, Escape, or a row activation.

import { useEffect, useRef, useState } from 'react'
import type { ReactElement } from 'react'
import clsx from 'clsx'
import css from './HeaderMoreMenu.module.css'

/** Icon id drawn by this menu's own inline glyphs (16px stroke set). */
export type MenuIcon = 'chat' | 'traj'

/** One view row: the tab's resolved label plus its activation and selection. */
export interface MenuViewRow {
  /** Stable row key (the view id). */
  key: string
  /** Localized tab label. */
  label: string
  /** Row glyph: the chat bubble or the trajectory chain. */
  icon: MenuIcon
  /** Whether this view is the active one (check mark + weight). */
  selected: boolean
  /** Switch the session to this view. */
  activate: () => void
}

/** Glyph registry: same 1.5 stroke grid for every row. */
const ICON_PATHS: Record<MenuIcon, ReactElement> = {
  chat: <path d="M2.5 3.5h11v7h-6l-3 2.5v-2.5h-2z" />,
  traj: <><circle cx="3" cy="3.5" r="1.3" /><circle cx="8" cy="8" r="1.3" /><circle cx="13" cy="12.5" r="1.3" /><path d="M4 4.5 7 7M9 9l3 2.5" /></>,
}

/**
 * Render the mobile header's view menu: the ⋯ trigger plus its anchored
 * surface listing the session's views. Pure presentation — the caller
 * supplies the rows; a row click activates its view and closes.
 * @param props.rows - one row per registered conversation view.
 * @param props.label - accessible name of the ⋯ trigger.
 * @param props.groupLabel - caption above the view rows.
 * @returns the trigger button and, while open, the menu surface.
 */
export function HeaderMoreMenu(props: { rows: readonly MenuViewRow[]; label: string; groupLabel: string }) {
  const [open, setOpen] = useState(false)
  const anchor = useRef<HTMLButtonElement | null>(null)
  const surface = useRef<HTMLDivElement | null>(null)

  // Outside pointer-down and Escape close; the surface is portaled nowhere,
  // so "outside" is decided by DOM containment on both live refs.
  useEffect(() => {
    if (!open) return
    const onPointerDown = (e: PointerEvent): void => {
      const target = e.target
      if (target instanceof Node
        && !anchor.current?.contains(target)
        && !surface.current?.contains(target)) {
        setOpen(false)
      }
    }
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  // Anchor the surface under the trigger, clamped to the viewport: the card
  // is position:fixed, so the placement is written as inline coordinates at
  // open time (the header does not scroll while the menu is open).
  useEffect(() => {
    if (!open || anchor.current === null || surface.current === null) return
    const triggerRect = anchor.current.getBoundingClientRect()
    const menuRect = surface.current.getBoundingClientRect()
    const left = Math.min(
      Math.max(8, triggerRect.right - menuRect.width),
      window.innerWidth - menuRect.width - 8,
    )
    surface.current.style.left = `${Math.round(left)}px`
    surface.current.style.top = `${Math.round(triggerRect.bottom + 6)}px`
  }, [open])

  return (
    <>
      <button
        ref={anchor}
        type="button"
        className={css.trigger}
        aria-label={props.label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => { setOpen(value => !value) }}
      >
        <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden>
          <circle cx="3" cy="8" r="1.7" /><circle cx="8" cy="8" r="1.7" /><circle cx="13" cy="8" r="1.7" />
        </svg>
      </button>
      {open && (
        <div ref={surface} className={css.menu} role="menu">
          <div className={css.groupLabel}>{props.groupLabel}</div>
          {props.rows.map(row => (
            <button
              key={row.key}
              type="button"
              role="menuitem"
              className={css.row}
              onClick={() => {
                row.activate()
                setOpen(false)
              }}
            >
              <span className={css.icon} aria-hidden>
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5">
                  {ICON_PATHS[row.icon]}
                </svg>
              </span>
              <span className={clsx(css.rowLabel, row.selected && css.rowSelected)}>
                {row.label}
              </span>
              <span className={css.check} data-on={row.selected || undefined} aria-hidden>
                <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M3 8.5l3.2 3L13 4.5" />
                </svg>
              </span>
            </button>
          ))}
        </div>
      )}
    </>
  )
}
