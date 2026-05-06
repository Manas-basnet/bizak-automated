/**
 * Shared helpers for bizak e2e tests.
 *
 * Two key patterns enforced here:
 *
 *  1. Host-agnostic navigation. After login the app may redirect from
 *     system.bizakerp.com to a tenant subdomain (e.g. 0.bizakerp.com).
 *     `auth.setup.ts` captures the post-login origin into
 *     playwright/.auth/origin.json. Use `gotoFeature(page, '/app/...')`
 *     for any direct URL navigation in `authed` tests instead of
 *     `page.goto()` (which would resolve against the configured
 *     baseURL and break the session).
 *
 *  2. Click-driven navigation after entering a module. Direct URLs are
 *     allowed only to land on a feature's list / dashboard. Navigation
 *     between list / view / update / create within a module must be
 *     click-based, so the test exercises the real UI affordances. New
 *     records added by a `create` test should be reachable for a
 *     subsequent `update` / `view` test simply because the list grows.
 */

import * as fs from 'fs';
import * as path from 'path';
import { type Page, type Locator, expect } from '@playwright/test';

// ---------- Tenant origin (captured by auth.setup.ts) ----------

const ORIGIN_FILE = path.join(__dirname, '..', 'playwright', '.auth', 'origin.json');

let cachedOrigin: string | null = null;

function getTenantOrigin(): string {
  if (cachedOrigin) return cachedOrigin;
  if (!fs.existsSync(ORIGIN_FILE)) {
    throw new Error(
      `Tenant origin not captured. Run the setup project first.\nMissing file: ${ORIGIN_FILE}`,
    );
  }
  const { origin } = JSON.parse(fs.readFileSync(ORIGIN_FILE, 'utf-8'));
  cachedOrigin = origin;
  return origin;
}

/** Navigate to a path on the post-login tenant subdomain. */
export async function gotoFeature(page: Page, featurePath: string): Promise<void> {
  const origin = getTenantOrigin();
  await page.goto(`${origin}${featurePath}`);
}

// ---------- Sales-order navigation primitives ----------

/**
 * Open the first sales-order's view page from the list, click-driven.
 *
 * Direct URL only goes to /sales/order/list. The view page is reached
 * by clicking the row's action menu and selecting "VIEW" — exercising
 * the real UI flow.
 *
 * Returns the order id parsed from the resulting view URL.
 */
export async function openFirstSalesOrderView(page: Page): Promise<{ orderId: string }> {
  await gotoFeature(page, '/app/main/sales/order/list');
  await page.waitForLoadState('networkidle');
  await expect(page).toHaveURL(/\/app\/main\/sales\/order\/list/);

  const firstRow = page.locator('table tbody tr').first();
  await expect(firstRow, 'No rows on the sales-order list page').toBeVisible({ timeout: 15_000 });

  // Action cell of the row: [0] expand chevron, [1] action-menu trigger.
  const actionMenuTrigger = firstRow.locator('td').first().locator('button').nth(1);
  await actionMenuTrigger.click();

  const viewItem = page
    .locator('button.dropdown-item:visible')
    .filter({ hasText: /view/i })
    .first();
  await expect(viewItem, '"VIEW" item not in row action menu').toBeVisible({ timeout: 5_000 });
  await viewItem.click();

  await page.waitForURL(/\/app\/main\/sales\/order\/view\/\d+/, { timeout: 15_000 });
  await page.waitForLoadState('networkidle');

  const m = page.url().match(/\/view\/(\d+)/);
  if (!m) throw new Error(`Expected /view/{id} URL but got ${page.url()}`);
  return { orderId: m[1] };
}

/**
 * Open the update form from the current view page, click-driven via the
 * 3-dot menu's "Edit" item. Asserts the resulting /update/{id} matches
 * the optional expected id.
 */
