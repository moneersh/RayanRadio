import { isPrivateRecruitmentPath } from '../../features/careers/utils/recruitmentPrivacy';

type AnalyticsEventCommand = ['event', string, object];
type AnalyticsWindow = Window & {
  gtag?: (...command: AnalyticsEventCommand) => void;
  dataLayer?: unknown[];
};

/** Reuse the installed Google tag and its queue without loading site content. */
export function sendAnalyticsEvent(...command: AnalyticsEventCommand) {
  if (isPrivateRecruitmentPath(window.location.pathname)) return;
  const browser = window as AnalyticsWindow;
  if (typeof browser.gtag === 'function') {
    browser.gtag(...command);
    return;
  }

  const queue = browser.dataLayer ||= [];
  function enqueue(..._command: AnalyticsEventCommand) {
    // Match the Arguments entries expected by the existing Google tag.
    // eslint-disable-next-line prefer-rest-params
    queue.push(arguments);
  }
  enqueue(...command);
}
