// Existing unrelated worker tests use an explicitly unrestricted account.
// Fresh Auth reads/revision changes are tested in household-generation-boundaries.
import {loader} from './load-ts.mjs';
const snapshot=loader()('lib/household-continuity.ts').inspectHousehold();
export const unrestrictedHousehold={currentHouseholdForUser:async()=>snapshot,householdBoundary:()=>null,assertHouseholdUnchanged:async()=>{}};
