import { test, expect } from '@playwright/test';
import {
  gotoFeature,
  navigateListToCreateForm,
  clickFinalizeSaveAndAssertCreated,
  fillAndBlur,
  tryChangeDropdown,
  type DropdownResult,
} from '../helpers';

/**
 * Sales Order — full create round-trip via the real user flow.
 *
 *   list → "+ NEW SALES ORDER" → fill required fields → Finalize & Save →
 *   wait for redirect to /view/{newId} → verify stamps persisted →
 *   navigate back to list → confirm the new order appears
 *
 * Required fields on the create form (marked with `*` in the DOM):
 *   - Customer  — must pick (no default)
 *   - Date      — pre-filled with today
 *   - Currency  — pre-filled with NPR
 *   - Exchange Rate — pre-filled with 1
 *   - Per row: Item, Unit, Quantity, Rate, Tax Code
 *
 * Strategy:
 *   1. Pick Customer (header dropdown 0).
 *   2. In the single line-item row: pick Item (which auto-fills Unit and
 *      Rate from the item's price), pick Tax Code. Quantity defaults to 1.
 *      If Rate didn't auto-fill, set it to 100 manually.
 *   3. Stamp Memo + Supplier PO with a unique timestamp for persistence
 *      verification.
 *   4. Click Finalize & Save — the helper throws on validation errors and
 *      returns the new order id from the redirect URL.
 *   5. Verify stamps render on the view page (count >= 2).
 *   6. Navigate back to the list and assert the new order id is in the
 *      table — exercises the "list grew" property in patterns.md §7.4.
 *
 * Test tenant — see CLAUDE.md. Destructive: leaves a new sales order in
 * the test tenant on each run.
 */
