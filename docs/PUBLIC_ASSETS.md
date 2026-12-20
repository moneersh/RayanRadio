# Public files

Vite copies `public/` directly into the built site. Public paths are also used by CMS-rendered pages, metadata, and installed app icons.

| Location | Contents |
| --- | --- |
| `assets/logos/` | Active station, player, platform, sharing, and app icons |
| `assets/images/` | Studio artwork used by News and Live |
| `assets/flags/` | Language and listener flags, with attribution and license |
| `assets/affiliates/` | ShoutStream referral graphics |
| `images/background/` | Configured hero backgrounds; retain these URLs for CMS pages |
| Root | Favicon, manifest, verification, routing, discovery, and stream playlist files |

Use `assets/logos/rayan-logo.png` for the public station logo. Vue components that import `src/assets/logos/logo.png` use Vite's bundled copy. The standalone player mark is `assets/logos/rayan-player.png`; its preparation details are in [the icon notes](assets/rayan-player-icon.md).

Before deleting an image, check Vue/TypeScript, JSON configuration, CSS, shared modules, CMS renderers, generated clients, `index.html`, and `manifest.json`. The four app icon sizes, player fallback artwork, and alternate backgrounds are referenced indirectly. Update generated News assets with `node scripts/build/news-radio-client.mjs` when their source asset configuration changes.
