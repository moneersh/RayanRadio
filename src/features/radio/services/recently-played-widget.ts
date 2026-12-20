import { SHOUTSTREAM_LINKS } from '../config/shoutstream';

export const RECENTLY_PLAYED_MESSAGE = 'rayan-recently-played';

/** The vendor owns a polling timer without a destroy API; a frame scopes its lifetime. */
export function recentlyPlayedDocument(locale: string): string {
  const arabic = locale === 'ar';
  return `<!doctype html>
<html lang="${arabic ? 'ar' : 'en'}" dir="${arabic ? 'rtl' : 'ltr'}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' https://broadcast.shoutstream.co.uk; style-src 'unsafe-inline' https://broadcast.shoutstream.co.uk; connect-src https://broadcast.shoutstream.co.uk; img-src https: data:; base-uri 'none'; form-action 'none'">
<style>
html,body{margin:0;padding:0;background:transparent;color:#dce5f7;font:600 12px/1.7 'Segoe UI',Tahoma,Arial,sans-serif}
#rayan-recent-widget ul{display:grid;gap:6px;margin:0;padding:0;list-style:none}
#rayan-recent-widget ul li{display:grid;grid-template-columns:42px minmax(0,1fr);align-items:center;gap:10px;min-height:58px;margin:0;padding:7px 9px;border:1px solid rgb(255 255 255 / 14%);border-radius:10px;background:rgb(255 255 255 / 5%);box-sizing:border-box}
#rayan-recent-widget ul li img{display:block;width:42px;height:42px;margin:0;border-radius:7px;object-fit:cover;background:rgb(255 255 255 / 8%)}
#rayan-recent-widget ul li div{display:-webkit-box;min-width:0;height:auto;margin:0;color:#e1e8f7;font:inherit;line-height:1.7;text-align:start;overflow-wrap:anywhere;overflow:hidden;-webkit-line-clamp:2;-webkit-box-orient:vertical}
</style></head><body>
<div id="rayan-recent-widget" data-widget="mcp-recently-played" data-name="8078" data-limit="5" data-covers="true"></div>
<script>
const widget = document.getElementById('rayan-recent-widget');
function report() {
  widget.querySelectorAll('img').forEach(image => { image.alt = ''; });
  widget.querySelectorAll('li div').forEach(title => { title.dir = 'auto'; });
  parent.postMessage({ type: '${RECENTLY_PLAYED_MESSAGE}', ready: Boolean(widget.querySelector('li')), height: document.body.scrollHeight }, '*');
}
new MutationObserver(report).observe(widget, { childList: true, subtree: true });
if (typeof ResizeObserver !== 'undefined') new ResizeObserver(report).observe(document.body);
document.addEventListener('load', report, true);
document.addEventListener('error', event => { if (event.target.tagName === 'IMG') event.target.style.opacity = '0'; report(); }, true);
window.addEventListener('resize', report);
</script>
<script src="${SHOUTSTREAM_LINKS.widgetsScript}"></script>
</body></html>`;
}
