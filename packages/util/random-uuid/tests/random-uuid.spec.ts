import { afterEach, describe, expect, it, vi } from 'vitest'
import { randomUuid } from '@deepseek-ai/dsh-random-uuid'

describe('randomUuid', () => {
  it('emits RFC 4122 version 4 UUIDs', () => {
    expect(randomUuid()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
  })

  it('mints distinct ids per call', () => {
    expect(randomUuid()).not.toBe(randomUuid())
  })

  it('works on a crypto without secure-context randomUUID', () => {
    vi.stubGlobal('crypto', {
      getRandomValues(bytes: Uint8Array) {
        return bytes.fill(0)
      },
    })
    try {
      expect(randomUuid()).toBe('00000000-0000-4000-8000-000000000000')
    } finally {
      vi.unstubAllGlobals()
    }
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })
})
