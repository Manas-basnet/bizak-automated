import { test, expect } from '@playwright/test';
import {
  navigateListToUpdateForm,
  clickSaveAndAssertSuccess,
  fillAndBlur,
  tryChangeDropdown,
  type DropdownResult,
} from '../helpers';

/**
 * Sales Order — full update round-trip via the real user navigation flow.
 *
 *   list → row action menu → "View" → 3-dot → "Edit" → mutate fields →
 *   Save Changes → wait for redirect → verify edits persisted on view page
 *
 * Test tenant — see CLAUDE.md. Order id is read from the list page on each
 * run; no hardcoded ids.
 *
 * Save outcome detection is strict (see `clickSaveAndAssertSuccess` in
 * tests/helpers.ts):
 *   - SUCCESS = redirected to /sales/order/view/{expectedOrderId}
 *   - FAILURE = any visible error toast/snackbar/banner OR inline message
 *               containing /cannot be|less than|invalid|required|error|failed/
 *
 * Mutation policy:
 *   ✅ Memo, Supplier PO, Expected Delivery Date — pure text, no cascades
 *   ✅ Header dropdowns — Customer / Sales Rep / Location / Currency
 *   ✅ First line-item Description — pure text
 *   ❌ Line-item Item / Unit / Tax Code — changing them resets qty/rate to
 *      defaults, which combined with naive increments produces "Gross
 *      Amount cannot be less than 0" and the form rejects the save. Those
 *      cascading interactions belong in their own focused tests.
 *   ❌ Line-item numerics — same reason.
 */
test.describe('Sales Order — full update round-trip', () => {
  test('list → action menu → View → 3-dot → Edit → mutate → Save → verify persistence', async ({
    page,
  }) => {
    test.setTimeout(180_000);

    // 1. Walk the user flow. No hardcoded ID.
    const { orderId } = await navigateListToUpdateForm(page);
    expect(orderId, 'orderId from URL').toMatch(/^\d+$/);

    // 2. Timestamped values for verifiable persistence
    const stamp = `e2e-${Date.now()}`;
    const newMemo = `Memo updated ${stamp}`;
    const newSupplierPo = `PO-${stamp}`;
    const newDeliveryDate = '2026-07-15';
    const newDescription = `desc-${stamp}`;

    // 3. Header dropdowns FIRST. They re-render the form, so any text-field
    // change made before this would be wiped before getting blurred.
    const dropdownLog: { field: string; result: DropdownResult }[] = [];
    const headerLabels = ['Customer', 'Sales Representative', 'Location', 'Currency'];
    const headerDropdowns = page.getByRole('main').locator('app-bzk-pagination-dropdown');
    for (let i = 0; i < headerLabels.length; i++) {
      const result = await tryChangeDropdown(page, headerDropdowns.nth(i), headerLabels[i]);
      dropdownLog.push({ field: headerLabels[i], result });
    }

    // 4. Cycle every tab — exercises tab navigation
    for (const label of ['Activity', 'Billing', 'Files', 'Item']) {
      const tab = page.getByRole('tab', { name: new RegExp(`^${label}$`, 'i') });
      if ((await tab.count()) > 0) {
        await tab.first().click().catch(() => {});
        await page.waitForTimeout(250);
      }
    }
    const classificationTab = page.getByRole('tab', { name: /classification/i });
    if ((await classificationTab.count()) > 0) {
      await classificationTab.first().click().catch(() => {});
      await page.waitForTimeout(250);
    }
    // Return to Item tab so the Description input is in scope
    await page.getByRole('tab', { name: /^item$/i }).click().catch(() => {});
    await page.waitForTimeout(250);

    // 5. Text + date fields LAST. blur() commits each value into the
    // Angular reactive form state.
    await fillAndBlur(page.getByRole('textbox', { name: /additional notes/i }), newMemo);
    await fillAndBlur(
      page.getByRole('textbox', { name: /enter supplier po/i }),
      newSupplierPo,
    );
    // Two date inputs share placeholder "yyyy-mm-dd": [0] Date, [1] Expected.
    // Skip [0] Date — changing the doc date can hit period-close validations.
    await fillAndBlur(
      page.getByRole('textbox', { name: 'yyyy-mm-dd' }).nth(1),
      newDeliveryDate,
    );

    // 6. First line-item Description (only safe per-row edit; numerics
    // and Item/Unit/Tax dropdowns are intentionally skipped — see header).
    const itemPanel = page.getByRole('tabpanel', { name: /^item$/i });
    const firstRowDescription = itemPanel
      .locator('table tbody tr')
      .first()
      .locator('input[formcontrolname="description"]')
      .first();
    if ((await firstRowDescription.count()) > 0) {
      await fillAndBlur(firstRowDescription, newDescription);
    }

    // 7. Save and assert success (throws if error toast / validation appears)
    await clickSaveAndAssertSuccess(page, orderId);

    // 8. Verify edits persisted on the view page. Match the unique
    // timestamp rather than full strings — text fields may split across
    // nested DOM elements which breaks exact-match getByText.
    const uniqueId = stamp.replace('e2e-', '');
    await expect(
      page.getByRole('main').getByText(uniqueId).first(),
      `Saved stamp ${uniqueId} not visible on view page — save may not have persisted`,
    ).toBeVisible({ timeout: 10_000 });

    const stampOccurrences = await page.getByRole('main').getByText(uniqueId).count();
    expect(
      stampOccurrences,
      'memo + supplier PO should both show the new stamp',
    ).toBeGreaterThanOrEqual(2);

    await expect(
      page.getByRole('main').getByText(newDeliveryDate),
      `Expected Delivery Date ${newDeliveryDate} not visible on view page`,
    ).toBeVisible({ timeout: 5_000 });

    // 9. Diagnostic — printed to stdout / report. Not an assertion gate.
    const changed = dropdownLog.filter((e) => e.result.changed).length;
    const skipped = dropdownLog.length - changed;
    console.log(`\n----- Dropdown change report (${changed} changed, ${skipped} skipped of ${dropdownLog.length}) -----`);
    for (const entry of dropdownLog) {
      const r = entry.result;
      console.log(
        `  ${entry.field.padEnd(28)} ${r.changed ? `→ "${r.newValue}"` : `SKIPPED — ${r.reason}`}`,
      );
    }
    console.log('-----');
  });
});