export async function openUpdateFromCurrentView(
  page: Page,
  expectedOrderId?: string,
): Promise<{ orderId: string }> {
  await expect(page, 'Caller must be on /sales/order/view/{id}').toHaveURL(
    /\/app\/main\/sales\/order\/view\/\d+/,
  );

  // Page-level toolbar is the second <banner>. The 3-dot is the last
  // *visible* button there — :visible is critical because hidden
  // dropdown-menu items would otherwise be picked by .last().
  const moreBtn = page.getByRole('banner').nth(1).locator('button:visible').last();
  await expect(moreBtn, '3-dot menu trigger not found on view page').toBeVisible({
    timeout: 10_000,
  });
  await moreBtn.click();

  const editItem = page
    .locator('button.dropdown-item:visible')
    .filter({ hasText: /edit/i })
    .first();
  await expect(editItem, '"Edit" item not in 3-dot menu').toBeVisible({ timeout: 5_000 });
  await editItem.click();

  await page.waitForURL(/\/app\/main\/sales\/order\/update\/\d+/, { timeout: 15_000 });
  await page.waitForLoadState('networkidle');

  const m = page.url().match(/\/update\/(\d+)/);
  if (!m) throw new Error(`Expected /update/{id} URL but got ${page.url()}`);
  if (expectedOrderId && m[1] !== expectedOrderId) {
    throw new Error(`Edit took us to /update/${m[1]} but expected /update/${expectedOrderId}`);
  }
  return { orderId: m[1] };
}

/** Convenience: list → action menu → View → 3-dot → Edit, in one step. */
export async function navigateListToUpdateForm(page: Page): Promise<{ orderId: string }> {
  const { orderId } = await openFirstSalesOrderView(page);
  await openUpdateFromCurrentView(page, orderId);
  return { orderId };
}

/**
 * List → "+ NEW SALES ORDER" → create form. Click-driven so the test
 * exercises the real UI affordance (the CTA button), not a hardcoded URL.
 */
export async function navigateListToCreateForm(page: Page): Promise<void> {
  await gotoFeature(page, '/app/main/sales/order/list');
  await page.waitForLoadState('networkidle');
  await expect(page).toHaveURL(/\/app\/main\/sales\/order\/list/);

  const newBtn = page.getByRole('button', { name: /new\s+sales\s+order/i }).first();
  await expect(newBtn, '"NEW SALES ORDER" button not found on list').toBeVisible({
    timeout: 10_000,
  });
  await newBtn.click();

  await page.waitForURL(/\/app\/main\/sales\/order\/create/, { timeout: 15_000 });
  await page.waitForLoadState('networkidle');
}

// ---------- Save-button assertion (strict) ----------

/**
 * Click "Save Changes" and assert success.
 *
 * SUCCESS = redirected to /sales/order/view/{expectedOrderId}.
 * FAILURE = any visible toast / snackbar / banner / inline message
 *           containing /cannot be|less than|invalid|required|error|
 *           failed|must be/i.
 *
 * Throws on failure or 25-second timeout. The thrown error includes the
 * actual error text the UI displayed and the current URL — making
 * debugging far easier than "assertion failed: false".
 */
