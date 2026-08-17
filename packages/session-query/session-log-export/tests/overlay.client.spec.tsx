// @vitest-environment jsdom
/**
 * SessionLogDownloadOverlay spec: the download dialog's one global mount.
 * Root scope — the current Session id arrives through the standard sessions
 * hook stub, controller verbs through the inject face stub. Asserts the
 * dialog renders for a current Session, nothing for none, and closes
 * through the dismiss verb.
 */
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useSyncExternalStore } from 'react'
import type { SessionId } from '@deepseek-ai/dsh-client-runtime/client'
import { SessionLogDownloadController } from '../src/client/controller.ts'
import { SessionLogDownloadOverlay } from '../src/client/Overlay.tsx'
import { en } from '../src/client/locales.ts'

const SID = 'session-export-overlay' as SessionId
const selected = { current: SID as SessionId | undefined }

function bind(controller: SessionLogDownloadController) {
  return function useSessionLogDownload<T>(selector: (state: ReturnType<typeof controller.store.getSnapshot>) => T): T {
    return useSyncExternalStore(
      listener => controller.store.subscribe(listener),
      () => selector(controller.store.getSnapshot()),
    )
  }
}

function mount(current: SessionId | undefined) {
  const controller = new SessionLogDownloadController(async () => new Response('zip'), vi.fn())
  const request = vi.fn((sessionId: SessionId) => controller.download(sessionId))
  const dismiss = vi.fn((sessionId: SessionId) => { controller.dismiss(sessionId) })
  const view = render(
    <SessionLogDownloadOverlay
      useSessions={((selector: (s: { current: SessionId | undefined }) => unknown) => selector({ current })) as never}
      useWorkspaces={((selector: (s: { items: [] }) => unknown) => selector({ items: [] })) as never}
      useSessionLogDownload={bind(controller)}
      request={request}
      dismiss={dismiss}
      t={(key: string): string => (en as Record<string, string>)[key] ?? key}
    />,
  )
  return { controller, request, dismiss, view }
}

afterEach(() => {
  cleanup()
  selected.current = SID
})

describe('SessionLogDownloadOverlay', () => {
  it('renders the download dialog for the current Session once a download settles', async () => {
    const b = mount(SID)
    void b.controller.download(SID)
    expect(await b.view.findByRole('dialog', { name: 'Session download started' })).toBeTruthy()
    fireEvent.click(b.view.getAllByRole('button', { name: 'Close' })[0]!)
    await waitFor(() => { expect(b.dismiss).toHaveBeenCalledWith(SID) })
  })

  it('renders nothing while no Session is current', () => {
    const b = mount(undefined)
    expect(b.view.container.firstElementChild).toBeNull()
  })
})
