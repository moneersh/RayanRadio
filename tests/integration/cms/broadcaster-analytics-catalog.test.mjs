import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_NEWSROOM_ROLES, NEWSROOM_CAPABILITIES, effectiveNewsroomPermissions, rolePermissions, validRolePermissions } from '../../../shared/newsroom-roles.mjs';

const analyticsReads = ['newsroom.analytics.website.read', 'newsroom.analytics.radio.read'];

test('Broadcaster preset grants the two analytics reports independently of publishing flags', () => {
  const broadcaster = DEFAULT_NEWSROOM_ROLES.find(role => role.id === 'broadcaster');
  assert.ok(validRolePermissions(broadcaster.permissions));
  for (const id of analyticsReads) {
    assert.ok(broadcaster.permissions.includes(id));
    assert.ok(effectiveNewsroomPermissions(broadcaster).has(id));
    const capability = NEWSROOM_CAPABILITIES.find(value => value.id === id);
    assert.ok(capability.nameEn.trim()); assert.ok(capability.nameAr.trim());
  }
  assert.ok(broadcaster.permissions.includes('newsroom.announcements.live'));
  assert.ok(!broadcaster.permissions.includes('newsroom.posts.publish'));
  assert.ok(!broadcaster.permissions.includes('newsroom.announcements.create'));
});

test('analytics report capabilities remain independently selectable and do not add website controls', () => {
  for (const id of analyticsReads) assert.ok(validRolePermissions(['newsroom.access', id]));
  assert.equal(validRolePermissions(analyticsReads), false);
  assert.deepEqual(rolePermissions(['newsroom.access', 'newsroom.analytics.radio.manage']), []);
  assert.deepEqual(rolePermissions(['newsroom.access', 'newsroom.analytics.radio.visibility']), []);
  for (const role of DEFAULT_NEWSROOM_ROLES.filter(value => value.id !== 'broadcaster')) {
    for (const id of analyticsReads) assert.ok(!role.permissions.includes(id), `${role.id} keeps its existing defaults`);
  }
});
