# VFull - Starter Kit Vue 3 + Vite

![VFullLogo](./public/vfull.png)

# Rayan Radio - إذاعة الریّان

<small>Vue 3 + TypeScript + Vite + Tailwind CSS + DaisyUI + i18n + RTL Support</small>

A comprehensive Basalt Mountain heritage radio station website built with Vue 3, featuring full Arabic language and RTL support. This platform provides live streaming, podcasts, and interactive content specializing in Basalt Mountain heritage, folk traditions, and Nabati poetry.

## 🎯 Features

- ✅ **Full Arabic language and RTL support**
- ✅ **Internationalization (i18n)** - Arabic/English
- ✅ **ShoutStream radio player** with live track information, artwork fallback, and audio visualizer
- ✅ **Responsive design** with DaisyUI and Tailwind CSS
- ✅ **Optimized SEO** with Unhead
- ✅ **State management** with Pinia
- ✅ **TypeScript** for type-safe development
- ✅ **GitHub Pages** ready for deployment

## 🗂️ Project Structure

```ini
src/
├── components/          # Reusable components
│   ├── cards/          # Program and news cards
│   ├── nav/            # Navigation components
│   ├── player/         # Persistent ShoutStream live radio player
│   └── sections/       # Page sections
├── pages/              # Website pages
│   ├── News/           # News pages
│   ├── Programs/       # Programs pages
│   ├── Events/         # Events pages
│   ├── Blog/           # Blog pages
│   └── Podcast/        # Podcast pages
├── layouts/            # Page layouts
├── store/              # State management (Pinia)
├── i18n/               # Translation files
├── composables/        # Vue composables
├── types/              # TypeScript types
└── content/            # Data content
```

## 🚀 Development & Deployment

### System Requirements

- Node.js 24+
- npm

### Install Dependencies

```bash
npm install
```

### Start Development Server

```bash
npm run dev
```

### Build for Production

```bash
npm run build
```

### Google Analytics and Tag Manager

The shared HTML template loads `GTM-K5H322X8` once. Its connected destinations are managed in Google Tag Manager: `G-69MK5NGS6G`, `G-YMHJ4Z1JGB`, and `G-BYEVHE4ZSG`. Page views, browser-history navigation, standard scrolls, outbound clicks, downloads, forms, and supported embedded video events are already enabled in the published container. Keep destination configuration there so site code does not send duplicate page views.

The website scrolls inside `[data-page-scroll]`, rather than the browser window. Production builds also send `rayan_content_scroll` when 90% of that content becomes visible after scrolling, once per page view, including visits through Back/Forward. Its parameters are `percent_scrolled`, `page_location`, `page_title`, and `language`; URLs omit query strings and fragments. The event uses the existing Google tag and its connected destinations. Development builds disable this additional measurement. Use this custom event to measure content engagement independently of Google's window-based `scroll` event.

In Tag Assistant, `gtm.init`, `gtm.dom`, `gtm.load`, consent initialization, and `set` messages do not each require an Analytics hit. The reported "Hits delayed" means collection waited for destination configuration; inspect the resulting hits and Analytics Realtime before treating it as an error. See Google's [trigger lifecycle](https://support.google.com/tagmanager/answer/7679319) and [Google tag API reference](https://developers.google.com/tag-platform/gtagjs/reference). After deployment, scroll a page's content past 90% in Tag Assistant and verify one `rayan_content_scroll` hit per connected destination; reload or navigate to another page to start a new view.

### Contact form and API deployment

The contact form uses Gmail API and Google Contacts through a saved inquiry workflow. Authorize `rayanfm90.2@gmail.com`; staff inquiries and confirmation replies go to `inquiries@rayanfm.net`. The selected hosted backend is **Cloudflare Workers + D1**, while the frontend stays on GitHub Pages. An HTML 404 from `/api/contact/challenge` on Pages means the backend has not been connected to that frontend.

