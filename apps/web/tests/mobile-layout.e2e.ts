// Web e2e scenario: the mobile frame mode. At phone widths the frame pins its
// side tracks to zero and the center column goes full-bleed; the sidebar
// renders as a transform-slid overlay drawer behind a floating navigation
// trigger instead of squeezing the conversation, and no resize handles mount.
// Measured against the real engine because the whole subject is box geometry
// — fixed-position overlays, the trigger seat, and the absence of
// document-level horizontal overflow.
//
// Zero model calls: the cold hero boot state drives everything (the trigger
// and the drawer live above any session), so nothing is seeded and no replay
// row mounts. A stray stream would fail loud with NO_ADAPTER.

import type { Browser, Page } from 'playwright'
import { chromium } from 'playwright'
import { afterAll, beforeAll, describe, expect, it, onTestFailed } from 'vitest'
import { launchWebScaffold, watchConsole, type WebScaffold } from './scaffold.ts'
import { saveFailureShot } from './support.ts'

/** Phone-class viewport (CSS px): narrow enough for mobile mode, tall enough
 * for the hero and the drawer. */
const MOBILE_VIEWPORT = { width: 390, height: 844 } as const
/** Default expanded sidebar width the drawer adopts. */
const DRAWER = 280

/** One element's box in viewport coordinates. */
interface Box { x: number; y: number; width: number; height: number }

async function boxOf(page: Page, selector: string): Promise<Box> {
  return await page.locator(selector).first().evaluate((el) => {
    const r = el.getBoundingClientRect()
    return { x: r.x, y: r.y, width: r.width, height: r.height }
  })
}