export async function clickSaveAndAssertSuccess(
  page: Page,
  expectedOrderId: string,
): Promise<void> {
  // Close any lingering dropdown panel / menu / overlay so the Save button
  // is actually clickable.
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press('Escape').catch(() => {});
    await page.waitForTimeout(80);
  }
  await page.mouse.click(10, 400).catch(() => {});
  await page.waitForTimeout(200);

  await page
    .evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior }))
    .catch(() => {});
  await page.waitForTimeout(200);

  // The Save button's accessible name has a leading icon glyph — match
  // with /save\s*changes/i, never anchor with ^.
  const saveButton = page.getByRole('button', { name: /save\s*changes/i }).first();
  await expect(saveButton).toBeVisible({ timeout: 10_000 });
  await saveButton.scrollIntoViewIfNeeded();
  await page.waitForTimeout(100);
  await saveButton.click({ force: true });

  // Accept any confirmation modal.
  const confirm = page
    .getByRole('button', { name: /^(yes|ok|confirm|proceed|update)$/i })
    .first();
  if (await confirm.isVisible({ timeout: 2_000 }).catch(() => false)) {
    await confirm.click({ force: true });
  }

  const errorTextPattern = /cannot\s+be|less\s+than|invalid|required|error|failed|must\s+be/i;
  const errorContainersSelector = [
    '.toast-error:visible',
    '.toast.error:visible',
    '.alert-danger:visible',
    '.alert.alert-danger:visible',
    '.swal2-error:visible',
    '.swal2-popup:visible',
    '[class*="toastr"][class*="error"]:visible',
    'mat-snack-bar-container:visible',
    '.mat-snack-bar-container:visible',
    '[class*="snackbar" i]:visible',
    '[role="alert"]:visible',
  ].join(', ');

  for (let elapsed = 0; elapsed < 25_000; elapsed += 500) {
    await page.waitForTimeout(500);

    // SUCCESS — redirected to view page for the same order.
    const urlMatch = page.url().match(/\/app\/main\/sales\/order\/view\/(\d+)/);
    if (urlMatch) {
      if (urlMatch[1] !== expectedOrderId) {
        throw new Error(
          `Save redirected to /view/${urlMatch[1]} but expected /view/${expectedOrderId}`,
        );
      }
      await page.waitForLoadState('networkidle').catch(() => {});
      return;
    }

    // FAILURE — toast / banner with error-like text.
    const errorContainers = page.locator(errorContainersSelector);
    const errorCount = await errorContainers.count();
    for (let i = 0; i < errorCount; i++) {
      const txt = ((await errorContainers.nth(i).textContent().catch(() => null)) || '').trim();
      if (txt && errorTextPattern.test(txt)) {
        throw new Error(
          `Save FAILED — UI reported: "${txt.slice(0, 250)}"\nForm is still on ${page.url()} (expected redirect to /view/${expectedOrderId}).`,
        );
      }
    }

    // FAILURE — inline validation message anywhere in <main>.
    const mainText = await page.getByRole('main').textContent().catch(() => null);
    if (mainText) {
      const m = mainText.match(/[A-Z][^.\n]{5,80}\b(cannot be|less than|must be|is required|invalid)\b[^.\n]{0,60}/i);
      if (m) {
        throw new Error(
          `Save FAILED — inline validation visible: "${m[0].trim()}"\nForm is still on ${page.url()}.`,
        );
      }
    }
  }

  throw new Error(
    `Save click produced no observable outcome within 25s.\nURL still: ${page.url()} (expected /view/${expectedOrderId}).`,
  );
}

/**
 * Click "Finalize & Save" on the create form and assert the new order
 * was created.
 *
 * Twin of `clickSaveAndAssertSuccess` for the create flow. Differences:
 *   - Button label is "Finalize & Save" (not "Save Changes").
 *   - We don't know the new order id until after the save — so this
 *     returns the captured id from the redirected URL instead of taking
 *     it as input.
 *
 * SUCCESS = redirected to /sales/order/view/{newId} within 25 s; returns
 *           { orderId: newId }.
 * FAILURE = visible error toast / banner / inline message containing
 *           /cannot be|less than|invalid|required|error|failed|must be/i.
 *           Throws with the actual error text.
 */
