import { trackChairmanEvent, trackContentShare, trackRadioEvent, type ChairmanEventName, type RadioEventName } from '../../../services/analytics/analytics';

/** Keep sharing events on the station's existing Google tag. */
export function useShareAnalytics(getType: () => string, getId: () => string) {
  const track = (method: string) => {
    trackContentShare({
      content_type: getType(),
      content_id: getId(),
      share_method: method,
    });
  };
  const trackRadio = (eventName: RadioEventName | '') => {
    if (getType() === 'live' && eventName) trackRadioEvent(eventName);
  };
  const trackChairman = (eventName: ChairmanEventName | '', method = '') => {
    if (getType() !== 'chairman-message' || !eventName) return;
    trackChairmanEvent(eventName, {
      ...(method ? { method } : {}),
      content_type: 'chairman_message',
      item_id: getId() || 'chairman-message',
    });
  };
  return { track, trackRadio, trackChairman };
}