Birthday is optional: visitors may enter a day and month, with or without a year. The saved inquiry passes that birthday to the Google Contact. Every inquiry also adds its reference number to the contact's Notes, preserving previous notes and avoiding duplicate references on retries. Existing contacts keep their names and phone numbers; a supplied birthday updates their birthday, and an omitted birthday preserves it. Apply the additive `0003` D1 birthday migration before deploying this backend; the local SQLite backend upgrades its schema at startup. See the [release procedure](docs/CONTACT_SETUP.md#reuse-the-configured-account-and-d1).

The [Worker configuration](deployment/cloudflare/wrangler.jsonc) targets **$0 hosting within Cloudflare's Free quotas**. The Worker is published at `https://rayan-fm-contact-api.rayanfm902.workers.dev`; all five public readiness checks passed, and a production test verified saved intake, replay recovery, and all three Google actions. The published Pages bundles use this API. Cloudflare Queues starts processing after the inquiry is saved in D1, with one Google action per invocation and immediate continuation while work is ready. This removes the previous one-minute pause between emails and contact storage. A once-per-minute Cron Trigger recovers missed wake-ups and due retries. Monitor usage and CPU; no paid upgrade is included. Included Workers Logs capture redacted failures. Follow the [Cloudflare setup instructions](docs/CONTACT_SETUP.md#github-pages-frontend-and-cloudflare-workers--d1) for quota limits and release checks. [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/), [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/), [Queues pricing](https://developers.cloudflare.com/queues/platform/pricing/).

Run `npm run contact:worker:check -- https://rayan-fm-contact-api.rayanfm902.workers.dev` when releasing changes. Push-triggered Pages deployments use this checked-in verified origin and check API readiness before publishing. For a manual Actions deployment, open **Actions → 🚀 Deploy Rayan FM → Run workflow** and optionally change the `contact_api_base_url` input. The workflow no longer reads the `VITE_CONTACT_API_BASE_URL` repository variable. Rebuild Pages after changing the origin because Vite embeds it at build time. Google credentials and the stable challenge secret stay in Worker secrets. No DNS migration is required.

For local development, `npm run dev:with-api` retains the Node/SQLite version, and `npm run contact:worker:dev` runs the Worker locally. The combined Node/Caddy deployment remains available: leave the frontend API variable unset, build the site, set `CONTACT_SERVE_STATIC=true`, and run `npm start` behind an HTTPS reverse proxy.

### Deploy to GitHub Pages

The Programs page uses the public **@RayanFMRadio YouTube catalog** through a separate Cloudflare Worker and D1 database. Setup, API-key restrictions, resumable synchronization, privacy, and release checks are documented in [YouTube catalog setup](docs/YOUTUBE_SETUP.md). The YouTube API key stays in the Worker secret store; `VITE_YOUTUBE_API_BASE_URL` is only a public origin. The Pages workflow checks that the first complete catalog has been published before deploying the new page.

The Actions workflow uses its checked-in API-origin default or the manual `contact_api_base_url` input described above. For a manually invoked local deployment, `VITE_CONTACT_API_BASE_URL` remains supported: supply the public origin in the local build environment; `npm run deploy` does not read GitHub's workflow defaults or inputs.

```bash
VITE_CONTACT_API_BASE_URL=https://rayan-fm-contact-api.rayanfm902.workers.dev npm run deploy
```

## 📱 Available Pages

- **Home** (`/`) - Main page with featured programs and news
- **About** (`/about`) - Information about the radio station
- **Programs** (`/programs`) - Programs list and details
- **News** (`/news`) - Latest news and updates
- **Events** (`/events`) - Events and conferences
- **Blog** (`/blog`) - Blog articles
- **Podcast** (`/podcast`) - Podcast episodes
- **Editorial Standards** (`/editorial-standards`) - Content guidelines
- **Contact** (`/contact`) - Contact information

## 🎨 Design & Colors

The project uses a Druze color scheme based on the five spiritual meanings from the Druze flag:

- **Druze Green** (`#009639`) - al-ʿAql (Intelligence) - Primary color
- **Druze Yellow/Gold** (`#ffd700`) - al-Kalima (Word) - Secondary color
- **Druze Blue** (`#0057b7`) - as-Sābiq (Precedent) - Accent color
- **Druze Red** (`#d7141a`) - an-Nafs (Soul) - Additional color
- **Druze White** (`#ffffff`) - at-Tali (Immanence) - Additional color

