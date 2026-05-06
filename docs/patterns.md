# Canonical Patterns

Recipes for adding new feature tests. **Read this first** before writing any new spec — every pattern below has been verified against the real app and is encoded in `tests/helpers.ts`.

---

## 1. Two-rule navigation policy

| Rule | Why |
|---|---|
| **Direct URL only to enter a feature module** (e.g. `gotoFeature(page, '/app/main/sales/order/list')`) | Entering a list is fast and stable. |
| **Everything inside a module is click-driven** — list → action menu → View → 3-dot → Edit; "+ NEW" button → create form; etc. | The test must exercise the actual UI affordances. A list with newly-created records should reach those records *because the list grew* — not because we hardcoded an id. |

**Never** write `page.goto('/app/main/sales/order/view/7')` in a test. **Never** write `page.goto('/app/main/sales/order/update/7')`. Always navigate via clicks from the list.

## 2. Host-agnostic navigation

After login the bizak app redirects from `system.bizakerp.com` (the login host) to a tenant subdomain (e.g. `0.bizakerp.com`). Hardcoding the host or using `page.goto('/app/...')` (which resolves against `baseURL = system.bizakerp.com`) breaks the session for tenants on a numeric subdomain.

Solution wired into the suite:

- `tests/auth.setup.ts` captures the post-login origin into `playwright/.auth/origin.json`.
- `tests/helpers.ts` exposes **`gotoFeature(page, '/app/...')`** which resolves the path against the captured origin.
- All `authed` tests use `gotoFeature` instead of `page.goto` for direct URLs.

```ts
import { gotoFeature } from '../helpers';

await gotoFeature(page, '/app/main/sales/order/list'); // → https://0.bizakerp.com/app/main/sales/order/list
```

URL assertions stay path-only (`/\/sales\/order\/view\/\d+/`) so they match either host.

## 3. Strict save outcome detection

`tests/helpers.ts → clickSaveAndAssertSuccess(page, expectedOrderId)` is the canonical save assertion:

- **SUCCESS** = redirected to `/sales/order/view/{expectedOrderId}` within 25 s.
- **FAILURE** = any visible toast / snackbar / banner / inline message containing `cannot be`, `less than`, `invalid`, `required`, `error`, `failed`, or `must be`.
- On failure it throws with the actual error text + the current URL.

**Never** mark a save as success just because "something happened on the page". Anti-pattern that produced false positives for us:

```ts
// ❌ BAD — error appearance counts as success
const outcomes = await Promise.allSettled([
  page.waitForURL(/\/view\//),
  successToast.waitFor(),
  errorBanner.waitFor(),  // ← this resolving = test passes!
]);
expect(outcomes.some(r => r.status === 'fulfilled')).toBe(true);
```

```ts
// ✅ GOOD — uses the helper which races success vs failure
await clickSaveAndAssertSuccess(page, orderId);
```

## 4. Persistence verification (post-save)

After redirect, **assert the saved data is actually rendered**. Otherwise a silent "form swallowed the change" bug passes the test.

The cheapest check: stamp every text field with a unique timestamp prefix, then count occurrences on the view page.

```ts
const stamp = `e2e-${Date.now()}`;
const newMemo = `Memo updated ${stamp}`;
const newSupplierPo = `PO-${stamp}`;
// ... fill fields ...
await clickSaveAndAssertSuccess(page, orderId);

const uniqueId = stamp.replace('e2e-', '');  // unique number only
await expect(page.getByRole('main').getByText(uniqueId).first()).toBeVisible();
const occurrences = await page.getByRole('main').getByText(uniqueId).count();
expect(occurrences).toBeGreaterThanOrEqual(2);  // memo + supplier PO
```

Avoid asserting full strings via `getByText('Memo updated e2e-1778…')` — text often splits across nested DOM elements and `getByText` exact match fails even when the text is plainly visible.

## 5. Reactive-form fill order

Angular reactive forms re-bind inputs when the form re-renders (dropdown open/close, tab switch, etc.). A `.fill()` made before such a re-render — without a subsequent `.blur()` — gets wiped because the form state hasn't been notified yet.

**Rule:** fill text inputs LAST, after all dropdown / tab interactions, and use the `fillAndBlur(field, value)` helper:

```ts
import { fillAndBlur } from '../helpers';

// ... open all dropdowns, change values, cycle tabs ...

// Now fill text fields. Each blur commits the change into the form state.
await fillAndBlur(page.getByRole('textbox', { name: /memo/i }), newMemo);
await fillAndBlur(page.getByRole('textbox', { name: /supplier po/i }), newSupplierPo);
```

## 6. Component selectors verified in this app

