// Only operational codes may cross the private delivery boundary or be stored
// in recruitment diagnostics. Never retain provider response bodies or messages.
const codes = new Set([
  'delivery_unavailable', 'google_not_configured', 'google_owner_not_configured',
  'google_missing_scopes', 'google_owner_mismatch', 'google_invalid_token_response',
  'google_network_error', 'google_invalid_response', 'google_missing_message_id',
  'google_invalid_contact_response', 'google_missing_contact_id', 'google_invalid_contact_group',
  'google_applicant_group_mismatch', 'google_invalid_applicant_contact', 'google_contact_pending',
  'google_contact_email_mismatch', 'google_missing_contact_etag', 'google_contact_lookup_limit',
  'google_contact_membership_failed', 'google_operation_timeout', 'hr_contacts_unavailable',
  'hr_contacts_ambiguous', 'hr_contacts_busy', 'hr_contact_conflict', 'hr_notification_ambiguous',
  'google_authorization_required',
]);

export function deliveryErrorCode(value) {
  return typeof value === 'string' && (codes.has(value) || /^google_http_(?:400|401|403|404|408|409|412|429|5\d\d)$/.test(value))
    ? value : 'delivery_unavailable';
}

export const ambiguousDelivery = value => ['hr_contacts_ambiguous', 'hr_notification_ambiguous'].includes(value);

export function providerDeliveryCode(error) {
  return error?.authorization === true || ['google_not_configured', 'google_owner_not_configured', 'google_missing_scopes', 'google_owner_mismatch', 'google_invalid_token_response'].includes(error?.code)
    ? 'google_authorization_required' : deliveryErrorCode(error?.code);
}
