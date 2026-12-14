import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = p => readFileSync(p,'utf8');
test('coaching shares the validated food preference editor and hides unverified fitness forms',()=>{
 const s=read('components/profile/execution-profiles.tsx');
 assert.match(s,/<FoodPreferencesForm\b/); assert.match(s,/loadError \? \(/); assert.match(s,/fieldset[^>]*disabled=\{isSaving\}/);
 assert.match(s,/key=\{user\?\.id \?\? "signed-out"\}/);
});
test('nutrition save uses a synchronous lock and current request generation',()=>{
 const s=read('components/meals/my-meal-plan/food-preferences-form.tsx');
 assert.match(s,/!userId \|\| !state\.form \|\| !foodPreferencesCanSave\(state\) \|\| pending\.current/); assert.match(s,/if \(requestId\.current !== currentRequest\) return;/); assert.match(s,/key=\{user\?\.id \?\? "signed-out"\}/);
});
test('planned exercise only renders confirmed current route/owner data',()=>{
 const s=read('app/(private)/my-workout/exercises/[exerciseId]/page.tsx');
 assert.match(s,/<PlanExerciseDetails key=/); assert.match(s,/state !== "ready" \|\| !detail/);
});
test('reset form has page heading and logical password toggle placement',()=>{
 const s=read('app/reset-password/page.tsx');
 assert.match(s,/<h1 data-ios-auth-heading/);assert.match(s,/data-ios-auth-flow="password-reset"/);assert.match(s,/pending\.current/);assert.match(s,/pe-12/);assert.doesNotMatch(s,/absolute right-0/);
});
test('disabled connection destinations are actual disabled buttons, not anchors',()=>{
 const s=read('components/settings/connected-apps.tsx');
 assert.doesNotMatch(s,/<Button asChild[^>]*disabled=\{!connectionConfigured\}/);assert.match(s,/connectionConfigured \? <Button asChild/);
});
test('admin forms remain unavailable when user/settings load fails; labels are associated',()=>{
 const s=read('components/admin/admin-panels.tsx');
 assert.match(s,/if \(loadError\) return/);assert.match(s,/aria-label="Default welcome frequency"/);assert.match(s,/<Label htmlFor=\{id\}>/);
});
test('all 21 outstanding patterns retain independent browser checks at two widths and two text scales',()=>{
 const s=read('scripts/run-ios-remaining-routes-qa.mjs');
 const manifest=JSON.parse(s.match(/export const remainingRoutePatterns = (\[[\s\S]*?\]);/)[1]);
 const cases=[...s.matchAll(/await test\("([^"]+)"/g)].map(m=>m[1]);
 assert.equal(manifest.length,21); assert.equal(new Set(manifest).size,21); assert.deepEqual(cases,manifest);
 assert.match(s,/for \(const width of \[320, 390\]\)/); assert.match(s,/for \(const scale of \[100, 200\]\)/);
 assert.match(read('scripts/run-rendered-qa.mjs'),/&& remainingRoutesReport\.passed/);
});