describe('web e2e: mobile frame mode', () => {
  let scaffold: WebScaffold
  let browser: Browser
  let page: Page
  let tripwire: ReturnType<typeof watchConsole>

  beforeAll(async () => {
    scaffold = await launchWebScaffold({})
    browser = await chromium.launch()
    page = await browser.newPage({ viewport: { ...MOBILE_VIEWPORT }, locale: 'en-US' })
    tripwire = watchConsole(page)
    await page.goto(scaffold.baseUrl, { waitUntil: 'load' })
    await page.waitForSelector('[class*="frame"]', { timeout: 30_000 })
    // First-run disclaimer takeover holds #root inert; dismiss it so the
    // frame's own controls are actionable (navigation-panes precedent).
    const welcome = page.locator('[class*="onboardingOverlay"]')
    if (await welcome.count() > 0) {
      await welcome.getByRole('button').click()
      await welcome.waitFor({ state: 'detached', timeout: 15_000 })
    }
  }, 120_000)

  afterAll(async () => {
    await browser?.close()
    await scaffold?.close()
  })

  it('gives the center column the full viewport with no rail, no drawer, no handles', async () => {
    onTestFailed(() => saveFailureShot(page, 'web-e2e-mobile-layout-tracks'))
    const frame = page.locator('[class*="frame"]')
    expect(await frame.getAttribute('data-mobile')).toBe('true')
    expect(await frame.getAttribute('data-mobile-drawer')).toBeNull()

    const center = await boxOf(page, '[class*="centerCol"]')
    expect(Math.round(center.x)).toBe(0)
    expect(Math.round(center.width)).toBe(MOBILE_VIEWPORT.width)
    expect(Math.round(center.height)).toBe(MOBILE_VIEWPORT.height)

    // The closed drawer is slid off-screen and hidden (subtree stays mounted).
    const sidebar = page.locator('[class*="sidebarCol"]').first()
    expect(await sidebar.evaluate(el => getComputedStyle(el).visibility)).toBe('hidden')
    expect(await sidebar.evaluate(el => getComputedStyle(el).transform)).not.toBe('none')

    // The floating navigation trigger is the only resident chrome, and no
    // resize handles mount; nothing pushes the document past the viewport.
    const seat = page.getByRole('button', { name: 'Open sidebar' })
    expect(await seat.isVisible()).toBe(true)
    expect(await page.locator('[class*="frame"] [class*="handle"]').count()).toBe(0)
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(overflow).toBeLessThanOrEqual(0)
  })

  it('opens the sidebar as a scrim-dismissed overlay drawer that never squeezes the center', async () => {
    onTestFailed(() => saveFailureShot(page, 'web-e2e-mobile-layout-drawer'))
    const frame = page.locator('[class*="frame"]')
    await page.getByRole('button', { name: 'Open sidebar' }).click()
    await expect.poll(() => frame.getAttribute('data-mobile-drawer')).toBe('true')

    // Overlay, not a grid track: the fixed column escapes the frame's clip.
    // The drawer slides in over the slow curve; poll the settled geometry.
    const sidebar = page.locator('[class*="sidebarCol"]').first()
    expect(await sidebar.evaluate(el => getComputedStyle(el).position)).toBe('fixed')
    await expect.poll(async () => Math.round((await boxOf(page, '[class*="sidebarCol"]')).x)).toBe(0)
    await expect.poll(async () => Math.round((await boxOf(page, '[class*="sidebarCol"]')).width)).toBe(DRAWER)
    const drawer = await boxOf(page, '[class*="sidebarCol"]')
    expect(Math.round(drawer.y)).toBe(0)
    expect(Math.round(drawer.height)).toBe(MOBILE_VIEWPORT.height)

    // The center column is untouched — the squeeze mode is mobile-gone.
    const center = await boxOf(page, '[class*="centerCol"]')
    expect(Math.round(center.x)).toBe(0)
    expect(Math.round(center.width)).toBe(MOBILE_VIEWPORT.width)

    // The wide drawer content is live (the brand row rides the expanded state).
    expect(await page.getByRole('button', { name: 'New session' }).first().isVisible()).toBe(true)

    // Scrim dismiss slides the drawer back out and re-seats the trigger.
    await page.locator('[class*="mobileBackdrop"]').click({ position: { x: 370, y: 400 } })
    await expect.poll(() => frame.getAttribute('data-mobile-drawer')).toBeNull()
    await expect.poll(async () => page.locator('[class*="sidebarCol"]').first().evaluate(el => getComputedStyle(el).visibility)).toBe('hidden')
    expect(await page.getByRole('button', { name: 'Open sidebar' }).isVisible()).toBe(true)
    expect(tripwire.pageErrors).toEqual([])
  })

  it('crossing back out of mobile restores the resizable wide layout', async () => {
    onTestFailed(() => saveFailureShot(page, 'web-e2e-mobile-layout-wide'))
    await page.setViewportSize({ width: 1280, height: 800 })
    const frame = page.locator('[class*="frame"]')
    await expect.poll(() => frame.getAttribute('data-mobile')).toBeNull()
    // Wide mode: the sidebar is an in-flow track at its default width (the
    // eased track change animates in; poll the settled width), the floating
    // trigger is gone, and the sidebar handle is back.
    await expect.poll(async () => Math.round((await boxOf(page, '[class*="sidebarCol"]')).width)).toBe(DRAWER)
    const sidebar = await boxOf(page, '[class*="sidebarCol"]')
    expect(Math.round(sidebar.width)).toBe(DRAWER)
    const position = await page.locator('[class*="sidebarCol"]').first().evaluate(el => getComputedStyle(el).position)
    expect(position).not.toBe('fixed')
    const center = await boxOf(page, '[class*="centerCol"]')
    expect(Math.round(center.width)).toBe(1280 - DRAWER)
    // The floating trigger is gone; the sidebar's own toggle (expanded state:
    // "Collapse sidebar") is the only width control left, and the sidebar
    // drag handle is back.
    expect(await page.getByRole('button', { name: 'Open sidebar' }).count()).toBe(0)
    expect(await page.locator('[class*="frame"] [class*="handle"]').count()).toBe(1)
    expect(tripwire.pageErrors).toEqual([])
  })
})
