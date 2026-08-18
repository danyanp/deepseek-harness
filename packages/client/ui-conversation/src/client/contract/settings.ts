/** Settings-section contracts for the conversation package's view navigation. */

import type { SessionId } from '@deepseek-ai/dsh-client-runtime/client'
import type { ViewTab } from './views.ts'

/** Injected share of the view-navigation settings section. */
export interface ViewNavInjected {
  /** Registered conversation views in display order, read fresh per call. */
  views: { list: () => readonly ViewTab[] }
  /** Navigate the given session to a registered view id (the chat store's view write). */
  navigate: (sessionId: SessionId, view: string) => void
}
