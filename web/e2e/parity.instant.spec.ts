import { expect, type Page, type Request, test } from "@playwright/test"

import { API_ROOT } from "@/shared/api/client"
import { login, nav } from "./helpers"

const QUIET_MS = 400

// The pages `src/app/nav/pageReads.ts` names.
const WARMED = [
  "/",
  "/traces",
  "/people",
  "/guardrails",
  "/routing",
  "/models",
  "/tools",
  "/mcp-servers",
  "/keys",
]

/** Every script and API read this page has asked for, in order. */
function recordRequests(page: Page) {
  const urls: string[] = []
  const running = new Set<Request>()
  let changedAt = Date.now()
  page.on("request", (request) => {
    running.add(request)
    changedAt = Date.now()
    const { pathname } = new URL(request.url())
    const isRead = request.method() === "GET" && pathname.startsWith(API_ROOT)
    if (isRead || pathname.endsWith(".js")) urls.push(request.url())
  })
  const done = (request: Request) => {
    running.delete(request)
    changedAt = Date.now()
  }
  page.on("requestfinished", done)
  page.on("requestfailed", done)
  return {
    urls,
    settle: async () => {
      changedAt = Date.now()
      await expect
        .poll(() => running.size === 0 && Date.now() - changedAt > QUIET_MS, {
          timeout: 15_000,
        })
        .toBe(true)
    },
  }
}

// Asked for beside the page, which never waits on them: the first-run gate's
// reads, and the Create API key dialog the shell gets ready, with its owner field.
const BESIDE =
  /\/activation$|\/usage\/count\?|\/models\?workspace_id=|\/(CreateKeyDialog|UserComboBox)-/

// Each reads up to a month of usage, too much to run for a page nobody may open.
const ON_CLICK: Record<string, RegExp> = {
  "/": /\/api\//,
  "/people": /\/usage\/summary\?|\/traces\//,
  "/routing": /\/routing-policies\/traffic|\/automatic-fallbacks/,
  "/keys": /\/usage\/summary\?|\/keys\/routing\?/,
}

test.describe("the rail", () => {
  test("has a page's code and data before the press", async ({ page }) => {
    test.setTimeout(120_000)
    // Held still, because a page's window starts on the minute.
    await page.clock.setFixedTime(new Date())
    await login(page)
    const requests = recordRequests(page)

    for (const path of WARMED) {
      await test.step(path, async () => {
        requests.urls.length = 0
        // A page off the row under test, inside the same rail.
        await page.goto(path === "/routing" ? "/keys" : "/routing")
        const row = nav(page).locator(`a[href="${path}"]`)
        await expect(row).toBeVisible()
        await requests.settle()
        const atRest = requests.urls.length

        await row.hover()
        await requests.settle()
        const before = new Set(requests.urls)
        const hovered = requests.urls.slice(atRest)
        const atPress = requests.urls.length
        const onClick = ON_CLICK[path]
        const waits = (url: string) => onClick?.test(url) ?? false

        await row.click()
        await expect(page).toHaveURL((url) => url.pathname === path)
        await requests.settle()
        expect
          .soft(
            requests.urls.filter(
              (url) => !before.has(url) && !BESIDE.test(url) && !waits(url),
            ),
            `${path} asked for these only once opened (nav/pageReads.ts)`,
          )
          .toEqual([])
        expect
          .soft(
            hovered.filter((url) => waits(url) && !BESIDE.test(url)),
            `${path} asked for these before it was opened`,
          )
          .toEqual([])
        if (onClick) {
          expect
            .soft(
              requests.urls
                .slice(atPress)
                .some((url) => waits(url) && !BESIDE.test(url)),
              `${path} read its usage once opened`,
            )
            .toBe(true)
        }
      })
    }
  })

  test("reads nothing for a pointer sweeping across it", async ({ page }) => {
    await page.clock.install()
    await login(page)
    const requests = recordRequests(page)
    await page.goto("/routing")
    const rows = nav(page).locator("a")
    await expect(rows.first()).toBeVisible()
    await requests.settle()
    requests.urls.length = 0

    const first = await rows.first().boundingBox()
    const last = await rows.last().boundingBox()
    if (!first || !last) throw new Error("the rail has no rows")
    // Stopped, so a slow runner cannot make a crossing look like a rest.
    await page.clock.pauseAt(new Date(Date.now() + 1_000))
    await page.mouse.move(first.x + 40, first.y - 10)
    await page.mouse.move(last.x + 40, last.y + last.height + 10, { steps: 12 })
    await page.clock.resume()
    await requests.settle()
    expect(requests.urls.filter((url) => url.includes(API_ROOT))).toEqual([])
  })
})

test.describe("the phone menu", () => {
  test.use({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  })

  test("reads no page for the swipes that open and close it", async ({
    page,
  }) => {
    await login(page)
    const requests = recordRequests(page)
    await page.goto("/routing")
    await expect(page.getByRole("main")).toBeVisible()
    await requests.settle()
    requests.urls.length = 0

    const touch = await page.context().newCDPSession(page)
    const swipe = async (fromX: number, toX: number, y: number) => {
      const steps = 8
      await touch.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [{ x: fromX, y }],
      })
      // A finger rests before it moves, for longer than a pointer has to.
      await page.waitForTimeout(120)
      for (let step = 1; step <= steps; step++) {
        await touch.send("Input.dispatchTouchEvent", {
          type: "touchMove",
          touchPoints: [{ x: fromX + ((toX - fromX) * step) / steps, y }],
        })
        await page.waitForTimeout(20)
      }
      await touch.send("Input.dispatchTouchEvent", {
        type: "touchEnd",
        touchPoints: [],
      })
    }

    const row = nav(page).locator('a[href="/keys"]')
    await expect(row).not.toBeInViewport()
    await swipe(60, 300, 500)
    await expect(row).toBeInViewport({ ratio: 1 })
    // The drawer slides in, so its row is touched only once it has stopped.
    await page.waitForTimeout(QUIET_MS)
    const box = await row.boundingBox()
    if (!box) throw new Error("the row has no box")
    const y = box.y + box.height / 2
    await swipe(box.x + box.width - 20, box.x + 10, y)
    await expect(row).not.toBeInViewport()
    await requests.settle()

    await expect(page).toHaveURL(/\/routing$/)
    expect(
      requests.urls.filter(
        (url) => url.includes(API_ROOT) && !BESIDE.test(url),
      ),
    ).toEqual([])
  })
})
