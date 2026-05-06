---
name: feature-test
description: Implement Playwright end-to-end tests for a Bizak ERP feature module — list page, view page, update round-trip, and create round-trip. Triggers on requests like "implement automated testing for <feature>", "add e2e tests for <feature>", "automate the <feature> page" (e.g. sales invoice, sales estimate, customer, vendor, item, employee, inventory location). Asks only for the feature's list URL path; discovers everything else (selectors, required fields, CTA buttons, save-button label) by running exploration specs and reading the resulting DOM snapshots.
---

# feature-test — add e2e tests for a Bizak feature module

This skill produces the same four-spec test suite the sales-order module already has, for any other feature module. The user gives you ONE input (the list URL path); the skill handles discovery, spec authoring, iteration on validation errors, and doc updates.

## What you produce

For a feature `<feature>` with list at `/app/main/<area>/<feature>/list`:

```
tests/<feature>/
├── <feature>.spec.ts           # list + view navigation + update-page reachable
├── update-roundtrip.spec.ts    # mutate + Save + persistence assertion
└── create.spec.ts              # only if a "+ NEW <FEATURE>" CTA exists
```

Plus selector + progress doc updates.

## Inputs you ask the user for

**ONE thing only:** the list URL path (e.g. `/app/main/sales/invoice/list`).

Do **not** ask the user about: required fields, dropdown order, save button label, edit-menu structure, or which fields are mutable. Discover all of that yourself with the exploration loop in §3.

If the user says "automate sales invoice" without a URL, ask:
> What's the list URL path? (e.g. `/app/main/sales/invoice/list`)

That's it. Once you have the path, proceed.

## 0. Read these BEFORE doing anything

- `CLAUDE.md` — project rules (never use raw `page.goto('/app/...')`, never hardcode ids, click-driven inside a module, etc.)
- `docs/patterns.md` — full rationale for every pattern this skill encodes
- `docs/selectors.md` — the verified locator catalog (sales-order is the canonical reference)
- `tests/helpers.ts` — every helper this skill uses; do NOT re-implement
- `tests/sales-order/sales-order.spec.ts`, `update-roundtrip.spec.ts`, `create.spec.ts` — the canonical specs you are mirroring

The patterns below are summaries — `patterns.md` is authoritative. If they conflict, patterns.md wins.

## 1. Confirm the test tenant is still authorized

`CLAUDE.md` has a "Tenant status" block. Confirm the URL in `.env` (`BASE_URL` and login email) still points at the dedicated test tenant before running any spec that creates / updates / deletes records. If the tenant URL has changed since the last commit on `main`, **stop and ask the user to confirm** authorization for destructive operations.

## 2. Conventions you MUST follow (full text in `docs/patterns.md`)

| Rule | Helper / Selector |
|---|---|
| **Direct URL only to enter a feature module** (the list). Inside the module, navigate via clicks. Never `gotoFeature(page, '/app/main/<feature>/view/{id}')` or `/update/{id}`. | `gotoFeature(page, '/app/main/<feature>/list')` |
| **Host-aware navigation.** Never use raw `page.goto('/app/...')` — `baseURL` is the login host and the app moves you to a tenant subdomain. | `gotoFeature(page, '/app/...')` |
| **Strict save outcome.** Success = redirect to `/view/{id}`. Failure = visible toast/banner/inline message containing `cannot be / less than / invalid / required / error / failed / must be`. Throw on failure with the actual UI text. | `clickSaveAndAssertSuccess(page, expectedId)` for update; `clickFinalizeSaveAndAssertCreated(page)` for create |
| **Reactive-form fill order.** Open dropdowns FIRST, cycle tabs, fill text fields LAST with `fillAndBlur`. Otherwise the next re-render wipes the value. | `tryChangeDropdown(page, wrapper, fieldName)` then `fillAndBlur(field, value)` |
| **Persistence verification.** Stamp text fields with `e2e-${Date.now()}`; assert the unique number appears ≥ N times in `<main>` after save. | `getByRole('main').getByText(uniqueId).count()` |
| **Path-only URL assertions.** `expect(page).toHaveURL(/\/<feature>\/list/)` — never anchor on host. | — |
| **`hasText` with a regex must match the FULL text**, not a substring. For "find a row by id", use a cell-level locator. | `getByRole('cell', { name: new RegExp('^0*' + id + '$') })` |

