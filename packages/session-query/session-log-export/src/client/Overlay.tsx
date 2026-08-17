// SessionLogDownloadOverlay: the download dialog's one global mount. The
// controller state is keyed per Session and the dialog targets the current
// one; the frame's overlay layer keeps it above every column and independent
// of which trigger subtree (header capsule or mobile drawer foot) is mounted.

import type { ReactNode } from 'react'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import { SessionLogDownloadDialog } from './Dialog.tsx'
import type { SessionLogDownloadDialogInjected } from './Dialog.tsx'

/** Overlay entry props: root-scoped runtime + inject face (controller hook bound) + locale seat. */
export type SessionLogDownloadOverlayProps =
  & PropsRuntime<'shell.overlay'>
  & InjectFace<SessionLogDownloadOverlayInjected>
  & PropsLocale<'session-log-download'>

/** Inject face of the overlay registration (same controller verbs as the triggers). */
export type SessionLogDownloadOverlayInjected = SessionLogDownloadDialogInjected

/**
 * Render the global download dialog for the current Session.
 * @param props - root runtime (sessions hook) + controller verbs, bound state hook, and copy.
 * @returns the dialog, or nothing while no Session is current.
 */
export function SessionLogDownloadOverlay(props: SessionLogDownloadOverlayProps): ReactNode {
  const sessionId = props.useSessions(s => s.current)
  if (sessionId === undefined) return null
  return (
    <SessionLogDownloadDialog
      sessionId={sessionId}
      useSessionLogDownload={props.useSessionLogDownload}
      dismiss={props.dismiss}
      t={props.t}
    />
  )
}