| Component | Selector | Notes |
|---|---|---|
| **`<app-bzk-pagination-dropdown>`** | `page.getByRole('main').locator('app-bzk-pagination-dropdown').nth(N)` | Combobox with searchable, paginated options. Open via `wrapper.getByPlaceholder('Search').click()`. Use `tryChangeDropdown()` helper. |
| **`<app-bzk-dropdown>`** | (different component) | Used for inline pickers like `user_note_direction`. Don't confuse with `pagination-dropdown`. |
| **Bootstrap action menu** | `button.dropdown-item:visible` filtered by `hasText` | Used by row action menus, view-page 3-dot menus. Items are always in DOM but `display: none` until trigger is clicked — always include `:visible`. |
| **Row action cell** | `tr td:first-child button.nth(1)` | First cell has `[0]` expand chevron, `[1]` action menu trigger. |
| **Page-level toolbar** | `getByRole('banner').nth(1)` | The first `<banner>` is the top app bar; the second is the page toolbar (with breadcrumb + 3-dot menu). 3-dot trigger is `.locator('button:visible').last()`. |
| **Save button** | `getByRole('button', { name: /save\s*changes/i })` | Accessible name has a leading icon glyph — DON'T use `^save changes$`. |

## 7. Adding a new feature test — recipe

### 7.1 Pure read tests (list / view)

```ts
import { test, expect } from '@playwright/test';
import { gotoFeature } from '../helpers';

test('view <feature> list page loads', async ({ page }) => {
  await gotoFeature(page, '/app/main/<feature>/list');
  await page.waitForLoadState('networkidle');
  await expect(page).toHaveURL(/\/<feature>\/list/);
  // assertions on heading, rows, etc.
});
```

### 7.2 List → row click → detail

If the row's action menu / structure mirrors sales order:
1. Click `tr td:first-child button.nth(1)` to open the row action menu
2. Click `button.dropdown-item:visible` filtered by the desired action ("View" / "Edit")
3. `waitForURL` against the path regex
4. Capture the id from `page.url().match(/\/view\/(\d+)/)`

If different (no action menu, plain row click), explore first — see §8.

### 7.3 Update / save round-trip

Pattern is in `tests/sales-order/update-roundtrip.spec.ts`. Steps:

1. `await navigateListToUpdateForm(page)` (or feature-specific equivalent) — returns `{ orderId }`
2. **Open every dropdown FIRST** with `tryChangeDropdown(...)`. They re-render the form, so do them before text fills.
3. Cycle tabs.
4. **Fill text fields LAST** with `fillAndBlur(...)`. Stamp them with a unique timestamp.
5. `await clickSaveAndAssertSuccess(page, orderId)` — throws on validation errors.
6. Verify persistence: `getByText(uniqueId)` count ≥ 2 in `<main>`.

### 7.4 Create flow

Pattern is in `tests/sales-order/create.spec.ts`. Helpers: `navigateListToCreateForm(page)` and `clickFinalizeSaveAndAssertCreated(page) → { orderId }`.

Steps:

1. `await navigateListToCreateForm(page)` — clicks the "+ NEW SALES ORDER" CTA from the list, waits for `/sales/order/create`. NEVER navigate to `/create` via direct URL — that bypasses the CTA.
2. **Pick required dropdowns FIRST** with `tryChangeDropdown`:
   - **Customer** (header dropdown index 0) — required, no default.
   - **Location** (header dropdown index 2) — server-enforced for stock-tracked items even though there's no `*` in the UI label. Skipping this produces `"Location is required for stock movement of item N"` after Save.
   - Currency (index 3) defaults to NPR; Exchange Rate defaults to 1; Date defaults to today — leave alone.
   - First-row **Item** (row dropdown index 0). Picking an Item cascades defaults into Unit + Rate.
   - First-row **Unit** (index 1) and **Tax Code** (index 3). On a single-option tenant `tryChangeDropdown` reports "skipped" but the field is satisfied; the strict save will catch any actually-missing required pick.
3. **Fallback for Rate**: if `firstRow.getByRole('spinbutton').nth(1).inputValue()` is empty / 0, fill it with `100` via `fillAndBlur`. Some items don't have a default sales price.
4. **Text fields LAST** with `fillAndBlur` — stamp Memo + Supplier PO with a unique `e2e-${Date.now()}` so persistence is verifiable.
5. `const { orderId } = await clickFinalizeSaveAndAssertCreated(page)`. Helper:
   - asserts the button is visible AND **enabled** (it stays disabled until required fields are valid — disabled-state failure is the clearest "you missed a field" signal),
   - races redirect-to-`/view/{id}` (success) vs visible error toast/banner (failure),
   - returns the new order id from the redirect URL.
6. **Persistence check** on the view page: stamp must appear ≥ 2 times in `<main>` (memo + supplier PO).
7. **List-grew check**: `gotoFeature(page, '/app/main/sales/order/list')` and assert
   ```ts
   getByRole('cell', { name: new RegExp(`^0*${orderId}$`) })
   ```
   is visible. The Document No. column pads ids with leading zeros (`9` → `09`); using a cell-level locator avoids the `hasText` "regex must match the FULL row text" gotcha.

