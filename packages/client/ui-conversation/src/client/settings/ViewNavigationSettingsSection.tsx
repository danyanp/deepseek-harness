// ViewNavigationSettingsSection: the settings panel's conversation-view
// navigation page. The mobile top bar carries no view controls (and desktop
// keeps its tab strip), so this section is the shell-independent entry: one
// row per registered view, clicking navigates the CURRENT session to it and
// closes the panel. Navigation verbs, not state display — the active view is
// the session's live fact, owned by the chat store the tab strip writes.

import type { ReactNode } from 'react'
import { IconChevronRightOutline14 } from '@deepseek-ai/dsh-client-ui-primitives'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type { SettingsSectionOwnerProps } from '@deepseek-ai/dsh-client-ui-settings/client'
import type { ViewNavInjected } from '../contract/settings.ts'
import css from './ViewNavigationSettingsSection.module.css'

/** Full section props: root runtime + settings close share + inject face (view ledger + navigation verb) + locale seat. */
export type ViewNavigationSettingsSectionProps =
  & PropsRuntime<'settings.section'>
  & SettingsSectionOwnerProps
  & InjectFace<ViewNavInjected>
  & PropsLocale<'conversation'>

/**
 * Render the view navigation rows (one per registered conversation view).
 * @param props - view ledger and navigation verb (inject), settings close (owner), and locale copy.
 * @returns the section body, or a hint row while no session is current.
 */
export function ViewNavigationSettingsSection(props: ViewNavigationSettingsSectionProps): ReactNode {
  const sessionId = props.useSessions(s => s.current)
  const tabs = props.views.list()
  return (
    <div className={css.body}>
      {sessionId === undefined
        ? <p className={css.hint}>{props.t('view.hintNoSession')}</p>
        : tabs.map(tab => (
          <button
            key={tab.id}
            type="button"
            className={css.row}
            onClick={() => {
              props.navigate(sessionId, tab.id)
              props.close()
            }}
          >
            <span className={css.label}>{tab.label}</span>
            <IconChevronRightOutline14 className={css.chevron} />
          </button>
        ))}
    </div>
  )
}
