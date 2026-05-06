# Selectors

Living document of confirmed selectors per page. Tick the row when a test passes against the real page.

## Login (`/account/login`)

| Element | Selector | Verified |
|---|---|---|
| Email input | `input[type="email"]` | ✅ |
| Password input | `input[type="password"]` | ✅ |
| Login button | `getByRole('button', { name: /log in/i })` | ✅ |
| Post-login URL | `/app/main/dashboard` | ✅ |
| Error message (invalid creds) | TBD | ❌ |

## Sales Order — list (`/app/main/sales/order/list`)

| Element | Selector | Verified |
|---|---|---|
| Page heading | `getByRole('heading', { name: /sales order/i })` | ✅ |
| Table rows | `table tbody tr` | ✅ |
| Action cell — 1st icon (expand chevron, NO nav) | `tr td:first-child button:nth-child(1)` | ✅ |
| Action cell — 2nd icon (action-menu trigger) | `tr td:first-child button.nth(1)` | ✅ |
| Action menu items (after trigger click) | `button.dropdown-item:visible` | ✅ |
| "VIEW" item in action menu | `button.dropdown-item:visible` filtered by `/view/i` | ✅ |
| Search input | TBD | ❌ |
| Filter sheet trigger | TBD | ❌ |
| "+ NEW SALES ORDER" CTA | `getByRole('button', { name: /new\s+sales\s+order/i })` | ✅ |
| Document No. cell (padded `0*{id}`) | `getByRole('cell', { name: new RegExp('^0*' + id + '$') })` | ✅ |

## Sales Order — view (`/app/main/sales/order/view/{id}`)

| Element | Selector | Verified |
|---|---|---|
| "Sales Overview" heading | `getByRole('heading', { name: /sales overview/i })` | ✅ |
| "Primary Information" heading | `getByRole('heading', { name: /primary information/i })` | ✅ |
| "Items Specification" heading | `getByRole('heading', { name: /items specification/i })` | ✅ |
| Customer name (Everest Co) | `getByText('Everest Co')` | ✅ |
| Items tabpanel | `getByRole('tabpanel', { name: /^item$/i })` | ✅ |
| Line-item rows | `getByRole('tabpanel', { name: /^item$/i }).locator('table tbody tr')` | ✅ |
| 3-dot menu trigger (top-right) | `getByRole('banner').nth(1).locator('button:visible').last()` | ✅ |
| 3-dot menu items (Edit/Copy/Close/Delete) | `button.dropdown-item:visible` filtered by name | ✅ |
| Status pill ("Open") | TBD | ❌ |
| INVOICE button | TBD | ❌ |

## Sales Order — create (`/app/main/sales/order/create`)

| Element | Selector | Verified |
|---|---|---|
| Finalize & Save button (top + bottom — both work) | `getByRole('button', { name: /finalize\s*&?\s*save/i })` (do NOT use `^finalize`) | ✅ |
| Memo textarea | `getByRole('textbox', { name: /additional notes/i })` | ✅ |
| Supplier PO # input | `getByRole('textbox', { name: /enter supplier po/i })` | ✅ |
| Header dropdowns | `getByRole('main').locator('app-bzk-pagination-dropdown').nth(N)` — DOM order: `0=Customer*, 1=Sales Rep, 2=Location, 3=Currency*` (Currency defaults to NPR) | ✅ |
| Per-row dropdowns | `firstRow.locator('app-bzk-pagination-dropdown').nth(N)` — DOM order: `0=Item*, 1=Unit*, 2=Price Level, 3=Tax Code*` | ✅ |
| Per-row spinbuttons | `firstRow.getByRole('spinbutton').nth(N)` — DOM order: `0=Quantity*, 1=Rate*, 2=Discount Rate, 3=Discount(NRs), 4=Gross, 5=Tax Rate, 6=Tax Amount, 7=Net` | ✅ |
| Required fields (server-enforced) | Customer, Location (for stock-tracked items), Item, Unit, Quantity (default 1), Rate, Tax Code | ✅ |

Notes:
- The Save button is **disabled** until required fields are filled — `clickFinalizeSaveAndAssertCreated()` asserts `toBeEnabled` before click.
- "Location is required for stock movement of item N" — Location is server-enforced when the picked Item is stock-tracked. Always pick Location even though the asterisk isn't shown in the UI.
- Picking an Item cascades defaults into Unit + Rate. Don't combine Item picks with naive numeric edits in the same row.

## Sales Order — update (`/app/main/sales/order/update/{id}`)