test.describe('Sales Order — full create round-trip', () => {
  test('list → "+ NEW" → fill required fields → Finalize & Save → verify in list', async ({
    page,
  }) => {
    test.setTimeout(180_000);

    // 1. Land on the create form via the real CTA, not a direct URL.
    await navigateListToCreateForm(page);
    await expect(page).toHaveURL(/\/app\/main\/sales\/order\/create/);

    // 2. Stamps for traceability + persistence assertion.
    const stamp = `e2e-${Date.now()}`;
    const newMemo = `Memo ${stamp}`;
    const newSupplierPo = `PO-${stamp}`;

    const dropdownLog: { field: string; result: DropdownResult }[] = [];

    // 3. Header dropdowns. Currency / Exchange Rate / Date have safe defaults.
    //    Customer must be picked. Location is not visually starred but the
    //    server enforces it: "Location is required for stock movement of
    //    item N" rejects the save when the item is stock-tracked. We pick
    //    Location proactively so the test is reliable across item picks.
    //    DOM order: 0=Customer, 1=Sales Rep, 2=Location, 3=Currency.
    const headerDropdowns = page.getByRole('main').locator('app-bzk-pagination-dropdown');
    const customerResult = await tryChangeDropdown(page, headerDropdowns.nth(0), 'Customer');
    dropdownLog.push({ field: 'Customer', result: customerResult });
    expect(
      customerResult.changed,
      `Customer pick failed (required field): ${customerResult.reason ?? 'unknown'}`,
    ).toBe(true);

    const locationResult = await tryChangeDropdown(page, headerDropdowns.nth(2), 'Location');
    dropdownLog.push({ field: 'Location', result: locationResult });
    expect(
      locationResult.changed,
      `Location pick failed (required for stock items): ${locationResult.reason ?? 'unknown'}`,
    ).toBe(true);

    // 4. Fill the line-item row — single pre-rendered row.
    //    DOM order in the row: 0=Item, 1=Unit, 2=Price Level, 3=Tax Code
    const itemPanel = page.getByRole('tabpanel', { name: /^item$/i });
    const firstRow = itemPanel.locator('table tbody tr').first();
    const rowDropdowns = firstRow.locator('app-bzk-pagination-dropdown');

    // 4a. Item — picking an item cascades defaults into Unit and Rate.
    const itemResult = await tryChangeDropdown(page, rowDropdowns.nth(0), 'Item');
    dropdownLog.push({ field: 'Item', result: itemResult });
    expect(
      itemResult.changed,
      `Item pick failed (required field): ${itemResult.reason ?? 'unknown'}`,
    ).toBe(true);
    await page.waitForTimeout(500); // let Item-driven defaults populate

    // 4b. Unit — usually auto-filled by Item. If empty, pick the first option.
    const unitResult = await tryChangeDropdown(page, rowDropdowns.nth(1), 'Unit');
    dropdownLog.push({ field: 'Unit', result: unitResult });
    // Not asserting changed=true: Item often pre-fills Unit and the only
    // option matches → tryChangeDropdown reports "skipped" but the field is
    // satisfied. The Save attempt will catch any actually-missing Unit.

    // 4c. Tax Code — required, often does NOT cascade from Item.
    const taxResult = await tryChangeDropdown(page, rowDropdowns.nth(3), 'Tax Code');
    dropdownLog.push({ field: 'Tax Code', result: taxResult });
    // Same caveat as Unit: a single-tax tenant pre-fills it; don't fail
    // hard here. Final validation comes from the save.

    // 4d. Rate — fall back to 100 if Item didn't pre-fill a positive value.
    //    Spinbutton DOM order in the row: 0=Quantity, 1=Rate, 2=Discount Rate,
    //    3=Discount(NRs), 4=Gross Amount, 5=Tax Rate, 6=Tax Amount, 7=Net Amount.
    const rateInput = firstRow.getByRole('spinbutton').nth(1);
    const rateValue = (await rateInput.inputValue().catch(() => '')) || '';
    if (!rateValue || parseFloat(rateValue) <= 0) {
      await fillAndBlur(rateInput, '100');
    }

    // 5. Optional text fields LAST — after every dropdown re-render. blur()
    //    commits each value into the Angular reactive form state.
    await fillAndBlur(page.getByRole('textbox', { name: /additional notes/i }), newMemo);
    await fillAndBlur(
      page.getByRole('textbox', { name: /enter supplier po/i }),
      newSupplierPo,
    );

    // 6. Save and capture the new order id from the redirect URL.
    const { orderId } = await clickFinalizeSaveAndAssertCreated(page);
    expect(orderId, 'orderId from /view/{id} URL').toMatch(/^\d+$/);

    // 7. Persistence verification on the view page. Match the unique
    //    timestamp rather than full strings — text fields may split across
    //    nested DOM elements which breaks exact-match getByText.
    const uniqueId = stamp.replace('e2e-', '');
    await expect(
      page.getByRole('main').getByText(uniqueId).first(),
      `Saved stamp ${uniqueId} not visible on view page — create may not have persisted`,
    ).toBeVisible({ timeout: 10_000 });
    const stampOccurrences = await page.getByRole('main').getByText(uniqueId).count();
    expect(
      stampOccurrences,
      'memo + supplier PO should both show the new stamp',
    ).toBeGreaterThanOrEqual(2);

    // 8. "List grew" verification — go back to the list (direct URL is OK
    //    here; we're entering the module, not navigating within it) and
    //    assert the new order id is in the table.
    await gotoFeature(page, '/app/main/sales/order/list');
    await page.waitForLoadState('networkidle');
    // The Document No. cell pads the id with leading zeros (e.g. "9" →
    // "09"). Match the cell's accessible name (== text content) directly;
    // `hasText` with a regex on the row would need to match the row's
    // FULL text, which doesn't compose with a numeric id.
    const docNoCell = page
      .getByRole('cell', { name: new RegExp(`^0*${orderId}$`) })
      .first();
    await expect(
      docNoCell,
      `Newly-created order #${orderId} (Document No. cell) not found in the list page`,
    ).toBeVisible({ timeout: 10_000 });

    // 9. Diagnostic — printed to stdout / report. Not an assertion gate.
    const changed = dropdownLog.filter((e) => e.result.changed).length;
    const skipped = dropdownLog.length - changed;
    console.log(
      `\n----- Create dropdown report (${changed} changed, ${skipped} skipped of ${dropdownLog.length}) -----`,
    );
    for (const entry of dropdownLog) {
      const r = entry.result;
      console.log(
        `  ${entry.field.padEnd(12)} ${
          r.changed ? `→ "${r.newValue}"` : `SKIPPED — ${r.reason}`
        }`,
      );
    }
    console.log(`  → New order id: ${orderId}`);
    console.log('-----');
  });
});
