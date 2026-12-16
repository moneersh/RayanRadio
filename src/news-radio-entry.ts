import { installNewsRadio } from './features/radio/services/news-radio';
import { installNewsShare } from './features/sharing/services/news-share';
import { installNewsNavigation } from './components/layout/news-navigation';
import { installNewsRss } from './features/news/services/news-rss';
installNewsNavigation();
installNewsRss();
installNewsRadio();
installNewsShare();
