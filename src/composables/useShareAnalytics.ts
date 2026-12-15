import { trackContentShare } from '../utils/analytics';

/** Keep sharing events on the station's existing Google tag. */
export function useShareAnalytics(getType: () => string, getId: () => string) {
  const track = (method: string) => {
    trackContentShare({
      content_type: getType(),
      content_id: getId(),
      share_method: method,
    });
  };
  return { track };
}