## 3. Discovery loop (the actual work)

You don't know the feature's DOM. Don't guess — run an exploration spec, read the snapshot, then write the real specs.

### 3.1 Exploration spec — list page

Write `tests/<feature>/_explore.spec.ts`:

```ts
import { test, expect } from '@playwright/test';
import { gotoFeature } from '../helpers';

test.describe('EXPLORE <feature>', () => {
  test('EXPLORE: list page — buttons + structure', async ({ page }) => {
    await gotoFeature(page, '/app/main/<area>/<feature>/list');
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(1_500);

    const buttons = await page.locator('button:visible').evaluateAll((els) =>
      els.map((el) => ({
        text: (el.textContent || '').trim().slice(0, 80),
        aria: el.getAttribute('aria-label'),
        cls: el.className,
      })),
    );
    console.log('\n----- LIST BUTTONS -----');
    for (const b of buttons) console.log(JSON.stringify(b));
    console.log('-----');

    await expect(page.locator('NONEXISTENT-FORCE-FAIL')).toBeVisible({ timeout: 200 });
  });

  test('EXPLORE: create page (direct URL)', async ({ page }) => {
    await gotoFeature(page, '/app/main/<area>/<feature>/create');
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(2_000);
    console.log('\nFinal URL after /create:', page.url());
    await expect(page.locator('NONEXISTENT-FORCE-FAIL')).toBeVisible({ timeout: 200 });
  });
});
```

Run with `npx playwright test _explore`. Both tests fail by design — Playwright dumps the accessibility-tree snapshot to `test-results/<...>/error-context.md`. Read those files.

### 3.2 What to extract from the snapshots

