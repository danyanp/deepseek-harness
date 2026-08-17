// SidebarFooterAction: the drawer-foot Session export capsule (mobile frame
// mode only — the desktop header's utilities capsule owns the verb there).
// The download dialog stays the header registration's: it portals to the
// document body, so it renders above the hidden mobile utilities row. The
// export target is the current Session, read through the standard global
// sessions hook (no row while none is current).

import type { ReactNode } from 'react'
import clsx from 'clsx'
import { IconDownloadOutline16 } from '@deepseek-ai/dsh-client-ui-primitives'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type { SidebarFooterActionOwnerProps } from '@deepseek-ai/dsh-client-ui-sidebar/client'
import type { SessionLogDownloadDialogInjected } from './Dialog.tsx'
import css from './SidebarFooterAction.module.css'

/** Full foot-row props: root-scoped runtime + the sidebar width owner share + inject face (controller hook bound) + locale seat. */
export type SessionLogSidebarFooterActionProps =
  & PropsRuntime<'sidebar.footer.action'>
  & SidebarFooterActionOwnerProps
  & InjectFace<SessionLogDownloadDialogInjected>
  & PropsLocale<'session-log-download'>

/**
 * Render the drawer-foot export row (icon-only in the rail-foot variant).
 * @param props - inject face (download verbs + the bound controller hook), sidebar width flag, sessions hook, and localized copy.
 * @returns the foot action button, or nothing while no Session is current.
 */
export function SessionLogSidebarFooterAction(props: SessionLogSidebarFooterActionProps): ReactNode {
  const sessionId = props.useSessions(s => s.current)
  // The bound controller hook subscribes through the id it is handed; a
  // missing id selects undefined without touching the store.
  const entry = props.useSessionLogDownload(state =>
    sessionId === undefined ? undefined : state.bySession[String(sessionId)])
  if (sessionId === undefined) return null
  const busy = entry?.status === 'downloading'
  const label = props.t('foot.label')
  return (
    <button
      type="button"
      className={clsx(css.row, props.wide && css.rowWide)}
      disabled={busy}
      aria-busy={busy}
      aria-label={label}
      onClick={() => { void props.request(sessionId) }}
    >
      <IconDownloadOutline16 size={props.wide ? 16 : 18} />
      {props.wide && <span className={css.label}>{label}</span>}
    </button>
  )
}