export async function clickFinalizeSaveAndAssertCreated(
  page: Page,
): Promise<{ orderId: string }> {
  // Close any lingering dropdown panel / overlay so the Save button is clickable.
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press('Escape').catch(() => {});
    await page.waitForTimeout(80);
  }
  await page.mouse.click(10, 400).catch(() => {});
  await page.waitForTimeout(200);

  await page
    .evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior }))
    .catch(() => {});
  await page.waitForTimeout(200);

  // The button's accessible name has a leading icon glyph — match with
  // /finalize\s*&?\s*save/i, never anchored. Pick the first ENABLED instance
  // (the form renders a top + bottom button, both disabled until valid).
  const finalizeButtons = page.getByRole('button', { name: /finalize\s*&?\s*save/i });
  const buttonCount = await finalizeButtons.count();
  let saveButton = finalizeButtons.first();
  for (let i = 0; i < buttonCount; i++) {
    const candidate = finalizeButtons.nth(i);
    if (await candidate.isEnabled().catch(() => false)) {
      saveButton = candidate;
      break;
    }
  }
  await expect(saveButton, '"Finalize & Save" button not visible').toBeVisible({
    timeout: 10_000,
  });
  await expect(
    saveButton,
    '"Finalize & Save" still disabled — required fields missing',
  ).toBeEnabled({ timeout: 10_000 });
  await saveButton.scrollIntoViewIfNeeded();
  await page.waitForTimeout(100);
  await saveButton.click({ force: true });

  // Accept any confirmation modal.
  const confirm = page
    .getByRole('button', { name: /^(yes|ok|confirm|proceed|finalize|save)$/i })
    .first();
  if (await confirm.isVisible({ timeout: 2_000 }).catch(() => false)) {
    await confirm.click({ force: true });
  }

  const errorTextPattern = /cannot\s+be|less\s+than|invalid|required|error|failed|must\s+be/i;
  const errorContainersSelector = [
    '.toast-error:visible',
    '.toast.error:visible',
    '.alert-danger:visible',
    '.alert.alert-danger:visible',
    '.swal2-error:visible',
    '.swal2-popup:visible',
    '[class*="toastr"][class*="error"]:visible',
    'mat-snack-bar-container:visible',
    '.mat-snack-bar-container:visible',
    '[class*="snackbar" i]:visible',
    '[role="alert"]:visible',
  ].join(', ');

  for (let elapsed = 0; elapsed < 25_000; elapsed += 500) {
    await page.waitForTimeout(500);

    const urlMatch = page.url().match(/\/app\/main\/sales\/order\/view\/(\d+)/);
    if (urlMatch) {
      await page.waitForLoadState('networkidle').catch(() => {});
      return { orderId: urlMatch[1] };
    }

    const errorContainers = page.locator(errorContainersSelector);
    const errorCount = await errorContainers.count();
    for (let i = 0; i < errorCount; i++) {
      const txt = ((await errorContainers.nth(i).textContent().catch(() => null)) || '').trim();
      if (txt && errorTextPattern.test(txt)) {
        throw new Error(
          `Create FAILED — UI reported: "${txt.slice(0, 250)}"\nForm is still on ${page.url()} (expected redirect to /view/{newId}).`,
        );
      }
    }

    const mainText = await page.getByRole('main').textContent().catch(() => null);
    if (mainText) {
      const m = mainText.match(/[A-Z][^.\n]{5,80}\b(cannot be|less than|must be|is required|invalid)\b[^.\n]{0,60}/i);
      if (m) {
        throw new Error(
          `Create FAILED — inline validation visible: "${m[0].trim()}"\nForm is still on ${page.url()}.`,
        );
      }
    }
  }

  throw new Error(
    `Finalize & Save click produced no observable outcome within 25s.\nURL still: ${page.url()} (expected /view/{newId}).`,
  );
}

// ---------- Form helpers (Angular reactive forms) ----------

/**
 * Fill a form input and blur it so Angular's reactive form registers the
 * value. Without blur, subsequent re-renders triggered by other field
 * interactions (dropdown open/close, tab switch) can wipe the value
 * because the form state hasn't been notified yet.
 */
export async function fillAndBlur(field: Locator, value: string): Promise<void> {
  await field.click({ force: true });
  await field.fill(value);
  await field.blur();
}

// ---------- app-bzk-pagination-dropdown ----------

export interface DropdownResult {
  changed: boolean;
  newValue?: string;
  reason?: string;
}

/** Close any open .dropdown-panel (rendered globally via position:fixed). */
export async function closeAllPanels(page: Page): Promise<void> {
  for (let i = 0; i < 8; i++) {
    const visible = await page.locator('.dropdown-panel:visible').count();
    if (visible === 0) return;
    await page.keyboard.press('Escape').catch(() => {});
    await page.waitForTimeout(150);
  }
  await page.mouse.click(5, 200).catch(() => {});
  await page.waitForTimeout(150);
}

