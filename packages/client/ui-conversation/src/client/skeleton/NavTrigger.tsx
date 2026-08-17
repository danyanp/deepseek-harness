// NavTrigger: the mobile navigation control — one inline button that opens
// the sidebar drawer through the layout service. Rendered at the session
// header's first zone or the hero's top row; the shell gates the seat to the
// mobile frame mode. Pure component: the toggle callback and the accessible
// name arrive through the inject face and the locale seat.

import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import { IconPanelLeftOutline16 } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ConversationNavOwnerProps } from '../contract/slots.ts'
import css from './NavTrigger.module.css'

/** Injected share: the drawer toggle through ctx.layout. */
export type NavTriggerInjected = {
  /** Toggle the sidebar drawer (opens the mobile overlay sidebar). */
  toggleSidebar: () => void
}

/** Full component props: nav owner share + inject face + locale seat. */
export type NavTriggerProps =
  & PropsRuntime<'conversation.nav'>
  & ConversationNavOwnerProps
  & NavTriggerInjected
  & PropsLocale<'conversation'>

/**
 * Render the mobile navigation trigger button.
 * @param props.toggleSidebar - layout toggle verb (ctx.layout).
 * @param props.t - locale seat (the trigger's accessible name).
 * @returns the trigger button element.
 */
export function NavTrigger({ toggleSidebar, t }: NavTriggerProps) {
  return (
    <button
      type="button"
      className={css.trigger}
      aria-label={t('nav.open')}
      onClick={() => { toggleSidebar() }}
    >
      <IconPanelLeftOutline16 size={18} />
    </button>
  )
}
