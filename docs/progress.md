# Progress

> Read [patterns.md](./patterns.md) before adding new tests.

## Done — 8 tests, all passing (~27s)

### Infrastructure
- [x] Playwright + TypeScript scaffolded with dotenv
- [x] **storageState + tenant origin capture** — `tests/auth.setup.ts` logs in once, saves cookies + the post-login origin (e.g. `https://0.bizakerp.com`) into `playwright/.auth/`
- [x] **Shared helpers** in `tests/helpers.ts`: `gotoFeature`, `openFirstSalesOrderView`, `openUpdateFromCurrentView`, `navigateListToUpdateForm`, `navigateListToCreateForm`, `clickSaveAndAssertSuccess`, `clickFinalizeSaveAndAssertCreated`, `fillAndBlur`, `tryChangeDropdown`, `closeAllPanels`
- [x] Three-project model: `setup` → `auth-flows` (no session) / `authed` (saved session)

### Auth
- [x] Login happy-path (`tests/auth/login.spec.ts`) → asserts landing on `/app/main/dashboard` (path-only — works on either host)

### Sales Order
- [x] List page renders rows
- [x] List → action menu → "View" → view page (click-driven, no hardcoded id)
- [x] View page renders Sales Overview / Primary Information / Items Specification headings + line items (entered via list click)
- [x] List → action → View → 3-dot → "Edit" → update page with Save button visible (full click-driven flow)
- [x] **Full update round-trip** (`tests/sales-order/update-roundtrip.spec.ts`):
  - List-driven navigation (no hardcoded ids)
  - Mutates: Memo, Supplier PO, Expected Delivery Date, first line-item Description, all 4 header dropdowns (Customer / Sales Rep / Location / Currency)
  - Cycles all 5 tabs (Item / Activity / Billing / Files / Classification)
  - Strict `clickSaveAndAssertSuccess()` — fails the test on any visible "cannot be / less than / invalid / required / error / failed" message
  - **Persistence verification** — asserts the run timestamp appears in `<main>` ≥ 2 times after redirect, plus the new delivery date

  Per-run dropdown report (current tenant):
  - Customer, Location: only one record in tenant → "change" re-picks the same value, exercises the UI
  - Currency: real change (NPR ↔ alternative)
  - Sales Representative: each option is wrapped in `<a routerLink>` to the employee profile, so clicking navigates away. Helper detects, presses Back, reports skip.

  Why some fields are intentionally NOT mutated: changing the **line-item Item** dropdown resets qty/rate to defaults; combined with naive numeric increments this produced "Gross Amount cannot be less than 0" and the form rejected the save. Those cascading interactions belong in their own focused tests.

- [x] **Full create round-trip** (`tests/sales-order/create.spec.ts`):
  - List-driven entry via the "+ NEW SALES ORDER" CTA (no direct URL into the create form)
  - Picks: Customer, Location (server-enforced for stock-tracked items even though no `*` in UI), line-item Item, Unit, Tax Code
  - Stamps Memo + Supplier PO with a unique timestamp
  - Strict `clickFinalizeSaveAndAssertCreated()` — captures the new order id from the redirect URL, throws on visible error toasts/banners/inline validation
  - Persistence: timestamp visible ≥ 2 times on the new view page
  - "List grew" verification: returns to `/list`, asserts the Document No. cell (`0*{id}`-padded) is rendered

  Real validation we surfaced and fixed during implementation: server rejects with `"Location is required for stock movement of item N"` when the picked item is stock-tracked. The spec now picks Location proactively.

## Verified patterns (codified in `tests/helpers.ts`)
- **Host-aware nav** — `gotoFeature(page, '/app/...')` resolves against the captured tenant origin (`origin.json`). Never use raw `page.goto('/app/...')` post-login.
- **Click-driven within a module** — direct URL only to enter a list / dashboard. View / update / create are reached via clicks.
- **Strict save outcome** — `clickSaveAndAssertSuccess()` races redirect-to-view (success) vs visible error toast/banner/inline message (failure). Throws on failure with the actual error text.
- **Reactive-form fill order** — open dropdowns and cycle tabs FIRST, fill text fields LAST with `fillAndBlur()`. Without `blur()` the form state isn't notified, so a subsequent re-render wipes the value.
- **Persistence verification** — stamp text fields with a unique timestamp, assert `getByText(stamp).count() >= 2` on the view page after save.
- **`<app-bzk-pagination-dropdown>`** — single click on inner `getByPlaceholder('Search')` opens `.dropdown-panel`; pick from `.dropdown-item:visible:not(.default-item)`. Skip "+ Add New" / "Advanced Search" (admin actions). NOT the same as `<app-bzk-dropdown>`.
- **Save Changes button** — accessible name has a leading icon glyph; match with `/save\s*changes/i`, never anchored.

## Next

### Sales order
- [ ] Filters — apply Date Range / Location / Party / Status, assert row count changes
- [ ] Sidebar navigation — clicking "Sales Order" in the sidebar lands on the list page
- [ ] Delete flow — list → action menu → "Delete" → confirm modal → assert row gone (use a sacrificial order created by the create spec)

### Other entities
- [ ] Customer — list / view / edit / create flows (mirror sales order patterns)
- [ ] Vendor — same
- [ ] Item — same
- [ ] Employee — same (Sales Rep selector pattern came from here)

### Auth edge cases
- [ ] Invalid credentials show an inline error (need to capture the actual error text first)
- [ ] Empty fields show validation errors
- [ ] Logout flow (avatar dropdown → Logout)

## Known issues / gotchas

- Sales Rep dropdown options are wrapped in routerLinks to the employee profile. The `tryChangeDropdown` helper detects the URL change after click and presses Back — recorded as a skip rather than a failure. Likely an app-side quirk; consider raising it.
- Line-item Item / Unit / Tax dropdowns cascade to numeric resets. Don't combine these changes with numeric tweaks in the same test — split into focused tests.
- Setup login uses 30 s timeout. If the tenant is regularly slow, add `retries: 1` for the `setup` project.
- The full-update round-trip leaves cumulative timestamped data on Order #1 (or whichever the list's first row is). That's fine for the test tenant. If you need a clean baseline, manually clear the test data via the UI.

## Conventions adopted

- `tests/auth/**` runs in **`auth-flows`** project (no saved session — exercises login form).
- Everything else runs in **`authed`** project (depends on `setup`).
- Direct URL navigation only to enter a feature module (e.g. `/list`). After that, click-based navigation only.
- Destructive specs are isolated in their own files (`*-roundtrip.spec.ts`, eventually `*-create.spec.ts`) so a read-only run can skip with `--grep-invert roundtrip`.
- Icon-only buttons: target by position (`.nth(N)` / `.last()`) since they have no aria-label.