From the **list page** snapshot:
- The "+ NEW" button text (e.g. `"NEW SALES ORDER"`, `"+ NEW INVOICE"`, or absent → no create flow). Note exact casing.
- Page heading text (for `getByRole('heading', { name: /.../i })`).
- Whether table rows have an action menu in the first cell (sales-order pattern: `tr td:first-child button.nth(1)`).
- Whether redirected to a different URL (some modules don't have a list page yet).

From the **create page** snapshot (`/<feature>/create`):
- The save button label — **this varies**: sales-order uses `"Save Changes"` on update and `"Finalize & Save"` on create; inventory-location may use just `"Save"`. Capture the exact text.
- Required fields (the snapshot shows `Customer *` — the asterisk identifies them).
- Default-prefilled fields (Currency=NPR, Exchange=1, Date=today, etc.) — leave these alone.
- Header dropdown DOM order (`getByRole('main').locator('app-bzk-pagination-dropdown').nth(N)`) — list them in order with their label text.
- Per-row dropdown DOM order inside the line-items table.
- Per-row spinbutton DOM order (Quantity / Rate / etc.).
- Optional text fields you can stamp (Memo / Supplier PO / Description).

### 3.3 Exploration spec — view + update pages

Once `_explore.spec.ts` (§3.1) confirms the list works, add a third test that uses the click flow to reach view + update (so you don't hardcode an id):

```ts
test('EXPLORE: view + update via click flow', async ({ page }) => {
  await gotoFeature(page, '/app/main/<area>/<feature>/list');
  await page.waitForLoadState('networkidle');

  // List → row action menu → "View"
  const firstRow = page.locator('table tbody tr').first();
  await firstRow.locator('td').first().locator('button').nth(1).click();
  await page.locator('button.dropdown-item:visible').filter({ hasText: /view/i }).first().click();
  await page.waitForURL(new RegExp('/<feature>/view/\\d+'), { timeout: 15_000 });
  await page.waitForLoadState('networkidle');
  console.log('\nVIEW PAGE URL:', page.url());

  // View → 3-dot → "Edit"
  const moreBtn = page.getByRole('banner').nth(1).locator('button:visible').last();
  await moreBtn.click();
  await page.locator('button.dropdown-item:visible').filter({ hasText: /edit/i }).first().click();
  await page.waitForURL(new RegExp('/<feature>/update/\\d+'), { timeout: 15_000 });
  await page.waitForLoadState('networkidle');
  console.log('\nUPDATE PAGE URL:', page.url());

  await expect(page.locator('NONEXISTENT-FORCE-FAIL')).toBeVisible({ timeout: 200 });
});
```

If the action menu / 3-dot menu doesn't follow this layout (e.g. a simpler module without a 3-dot), you'll see it fail with a clear locator error and can adapt.

### 3.4 Iterate

Run the exploration spec, read the error-context.md files, write down: list selectors, view-page headings, update-form save button text, all required fields, dropdown order. **Do NOT proceed to step 4 until you have all of these.**

Delete the exploration spec at the end (§7).

## 4. Author the four specs

Mirror the sales-order module exactly. The difference is the URL path, save-button label, required-field set, and dropdown order — all extracted in §3.

### 4.1 `tests/<feature>/<feature>.spec.ts` — list + navigation

Copy the structure of `tests/sales-order/sales-order.spec.ts`. Asserts:

1. List loads, has rows.
2. List → action menu → View navigates to `/<feature>/view/{id}` and renders the expected headings.
3. View → 3-dot → Edit navigates to `/<feature>/update/{id}` and the save button is visible (do NOT click).

Use `getByRole('heading', { name: /<heading>/i })` for headings (read the actual heading text from the view-page snapshot). Use `getByRole('cell', { name: ... })` or `getByRole('tabpanel', { name: /^item$/i })` for line-item assertions if applicable.

If the feature uses a different parent area than `sales`, adjust the URL regex but keep the path-only assertion: `expect(page).toHaveURL(/\/<feature>\/list/)`.

### 4.2 `tests/<feature>/update-roundtrip.spec.ts`

Copy `tests/sales-order/update-roundtrip.spec.ts` and adapt:

1. `await navigateListToUpdateForm(page)` — but that helper is sales-order-specific. Either:
   - Write a feature-specific equivalent (`navigateInvoiceListToUpdateForm`) in the spec or in `helpers.ts`, OR
   - Generalize `navigateListToUpdateForm` to accept a URL prefix (preferred — see §5).
2. Stamp Memo + Supplier PO (or whatever optional text fields exist) with `e2e-${Date.now()}`.
3. Open every header dropdown FIRST with `tryChangeDropdown` — list them by name in `dropdownLog` for the diagnostic output.
4. Cycle tabs (Item / Activity / Billing / Files / Classification) — use whatever tabs the feature actually has.
5. Fill text fields LAST with `fillAndBlur`.
6. **Use the right save helper** — `clickSaveAndAssertSuccess(page, orderId)` if the button says "Save Changes". Generalize the helper if the button label differs (see §5).
7. Persistence verification: `getByRole('main').getByText(uniqueId).count() >= 2`.

**Things you MUST skip in the round-trip** (sales-order observations, likely apply broadly):
- Don't change the **Item** dropdown together with numeric tweaks — Item picks reset Quantity / Rate to defaults.
- Don't touch the document **Date** — it can hit period-close validation.
- Don't change a routerLink-style dropdown like Sales Rep — `tryChangeDropdown` detects and recovers, but log it as skipped.

### 4.3 `tests/<feature>/create.spec.ts` — only if "+ NEW" exists

Copy `tests/sales-order/create.spec.ts` and adapt:

1. `await navigateListToCreateForm(page)` — generalize the helper if the CTA label differs (see §5).
2. Pick **every required dropdown** + the server-required ones (sales-order's Location is server-required despite no UI asterisk — anticipate similar hidden requirements; the strict save assertion will surface them).
3. Fill required line-item fields. If Rate doesn't auto-fill from Item, set it via `firstRow.getByRole('spinbutton').nth(1).fill('100')` then blur.
4. Stamp optional text fields.
5. Save with the right helper. For create, use `clickFinalizeSaveAndAssertCreated(page)` (returns the new id).
6. Persistence check on the view page.
7. **List-grew check** — return to the list (`gotoFeature` is OK here, you're entering the module fresh) and assert
   ```ts
   getByRole('cell', { name: new RegExp(`^0*${newId}$`) })
   ```
   The Document No. column pads with leading zeros.

## 5. Helpers — when to add new ones

`tests/helpers.ts` already has every primitive you need. Add a new helper only if:

- **The save-button label differs** from "Save Changes" / "Finalize & Save". Generalize:
  - Add `clickSaveAndAssertSuccess` overload that accepts the button-name regex.
  - Or add a parallel `clickXxxSaveAndAssertSuccess` for the new label.
- **The list → update flow differs** from sales-order's "row action menu → View → 3-dot → Edit". Common variations: row click navigates straight to view, view page lacks a 3-dot menu, edit is a top-right button instead.

When you do add a helper, **mirror the existing JSDoc style** — include the SUCCESS / FAILURE definitions and any cited gotchas. The helpers in `helpers.ts` are the contract; future tests rely on them.

Naming convention: `navigate<Feature>ListToUpdateForm`, `click<Save-button-name>AndAssert<outcome>`.

## 6. Run + iterate

Run the new specs:

```powershell
npx playwright test <feature>
```

The strict save assertion will surface any required-field validation that wasn't picked. When it throws with `"<X> is required"`, add the corresponding pick to the spec (header dropdown, line-item field, etc.) and re-run.

Common iterations you'll see (we hit all of these on sales-order):

| Error text | Fix |
|---|---|
| `"<field> is required"` | Add `tryChangeDropdown` for that header field, or `fillAndBlur` for that text field. |
| `"Location is required for stock movement of item N"` | Pick Location even though no UI asterisk. |
| `"Gross Amount cannot be less than 0"` | Don't combine Item changes with numeric tweaks. |
| `"<field> cannot be less than"` | Spinbutton was set to 0 by a cascade. Set it back via `fillAndBlur`. |

## 7. Cleanup + docs

Once all four specs pass:

1. **Delete the exploration spec** (`tests/<feature>/_explore.spec.ts`).
2. **Update `docs/selectors.md`** — add a new section with the verified selectors, header dropdown order, per-row dropdown order, save-button label, and any feature-specific gotchas.
3. **Update `docs/progress.md`** — bump test count, list what's covered, list any iterations you had to do (so future maintainers know).
4. **Update `docs/patterns.md`** — only if you discovered a new pattern that future features will benefit from. If you only adapted existing patterns, don't touch it.
5. Run the **full** suite once to make sure you didn't regress anything else:
   ```powershell
   npx playwright test
   ```
6. Commit with a focused message:
   ```
   test(<feature>): add list / view / update round-trip / create
   ```
   No AI-attribution trailers (per `CLAUDE.md`).

## 8. Decision tree (TL;DR)

```
User says: "implement automated testing for <feature>"
  │
  ├─ Have list URL? ───── No ──► Ask: "What's the list URL path?"
  │                              (e.g. /app/main/sales/invoice/list)
  │
  ├─ Yes
  │   │
  │   ├─ Run exploration spec on list + create + view+update flow
  │   ├─ Read all error-context.md files
  │   ├─ Extract: heading text, save-button label, required fields,
  │   │   dropdown order, "+ NEW" button label, line-item structure
  │   │
  │   ├─ Author <feature>.spec.ts (list + navigation)
  │   ├─ Author update-roundtrip.spec.ts
  │   ├─ Author create.spec.ts (if + NEW exists)
  │   ├─ Add helpers to helpers.ts only if save-button label OR list/edit
  │   │   flow differs from sales-order
  │   │
  │   ├─ Run new specs; iterate on validation errors (loop until green)
  │   ├─ Delete exploration spec
  │   ├─ Update docs/selectors.md + docs/progress.md
  │   └─ Run FULL suite to confirm no regression
  │
  └─ Done — commit with `test(<feature>): ...`
```

## 9. What NOT to do

- ❌ Hardcode an id (`/view/7`, `/update/7`).
- ❌ Use raw `page.goto('/app/...')` post-login — breaks the session on tenant subdomains.
- ❌ Treat error-toast appearance as a successful outcome.
- ❌ Anchor `^save changes$` (leading icon glyph). Always `/save\s*changes/i`.
- ❌ Combine "change Item" with "+1 to qty" in the same test — the form math fails.
- ❌ Touch the document Date — period-close validation.
- ❌ Skip persistence verification — silent "form swallowed the change" bugs pass without it.
- ❌ Use `--no-verify` on commit, or add AI-attribution trailers.
- ❌ Run destructive specs against a non-test tenant without re-confirming authorization.
