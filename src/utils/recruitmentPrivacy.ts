/** Recruitment forms always run in a document where tracking has never loaded. */
export function isPrivateRecruitmentPath(path: string): boolean {
  const pathname = path.split(/[?#]/, 1)[0];
  return /^\/(?:en\/)?careers\/(?:success\/?|[^/]+\/apply\/?)$/i.test(pathname);
}

export function requiresPrivateDocumentNavigation(path: string): boolean {
  if (typeof window === 'undefined') return false;
  return isPrivateRecruitmentPath(path) !== Boolean((window as Window & { __RAYAN_HR_PRIVATE__?: boolean }).__RAYAN_HR_PRIVATE__);
}