| Element | Selector | Verified |
|---|---|---|
| Save Changes button (top + bottom — both work) | `getByRole('button', { name: /save\s*changes/i })` (do NOT use `^save changes$` — leading icon glyph) | ✅ |
| Memo textarea | `getByRole('textbox', { name: /additional notes/i })` | ✅ |
| Supplier PO # input | `getByRole('textbox', { name: /enter supplier po/i })` | ✅ |
| Date input (header) | `getByRole('textbox', { name: 'yyyy-mm-dd' }).nth(0)` | ✅ |
| Expected Delivery Date input | `getByRole('textbox', { name: 'yyyy-mm-dd' }).nth(1)` | ✅ |
| Customer / Sales Rep / Location / Currency dropdowns | `getByRole('main').locator('app-bzk-pagination-dropdown').nth(N)` — DOM order: `0=Customer, 1=Sales Rep, 2=Location, 3=Currency`. Open via inner `getByPlaceholder('Search').click()`. | ✅ |
| Per-row dropdowns (Item / Unit / Price Level / Tax) | `firstRow.locator('app-bzk-pagination-dropdown').nth(N)` — DOM order: `0=Item, 1=Unit, 2=Price Level, 3=Tax`. Same open pattern. | ✅ |
| Dropdown options | `.dropdown-item:visible:not(.default-item)` — globally scoped because the panel is rendered with `position: fixed`. Filter out admin actions (`Add New` / `Advanced Search`). | ✅ |
| Item-section tabs (Item / Activity / Billing / Files) | `getByRole('tab', { name: /^item$/i })` etc. | ✅ |
| Classification tab (Primary Info section) | `getByRole('tab', { name: /classification/i })` | ✅ |
| Items panel | `getByRole('tabpanel', { name: /^item$/i })` | ✅ |
| Line-item Description (1st row) | `tabpanel("Item") tbody tr:first-child td:nth(3) input:first` | ✅ |
| Line-item Quantity (1st row) | `tabpanel("Item") tbody tr:first-child` → `spinbutton` (5th, after #/trash/Item/Desc/Unit) — TBD verify | ❌ |
| Exchange Rate input | `spinbutton` near "Exchange Rate *" label — TBD specific | ❌ |

## Cross-cutting patterns

### Bootstrap dropdowns (action / context menus)
Used by list-row action menus, view-page 3-dot menus, and similar context popups:
- **Trigger** — a button (often icon-only) inside a `.dropdown` wrapper.
- **Menu** — a `.dropdown-menu` sibling containing `button.dropdown-item` entries.
- Items are always in DOM but `display: none` until the trigger is clicked. Always filter `:visible`.
- Menu items have an **icon glyph prefix in the text content** — use `filter({ hasText: /pattern/i })`, NOT `^pattern$`.

Reusable: `page.locator('button.dropdown-item:visible').filter({ hasText: /<label>/i }).first()`.

### `<app-bzk-pagination-dropdown>` (combobox / form-field dropdown)
Used for every form combobox (Customer / Location / Currency / Sales Rep / Item / Unit / Tax Code / etc.). Distinct from Bootstrap dropdowns above — same word "dropdown", totally different DOM. **Note**: `<app-bzk-dropdown>` (without `-pagination-`) is a *different* component used for fields like `user_note_direction`. Don't confuse them.
- **Wrapper** — `<app-bzk-pagination-dropdown>` element. Locate by DOM order via `nth(N)` after scoping to `getByRole('main')` or a row.
- **Trigger** — inner `<input placeholder="Search">` — a single `.click()` opens the panel. Do NOT press Control+A / Delete / ArrowDown before — those break the open behavior.
- **Panel** — `.dropdown-panel` rendered globally with `position: fixed; z-index: 99999`. Uses Angular `*ngIf`, so only exists while open.
- **Options** — `.dropdown-item:visible:not(.default-item)`. The `.selected` modifier marks the current pick.
- **Admin actions** — every list ends with `+ Add New` and `Advanced Search`. Skip these or you'll open a creation modal.

**Gotcha — routerLink options**: some dropdowns (e.g. Sales Rep) wrap each option in a `<a routerLink>` to the entity's view page. Clicking the option navigates away from the form. Detect this by checking `page.url()` before/after the click and recover with `page.goBack()`.

**Gotcha — empty starting value**: when the dropdown has no value selected (e.g. Price Level), the panel may not mount on a single click. Needs a follow-up investigation; for now mark as skipped.

Reference: `tests/sales-order/update-roundtrip.spec.ts → changePaginationDropdown()`.

## How to verify a new page

```bash
npm run codegen -- https://system.bizakerp.com/<path>
```

Click through the flow you want covered. Playwright prints a locator for each interaction in the recorder window — paste the working selector into the spec and tick the row in the table.

## Notes
- The app is Angular but uses **Bootstrap** (not Angular Material) — dropdowns are `.dropdown-menu` / `.dropdown-item`.
- Icon-only buttons have empty/whitespace accessible names — `getByRole('button', { name: ... })` does NOT work for them. Use position (`.nth(N)`, `.last()`) or scope-filter (`button:visible` inside a banner).
- Prefer direct URL navigation (`page.goto('/app/main/...')`) over menu-clicks. Faster and less fragile.
