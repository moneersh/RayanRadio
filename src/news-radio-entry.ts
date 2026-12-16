import { installNewsRadio } from './features/radio/services/news-radio';
import { installNewsShare } from './features/sharing/services/news-share';
import { installNewsNavigation } from './components/layout/news-navigation';
installNewsNavigation();
installNewsRadio();
installNewsShare();