## 8. Discovering selectors on a new page

When you don't know the form's structure, write a **temp exploration test** that loads the page and captures the DOM via a deliberate failure. The error-context.md file Playwright generates contains a full accessibility-tree snapshot.

```ts
// tests/<feature>/_explore-<page>.spec.ts (delete after)
import { test, expect } from '@playwright/test';
import { gotoFeature } from '../helpers';

test('EXPLORE: capture <page> DOM', async ({ page }) => {
  await gotoFeature(page, '/app/main/<feature>/<page>');
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(2_000);
  await expect(page.locator('NONEXISTENT-FORCE-FAIL')).toBeVisible({ timeout: 200 });
});
```

Run it (`npx playwright test _explore-`), then read `test-results/<...>/error-context.md`. The snapshot lists every visible element with its accessibility role + name. From there:

- Look for `formcontrolname="..."` to identify form fields by name.
- Look for `<app-bzk-pagination-dropdown>` for combobox fields.
- Look for `<input>`, `<textarea>`, `<spinbutton>` for primitive inputs.
- Note tab labels, button labels.

Update `docs/selectors.md` with confirmed selectors before deleting the explore spec.

If the accessibility tree doesn't tell you enough, dump the raw HTML via:

```ts
const html = await page.content();
fs.writeFileSync('test-results/explore.html', html);
```

Then `grep -o 'app-[a-z-]*'` to list Angular component tags, `grep -oE 'formcontrolname="[^"]+"'` to list form control names.

## 9. Codegen for live recording

Sometimes the simplest thing is to record the interaction:

```powershell
npx playwright codegen https://system.bizakerp.com/account/login
```

A Chromium opens with a recorder window. Log in, navigate to the page, click around. The recorder window prints the exact selector for each interaction. Copy the relevant lines into the spec, delete the boilerplate (login is handled by `auth.setup.ts`).

This is the fastest path when programmatic clicks aren't triggering the right behavior — a real user action through codegen tells you exactly what selector + event sequence Playwright sees.

## 10. Where the artifacts live

- **Test files** — `tests/**/*.spec.ts`. Each spec is one user flow.
- **Shared helpers** — `tests/helpers.ts`. New helpers go here; tests import from `'../helpers'`.
- **Auth setup** — `tests/auth.setup.ts`. Runs once before every other test, captures session + origin.
- **Saved session** — `playwright/.auth/user.json` (gitignored). Storage state restored to `authed` browser contexts.
- **Captured origin** — `playwright/.auth/origin.json` (gitignored). Read by `gotoFeature()`.
- **HTML report** — `playwright-report/index.html` (gitignored). Generated on every run; open with `npm run report`.
- **Per-test artifacts** — `test-results/<test>/` (gitignored). Contains screenshot, video, trace.zip, error-context.md per test.
- **Trace viewer** — open a trace.zip with `npx playwright show-trace <file>` for full step-by-step replay with DOM snapshots.

## 11. Common traps

- **Don't anchor the Save button regex with `^`.** `getByRole('button', { name: /^save changes$/i })` won't match `" Save Changes"` (leading icon glyph). Use `/save\s*changes/i`.
- **Top-bar global search has accessible name `Search...`** (with ellipsis). Combobox search inputs use `Search` (no dots). Use `getByPlaceholder('Search')` (placeholder is exact) when you want only comboboxes, OR `getByRole('textbox', { name: 'Search', exact: true })`.
- **Dropdown options panel is rendered globally** with `position: fixed; z-index: 99999`. Options sit OUTSIDE the wrapper element — don't try to scope `.dropdown-item` to the wrapper.
- **Some dropdown options are routerLinks** (e.g. Sales Rep options link to the employee profile). Click navigates away. The `tryChangeDropdown` helper detects URL change and recovers via `page.goBack()`.
- **Cascading dropdowns reset other fields.** Changing the Item line-item dropdown resets qty/rate to defaults. Don't combine "change Item" with "+1 to qty" in the same test — the form math fails. Cover them separately.
- **Auto-mode `pickedText: same as current` is real** when a tenant has a single record (e.g. one customer). The helper still picks/clicks but logs no actual data change. The dropdown UI is still verified.
- **`hasText` with a regex must match the element's FULL text**, not a substring. `page.locator('table tbody tr').filter({ hasText: /\b0*9\b/ })` does NOT match a row whose text is `"  09 Everest Co May 06, 2026 …"` because the regex doesn't span the whole row. For "find a row by id" use a cell-level locator: `getByRole('cell', { name: new RegExp('^0*' + orderId + '$') })` or `filter({ has: page.getByRole('cell', { name: ... }) })`.