### Star Part Classes

The project includes utility classes for styling Druze star elements:

```css
.star-part.green {
  fill: var(--druze-green);
}
.star-part.red {
  fill: var(--druze-red);
}
.star-part.yellow {
  fill: var(--druze-yellow);
}
.star-part.blue {
  fill: var(--druze-blue);
}
.star-part.white {
  fill: var(--druze-white);
}
```

## 🔧 Configuration

### Content Customization

Site settings can be modified in:

- `src/store/useSiteStore.ts` - General settings
- `src/i18n/ar.json` & `src/i18n/en.json` - Text content

### Adding New Programs

- Add data to `src/data/programs.json`
- Or use external API in `src/store/useProgramsStore.ts`

## 🌐 Live Demo

Website available at: [https://rayanfm.net](https://rayanfm.net)

## 🛠️ Technologies Used

### Main Dependencies

- [Vue 3.3.4](https://vuejs.org/) - Progressive JavaScript framework
- [Vue Router 4.2.2](https://router.vuejs.org/) - Official router for Vue.js
- [Vue i18n 9](https://vue-i18n.intlify.dev/) - Internationalization plugin
- [Pinia 2.1.4](https://pinia.vuejs.org/) - State management library
- [Unhead 1.1.29](https://github.com/unjs/unhead) - Document head management
- [VueUse 10.2.1](https://vueuse.org/) - Collection of Vue composition utilities
- [Axios 1.4.0](https://axios-http.com/) - Promise-based HTTP client

### Development Dependencies

- [TypeScript ~5.0.4](https://www.typescriptlang.org/) - Typed superset of JavaScript
- [Vite 4.3.9](https://vitejs.dev/) - Next generation frontend tooling
- [Tailwind CSS 3.3.2](https://tailwindcss.com/) - Utility-first CSS framework
- [DaisyUI 3.2.1](https://daisyui.com/) - Component library for Tailwind CSS
- [Vitest 0.32.0](https://vitest.dev/) - Unit testing framework

## 📞 Contact

- **Email**: info@rayanradio.com
- **Phone**: +966501234567

## 📄 License

This project is licensed under the MIT License.

---

**Developed with ❤️ to serve Basalt Mountain heritage and cultural preservation**

## Features

- 💚[Vue](https://vuejs.org/)
- 🍍[Pinia](https://pinia.esm.dev/)
- 🔄[Vue Router](https://router.vuejs.org/)
- 👨🏽‍💻[VueUse](https://vueuse.org/)
- 🤯[UnHead](https://unhead.harlanzw.com/)
- 🤙🏽[Axios](https://axios-http.com/)
- 🚗[Unplugin Vue Components](https://github.com/antfu/unplugin-vue-components)
- 🚘[Unplugin Auto Import](https://github.com/antfu/unplugin-auto-import)
- ⚡[Vite](https://vitejs.dev/)
- 🧪[Vitest](https://vitest.dev/guide/)
- 🧪[Vue Test Utils](https://next.vue-test-utils.vuejs.org/)
- 🤩[Tailwind CSS](https://tailwindcss.com/)
- 🎨[DaysiUI](https://daisyui.com/)
- 🆔[TypeScript](https://www.typescriptlang.org/)

### Quick Start

## 🔁 SPA Routing on GitHub Pages

If you open a deep link like `/about` or `/programs` directly you may get a 404 on GitHub Pages because it serves static files only. The deploy script copies `index.html` to `404.html` so GitHub Pages serves the app shell for unknown routes and Vue Router (history mode) can render the correct page. Nothing else is required—just run `npm run deploy`.

This fallback handles Vue page routes. It does not create `/api` endpoints; the contact form still needs the separate backend described above.

If you later migrate to Netlify/Vercel, replace this with their native redirect/rewrites (e.g. `_redirects` file).

```bash
# Clone the repo
git clone https://github.com/andrefelipe18/VFull.git my-app

# Enter the project directory
cd my-app

# Instal the dependencies
npm install

# Lift Vite's development server
npm run dev

# Go to http://localhost:5173
```
