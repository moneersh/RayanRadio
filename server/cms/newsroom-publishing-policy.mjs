import { currentMemberCapabilitySql, hasNewsroomCapability } from './newsroom-roles.mjs';

/** A direct Breaking News grant stays bound to the approved version and to the
 * current member's explicit publishing permissions and category scope. */
export const directBreakingApprovalSql = (workflow, post) => `(${workflow}.category_id='breaking-news'
  AND ${workflow}.owner_required=0 AND ${post}.approved_revision IS NOT NULL
  AND ${workflow}.breaking_direct_revision=${post}.approved_revision
  AND ${currentMemberCapabilitySql(`${workflow}.breaking_direct_by`, 'newsroom.posts.breaking-direct', {
    categorySql: `${workflow}.category_id`, publishFlag: 'breaking',
  })})`;

export const mayPublishBreakingDirectly = (identity, metadata) => hasNewsroomCapability(identity, 'newsroom.posts.publish')
  && hasNewsroomCapability(identity, 'newsroom.posts.breaking-direct')
  && identity.newsroomCanPublish === true && identity.newsroomCanPublishBreakingNews === true
  && metadata.category_id === 'breaking-news' && metadata.owner_required !== 1;