/**
 * Open an `<app-bzk-pagination-dropdown>` and pick an option different
 * from the current value. Skips admin actions ("+ Add New", "Advanced
 * Search"). Detects routerLink-style options that navigate away (some
 * dropdowns wrap each entry in a link to its profile page) and recovers
 * via Back.
 */
export async function changePaginationDropdown(
  page: Page,
  wrapper: Locator,
  fieldName: string,
): Promise<DropdownResult> {
  await closeAllPanels(page);

  const display = wrapper.locator('.select-display, .select-text').first();
  let currentValue = '';
  if ((await display.count()) > 0) {
    currentValue = ((await display.textContent()) ?? '').trim();
  } else {
    currentValue = ((await wrapper.textContent()) ?? '').trim();
  }

  const search = wrapper.getByPlaceholder('Search');
  if ((await search.count()) === 0) {
    return { changed: false, reason: 'No Search placeholder input inside wrapper' };
  }

  const startUrl = page.url();

  await search.scrollIntoViewIfNeeded();
  await page.waitForTimeout(100);
  await search.click({ force: true });
  await page.waitForTimeout(300);

  if (page.url() !== startUrl) {
    await page.goBack().catch(() => {});
    await page.waitForLoadState('networkidle', { timeout: 5_000 }).catch(() => {});
    return { changed: false, reason: 'Click navigated away (option is a routerLink)' };
  }

  let items = page.locator('.dropdown-item:visible:not(.default-item)');
  let count = await items.count();
  for (let attempt = 0; attempt < 5 && count === 0; attempt++) {
    await page.waitForTimeout(500);
    count = await items.count();
  }

  if (count === 0) {
    await page.keyboard.press('Escape').catch(() => {});
    return { changed: false, reason: 'No .dropdown-item:visible after click' };
  }

  const isAdminAction = (txt: string) =>
    /^\s*(\+\s*)?(add\s*new|advanced\s*search|create\s*new|new\b|browse\b|see\s*all)/i.test(txt);

  let picked: Locator | null = null;
  let pickedText = '';
  for (let i = 0; i < Math.min(count, 20); i++) {
    const opt = items.nth(i);
    const txt = ((await opt.textContent()) ?? '').trim();
    if (!txt) continue;
    if (txt.toLowerCase() === currentValue.toLowerCase()) continue;
    if (isAdminAction(txt)) continue;
    picked = opt;
    pickedText = txt;
    break;
  }

  if (!picked) {
    await page.keyboard.press('Escape').catch(() => {});
    return { changed: false, reason: `Only current/admin items in ${count} options` };
  }

  const beforePickUrl = page.url();
  await picked.click({ force: true });
  await page.waitForTimeout(300);

  if (page.url() !== beforePickUrl) {
    await page.goBack().catch(() => {});
    await page.waitForLoadState('networkidle', { timeout: 5_000 }).catch(() => {});
    return { changed: false, reason: `Picking "${pickedText}" navigated away` };
  }

  return { changed: true, newValue: pickedText };
}

/** Defensive try-wrapper around changePaginationDropdown. */
export async function tryChangeDropdown(
  page: Page,
  wrapper: Locator,
  fieldName: string,
): Promise<DropdownResult> {
  try {
    if ((await wrapper.count()) === 0) {
      return { changed: false, reason: 'Wrapper not present' };
    }
    if (!(await wrapper.first().isVisible({ timeout: 1_500 }).catch(() => false))) {
      return { changed: false, reason: 'Wrapper not visible' };
    }
    const result = await changePaginationDropdown(page, wrapper.first(), fieldName);
    await page.waitForLoadState('networkidle', { timeout: 4_000 }).catch(() => {});
    await closeAllPanels(page);
    return result;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await closeAllPanels(page).catch(() => {});
    return { changed: false, reason: `Threw: ${msg.slice(0, 120)}` };
  }
}
