# FAZCCO — Step 1: State-Dependent District Dropdown Report

**Status:** Complete  
**Database migration:** None required  
**New dependencies:** None

---

## Summary of Changes

1. **State & District Dataset**
   - [src/config/india-states.ts](file:///d:/FEDONIX/fazcco/src/config/india-states.ts): Exported `IndiaStateCode` derived from `INDIA_STATES`.
   - [src/config/india-districts.ts](file:///d:/FEDONIX/fazcco/src/config/india-districts.ts): Created `INDIA_DISTRICTS_BY_STATE: Record<IndiaStateCode, readonly string[]>` covering all 36 Indian states and union territories (including `KL` → `Ernakulam`, `WB` → `Kolkata`, `KA` → `Bengaluru Urban` / `Bengaluru Rural`), plus `getDistrictsForState(stateCode)` and `isDistrictInState(stateCode, district)`.

2. **Server-Side Validation**
   - [src/lib/validation/schemas.ts](file:///d:/FEDONIX/fazcco/src/lib/validation/schemas.ts): Added `.superRefine` checks to `shippingAddressSchema` and `customerAddressSchema` using `isDistrictInState(data.stateCode, data.district)` so districts from other states are rejected while preserving all existing address validation rules.

3. **Checkout & Saved Address Forms**
   - [src/features/checkout/checkout-form.tsx](file:///d:/FEDONIX/fazcco/src/features/checkout/checkout-form.tsx): Replaced the free-text District `TextField` with a controlled `SelectField` populated from `getDistrictsForState(stateCode)`. Disabled until a state is selected, cleared automatically whenever `stateCode` changes, and submitted via `shippingAddress.district`.
   - [src/features/customers/addresses-manager.tsx](file:///d:/FEDONIX/fazcco/src/features/customers/addresses-manager.tsx): Applied the same dependent `SelectField` behavior, clearing `district` on state change, validating via `isDistrictInState` in `clientAddressSchema`, and preserving legacy saved district strings as a `<option value={form.district}>{form.district} (saved)</option>` when editing pre-existing addresses.

4. **Tests**
   - [src/config/india-districts.test.ts](file:///d:/FEDONIX/fazcco/src/config/india-districts.test.ts): Added 5 unit tests covering all 36 state/UT mappings, `KL` → `Ernakulam`, `WB` → `Kolkata`, `KA` → `Bengaluru Urban`, invalid state codes, and Zod schema acceptance/rejection of valid and mismatched state-district pairs.

---

## Verification Results

All checks ran after the final edit:

- `pnpm typecheck` (`tsc --noEmit`): **Passed** (exit code 0)
- `pnpm lint` (`eslint .`): **Passed** (exit code 0)
- `pnpm test` (`vitest run --exclude src/tests/integration/**`): **Passed** — 61 test files, 289 tests passed (including `src/config/india-districts.test.ts`, `src/lib/validation/schemas.test.ts`, `src/app/api/account/account-routes.test.ts`, and `src/features/shipping/service.test.ts`).
