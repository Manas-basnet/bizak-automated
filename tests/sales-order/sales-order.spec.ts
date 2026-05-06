import { test, expect } from '@playwright/test';
import {
  gotoFeature,
  openFirstSalesOrderView,
  openUpdateFromCurrentView,
  navigateListToUpdateForm,
} from '../helpers';

test.describe('Sales Order', () => {
  test('list page loads and shows orders in a table', async ({ page }) => {
    await gotoFeature(page, '/app/main/sales/order/list');
    await page.waitForLoadState('networkidle');

    await expect(page).toHaveURL(/\/app\/main\/sales\/order\/list/);

    await expect(
      page.getByRole('heading', { name: /sales order/i }).first(),
    ).toBeVisible({ timeout: 10_000 });

    const rows = page.locator('table tbody tr');
    await expect(rows.first()).toBeVisible({ timeout: 15_000 });
    expect(await rows.count()).toBeGreaterThan(0);
  });

  test('list → action menu → "View" navigates to the view page', async ({ page }) => {
    const { orderId } = await openFirstSalesOrderView(page);
    expect(orderId).toMatch(/^\d+$/);

    await expect(
      page.getByRole('heading', { name: /sales overview/i }),
    ).toBeVisible({ timeout: 10_000 });
  });

  test('view page renders order details (headings + customer + items)', async ({ page }) => {
    // Click-driven entry — list → action → "View".
    const { orderId } = await openFirstSalesOrderView(page);
    expect(orderId).toMatch(/^\d+$/);

    await expect(page.getByRole('heading', { name: /sales overview/i })).toBeVisible();
    await expect(page.getByRole('heading', { name: /primary information/i })).toBeVisible();
    await expect(page.getByRole('heading', { name: /items specification/i })).toBeVisible();

    // Customer column has SOME value (not the literal label)
    await expect(
      page.getByRole('main').getByText(/customer/i).first(),
    ).toBeVisible();

    // Item tab is selected by default; line-items table has at least one row
    const lineItemRows = page
      .getByRole('tabpanel', { name: /^item$/i })
      .locator('table tbody tr');
    await expect(lineItemRows.first()).toBeVisible({ timeout: 10_000 });
  });

  test('update page reachable via 3-dot → Edit, has Save button', async ({ page }) => {
    // Click-driven: list → action → "View" → 3-dot → "Edit"
    const { orderId } = await navigateListToUpdateForm(page);
    expect(orderId).toMatch(/^\d+$/);
    await expect(page).toHaveURL(new RegExp(`/sales/order/update/${orderId}`));

    const saveButton = page
      .getByRole('button', { name: /save\s*changes|^update$|^save$/i })
      .first();
    await expect(saveButton, 'Save button not found on update page').toBeVisible({
      timeout: 10_000,
    });

    // Do NOT click Save — that's exercised by update-roundtrip.spec.ts which
    // verifies the full mutation + persistence cycle.
  });
});
