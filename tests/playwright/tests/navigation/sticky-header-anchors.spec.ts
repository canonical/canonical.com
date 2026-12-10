import { expect, test } from "../../helpers/fixtures";
import { acceptCookiePolicy } from "../../helpers/navigation-helpers";

// Pages with a secondary navigation have a sticky header made of the meganav
// bar (2rem) and the secondary navigation bar (3.5rem), 5.5rem in total.
// Anchor targets and the sticky in-page navigation must clear all of it.
const STICKY_HEADER_HEIGHT_PX = 5.5 * 16;

test.describe("sticky header on pages with a secondary navigation", () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  test("anchor targets clear the sticky header", async ({ page }) => {
    await page.goto("/data/services#ubuntu-pro");
    await acceptCookiePolicy(page);
    await expect(page.locator("#secondary-navigation")).toBeVisible();

    const scrollPaddingTop = await page.evaluate(() =>
      parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop)
    );
    expect(scrollPaddingTop).toBeGreaterThanOrEqual(STICKY_HEADER_HEIGHT_PX);

    // The browser scrolls smoothly to the anchor: wait for it to settle
    await expect
      .poll(
        async () => {
          const before = await page.evaluate(() => window.scrollY);
          await page.waitForTimeout(300);
          const after = await page.evaluate(() => window.scrollY);
          return after > 0 && before === after;
        },
        { timeout: 10000 }
      )
      .toBe(true);

    const { headerBottom, targetTop } = await page.evaluate(() => ({
      headerBottom: document
        .querySelector(".l-sticky-header")!
        .getBoundingClientRect().bottom,
      targetTop: document
        .getElementById("ubuntu-pro")!
        .getBoundingClientRect().top,
    }));
    expect(targetTop).toBeGreaterThanOrEqual(headerBottom);
  });

  test("sticky in-page navigation sits below the sticky header", async ({
    page,
  }) => {
    await page.goto("/data/services");
    await acceptCookiePolicy(page);
    await page.evaluate(() => window.scrollTo({ top: 1200 }));

    const nav = page.locator(".p-in-page-navigation").first();
    await expect(nav).toBeVisible();
    const stickyTop = await nav.evaluate((element) =>
      parseFloat(getComputedStyle(element).top)
    );
    expect(stickyTop).toBeGreaterThanOrEqual(STICKY_HEADER_HEIGHT_PX);

    const { headerBottom, navTop } = await nav.evaluate((element) => ({
      headerBottom: document
        .querySelector(".l-sticky-header")!
        .getBoundingClientRect().bottom,
      navTop: element.getBoundingClientRect().top,
    }));
    expect(navTop).toBeGreaterThanOrEqual(headerBottom);
  });
});
