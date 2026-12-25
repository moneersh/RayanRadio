/** A direct Breaking News grant stays bound to the approved version and to the
 * administrator's current publishing permission and category scope. */
export const directBreakingApprovalSql = (workflow, post) => `(${workflow}.category_id='breaking-news'
  AND ${workflow}.owner_required=0 AND ${post}.approved_revision IS NOT NULL
  AND ${workflow}.breaking_direct_revision=${post}.approved_revision
  AND EXISTS(SELECT 1 FROM newsroom_memberships direct_member
    WHERE direct_member.email=${workflow}.breaking_direct_by AND direct_member.active=1
      AND direct_member.role='admin' AND direct_member.can_publish=1 AND direct_member.can_publish_breaking_news=1
      AND (direct_member.category_ids_json IS NULL OR EXISTS(
        SELECT 1 FROM json_each(direct_member.category_ids_json) WHERE value='breaking-news'))))`;

export const mayPublishBreakingDirectly = (identity, metadata) => identity.newsroomRole === 'admin'
  && identity.newsroomCanPublish === true && identity.newsroomCanPublishBreakingNews === true
  && metadata.category_id === 'breaking-news' && metadata.owner_required !== 1;
