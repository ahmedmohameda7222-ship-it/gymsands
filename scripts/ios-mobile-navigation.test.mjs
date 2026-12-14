import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as navigation from '../lib/navigation/mobile-nav.ts';

test('approved iOS tab order and legacy navigation are independent', () => {
  assert.deepEqual(navigation.IOS_MOBILE_TABS?.map(tab => tab.id), ['today', 'train', 'eat', 'progress']);
  assert.deepEqual(navigation.MOBILE_NAV_ITEMS.map(item => item.id), ['today', 'train', 'quick-log', 'eat', 'chatgpt']);
});
const cases = [
  ['/dashboard', 'today'], ['/wellness', 'today'], ['/hydration', 'today'], ['/sleep-recovery', 'today'], ['/habits', 'today'], ['/supplements', 'today'], ['/daily-fit-tasks', 'today'],
  ['/my-workout/plans', 'train'], ['/my-workout/plans/p/edit', 'train'], ['/workouts', 'train'], ['/workouts/x/technique', 'train'], ['/workout-history/scheduled/x', 'train'], ['/workouts/session/day/x', 'train'],
  ['/calories', 'eat'], ['/calories/food-hub', 'eat'], ['/my-meal-plan/shopping', 'eat'], ['/my-recipes/x/cook', 'eat'], ['/progress', 'progress'], ['/personal-records/x', 'progress'],
  ['/settings', null], ['/profile', null], ['/admin', null], ['/login', null], ['/progress-other', null], ['/hydration-other', null],
];
for (const [path, expected] of cases) test(`iOS tab for ${path}`, () => assert.equal(navigation.getIosMobileTab?.(path), expected));
test('legacy active-state semantics are preserved', () => {
  assert.equal(navigation.isMobileRouteActive('/workouts', 'train'), false);
  assert.equal(navigation.isMobileRouteActive('/workout-history', 'train'), false);
  assert.equal(navigation.isMobileRouteActive('/calories/food-hub', 'eat'), true);
});
