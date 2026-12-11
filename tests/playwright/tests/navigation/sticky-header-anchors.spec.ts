import type { Page } from "@playwright/test";
import { expect, test } from "../../helpers/fixtures";
import { acceptCookiePolicy } from "../../helpers/navigation-helpers";

// The sticky header (meganav, plus the secondary navigation on some pages)
// varies in height with the page. Anchor targets and the sticky in-page
// navigation must clear all of it.
const headerBottom = (page: Page) =>
  page.evaluate(
    () => document.querySelector(".l-sticky-header")!.getBoundingClientRect().bottom
  );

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
    expect(scrollPaddingTop).toBeGreaterThanOrEqual(await headerBottom(page));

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

    const targetTop = await page.evaluate(
      () => document.getElementById("ubuntu-pro")!.getBoundingClientRect().top
    );
    expect(targetTop).toBeGreaterThanOrEqual(await headerBottom(page));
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
    expect(stickyTop).toBeGreaterThanOrEqual(await headerBottom(page));

    const navTop = await nav.evaluate(
      (element) => element.getBoundingClientRect().top
    );
    expect(navTop).toBeGreaterThanOrEqual(await headerBottom(page));
  });
});
