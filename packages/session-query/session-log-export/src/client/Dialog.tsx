import type { ObservableSnapshot, SessionId } from '@deepseek-ai/dsh-client-runtime/client'
import { Button, Modal } from '@deepseek-ai/dsh-client-ui-primitives'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type { SessionLogDownloadState } from './controller.ts'
import { NS } from './locales.ts'

/** Browser operations and state injected into the Session Header contribution. */
export interface SessionLogDownloadDialogInjected {
  hooks: { sessionLogDownload: ObservableSnapshot<SessionLogDownloadState> }
  request: (sessionId: SessionId) => Promise<void>
  dismiss: (sessionId: SessionId) => void
}

export type SessionLogDownloadDialogProps =
  PropsRuntime<'conversation.session.header.utilities'>
  & PropsLocale<typeof NS>
  & InjectFace<SessionLogDownloadDialogInjected>

/** The modal's consumed subset: what any mount site must supply. The
 * session-scoped registration satisfies it through its full composed props;
 * the root-scoped sidebar-foot mount supplies the same members from its own
 * shares (the dialog renders no session-scoped chrome). */
export interface SessionLogDownloadDialogCoreProps {
  /** Session whose download state the modal reads. */
  sessionId: SessionId
  /** Bound controller-state selector hook (the inject hooks compartment). */
  useSessionLogDownload: InjectFace<SessionLogDownloadDialogInjected>['useSessionLogDownload']
  /** Close the modal for the session. */
  dismiss: (sessionId: SessionId) => void
}

/**
 * Modal shared by the Session Header button, the sidebar-foot row, and this
 * browser's `/export` command. The parameter is the consumed subset: the
 * session-scoped registration's full composed props assign to it, and the
 * root-scoped foot mount supplies the same members from its own shares.
 * @param props - bound controller state, the dismiss verb, and localized copy.
 * @returns the modal portal contribution.
 */
export function SessionLogDownloadDialog(props: SessionLogDownloadDialogCoreProps & PropsLocale<typeof NS>) {
  const { sessionId, useSessionLogDownload, dismiss, t } = props
  const entry = useSessionLogDownload(state => state.bySession[String(sessionId)])

  const status = entry?.status
  const open = entry?.open === true
  const error = status === 'error' ? entry?.error || t('dialog.commandFailed') : null
  const title = status === 'downloading'
    ? t('dialog.preparingTitle')
    : status === 'success' ? t('dialog.successTitle') : t('dialog.errorTitle')
  const description = status === 'downloading'
    ? t('dialog.preparingDescription')
    : status === 'success' ? t('dialog.successDescription') : error ?? t('dialog.commandFailed')

  return (
    <Modal
      open={open}
      onClose={() => { dismiss(sessionId) }}
      title={title}
      description={description}
      closeLabel={t('dialog.close')}
      footer={<Button variant="primary" onClick={() => { dismiss(sessionId) }}>{t('dialog.close')}</Button>}
    />
  )
}
