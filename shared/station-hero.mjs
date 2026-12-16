// The same radio dial and layout are used by Vue and the server-rendered news archive.
export const STATION_DIAL_WAVE = 'M4 36v8m12-14v20m12-25v30m12-19v8m12-30v52m12-39v26m12-47v68m12-46v24m12-18v12m12-29v46m12-36v26m12-51v76m12-49v22m12-35v48m12-34v20m12-14v8m12-25v42m12-54v66m12-45v24m12-32v40m12-29v18m12-12v6m12-24v42m12-29v18m12-23v28m12-18v8';
export const renderStationDial = () => `<div class="station-hero-dial" dir="ltr" aria-hidden="true"><span class="station-dial-label">RAYAN FM</span><span class="station-dial-frequency">90.2<span>FM</span></span><svg class="station-dial-wave" viewBox="0 0 320 80" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round"><path d="${STATION_DIAL_WAVE}"/></svg><div class="station-dial-scale"><span>88</span><span>90</span><span class="station-dial-marker">90.2</span><span>94</span><span>98</span><span>108</span></div></div>`;
export const renderNewsWaveBackdrop = () => '<div class="news-content-wave-backdrop" aria-hidden="true">' + Array.from({ length: 3 }, () => `<svg class="news-content-wave" viewBox="0 0 320 80" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" preserveAspectRatio="none" aria-hidden="true" focusable="false"><path d="${STATION_DIAL_WAVE}"/></svg>`).join('') + '</div>';
export const STATION_HERO_STYLES = `
.station-hero{position:relative;isolation:isolate;overflow:hidden;background:#25397c url('/images/background/backgroundMic.webp') center/cover;color:#fff;padding:0}
.station-hero.news-hero{background-image:url('/assets/images/live-studio.webp')}
.station-hero .station-hero-shade{position:absolute;inset:0;z-index:-1;background:linear-gradient(100deg,rgb(15 29 71 / 95%),rgb(37 57 124 / 80%) 58%,rgb(26 77 159 / 62%))}
[dir="rtl"] .station-hero .station-hero-shade,.station-hero[dir="rtl"] .station-hero-shade{background:linear-gradient(260deg,rgb(15 29 71 / 95%),rgb(37 57 124 / 80%) 58%,rgb(26 77 159 / 62%))}
.station-hero .station-hero-layout{width:min(1280px,100%);box-sizing:border-box;margin-inline:auto;padding:clamp(64px,7vw,112px) 24px;min-height:540px;display:grid;grid-template-columns:minmax(0,1.5fr) minmax(0,1fr);align-items:center;gap:clamp(32px,6vw,96px)}
.station-hero .station-hero-copy{min-width:0;max-width:680px}
.station-hero .station-hero-eyebrow{display:flex;align-items:center;gap:10px;color:#eef2fc;font-size:13px;font-weight:600;line-height:1.6;margin:0 0 20px}
.station-hero .station-hero-eyebrow::before{content:"";width:24px;height:3px;border-radius:2px;background:#f57e20;flex-shrink:0}
.station-hero .station-hero-copy h1{margin:0;font-size:clamp(40px,5vw,68px);font-weight:800;line-height:1.35;letter-spacing:-.03em;overflow-wrap:anywhere;color:#fff}
[dir="rtl"] .station-hero .station-hero-copy h1{letter-spacing:0}
.station-hero .station-hero-description{max-width:64ch;color:#e0e8f7;font-size:17px;line-height:1.9;margin:20px 0 0}
.station-hero .station-hero-actions{display:flex;flex-wrap:wrap;align-items:center;gap:12px;margin-top:30px}
.station-hero .station-hero-action{display:inline-flex;align-items:center;justify-content:center;gap:10px;min-height:48px;padding:12px 22px;border:1px solid transparent;border-radius:12px;font-weight:700;font-size:14px;color:#172656;background:#f57e20;text-decoration:none}
.station-hero .station-hero-action:hover{background:#ffa356}
.station-hero .smart-share-trigger,.station-hero .news-share-trigger{color:#fff;border-color:rgb(255 255 255 / 35%);background:rgb(255 255 255 / 5%)}
.station-hero .smart-share-trigger:hover,.station-hero .news-share-trigger:hover{color:#fff;border-color:#fff;background:rgb(255 255 255 / 12%)}
.station-hero .station-hero-dial{min-width:0;padding:32px;border:1px solid rgb(255 255 255 / 22%);border-radius:24px;background:linear-gradient(145deg,rgb(255 255 255 / 11%),rgb(255 255 255 / 3%));box-shadow:0 16px 40px rgb(0 0 0 / 10%);backdrop-filter:blur(12px);font-family:"Inter","Segoe UI",sans-serif;text-align:left;color:#fff}
.station-hero .station-dial-label{display:block;font-size:11px;font-weight:600;letter-spacing:.22em;color:#dce5f7}
.station-hero .station-dial-frequency{display:flex;align-items:baseline;gap:10px;font-size:clamp(52px,6vw,84px);font-weight:700;line-height:1.4;letter-spacing:-.06em}
.station-hero .station-dial-frequency>span{font-size:18px;letter-spacing:0;color:#ffb47b}
.station-hero .station-dial-wave{display:block;width:100%;height:72px;margin-block:8px 24px;color:#f57e20;opacity:.9}
.station-hero .station-dial-scale{display:flex;justify-content:space-between;gap:8px;border-top:1px solid rgb(255 255 255 / 25%);padding-top:12px;font-size:10px;color:#dce5f7}
.station-hero .station-dial-marker{color:#ffb47b;font-weight:700}
/* Programs: a vintage-inspired tuner with a warm accent and wide waveform window. */
.station-hero.programs-hero .station-hero-dial{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:16px 12px;padding:24px;border:2px solid rgb(255 180 123 / 45%);border-radius:24px 24px 48px 48px;background:linear-gradient(145deg,#344a84,#172656);box-shadow:0 20px 48px rgb(7 17 48 / 30%);backdrop-filter:none}
.station-hero.programs-hero .station-dial-label{color:#ffcfaa;letter-spacing:.15em}
.station-hero.programs-hero .station-dial-frequency{justify-content:flex-end;gap:6px;color:#fff;font-size:clamp(36px,4vw,58px);line-height:1.15}
.station-hero.programs-hero .station-dial-frequency>span{font-size:13px;color:#ffb47b}
.station-hero.programs-hero .station-dial-wave{grid-column:1/-1;box-sizing:border-box;height:92px;margin:0;padding:10px 14px;border-radius:16px;background:linear-gradient(180deg,rgb(245 126 32 / 15%),rgb(245 126 32 / 4%));border:1px solid rgb(255 180 123 / 22%);color:#ffb47b;opacity:1}
.station-hero.programs-hero .station-dial-scale{grid-column:1/-1;align-items:center;padding:0 5px;border-top:0;color:#dce5f7}
.station-hero.programs-hero .station-dial-marker{padding:5px 8px;border-radius:20px;background:#f57e20;color:#172656}
@media(max-width:767px){.station-hero.programs-hero .station-hero-dial{display:none}}
/* Contact: a bright, compact signal card with a side-by-side frequency and waveform. */
.station-hero.contact-hero .station-hero-dial{display:grid;grid-template-columns:minmax(0,1.1fr) minmax(0,1fr);align-items:center;gap:16px 12px;padding:28px;border:1px solid rgb(255 255 255 / 65%);border-radius:28px;background:linear-gradient(145deg,#fff,#e1eafa);color:#25397c;box-shadow:0 18px 48px rgb(10 20 51 / 28%);backdrop-filter:none}
.station-hero.contact-hero .station-dial-label{grid-column:1/-1;color:#25397c;letter-spacing:.18em}
.station-hero.contact-hero .station-dial-frequency{font-size:clamp(30px,3.3vw,52px);gap:5px;line-height:1.15;letter-spacing:-.06em}
.station-hero.contact-hero .station-dial-frequency>span{font-size:12px;color:#9b4a13}
.station-hero.contact-hero .station-dial-wave{height:56px;margin:0;color:#b75310;opacity:1}
.station-hero.contact-hero .station-dial-scale{grid-column:1/-1;padding:12px 0 0;border-color:rgb(37 57 124 / 18%);color:#536485}
.station-hero.contact-hero .station-dial-marker{color:#a8480d}
/* News: a dark broadcast console with a centered readout, orange frame and meter. */
.station-hero.news-hero .station-hero-dial{padding:28px 24px;border:1px solid rgb(255 255 255 / 20%);border-top:4px solid #f57e20;border-radius:6px;background:linear-gradient(155deg,#172656,#08132f);box-shadow:0 18px 48px rgb(0 0 0 / 30%);text-align:center;backdrop-filter:none}
.station-hero.news-hero .station-dial-label{color:#c7d5f0;letter-spacing:.28em}
.station-hero.news-hero .station-dial-frequency{justify-content:center;color:#fff;font-size:clamp(48px,5vw,76px);font-variant-numeric:tabular-nums;line-height:1.2;letter-spacing:-.04em}
.station-hero.news-hero .station-dial-frequency>span{color:#f57e20;font-size:15px}
.station-hero.news-hero .station-dial-wave{box-sizing:border-box;height:84px;margin-block:18px 12px;padding:10px;color:#ff9f52;opacity:1;border:1px solid rgb(255 255 255 / 10%);border-radius:4px;background:repeating-linear-gradient(0deg,transparent 0 15px,rgb(255 255 255 / 7%) 15px 16px),#0b1735}
.station-hero.news-hero .station-dial-scale{border-top:0;padding-top:0;gap:4px;font-variant-numeric:tabular-nums}
.station-hero.news-hero .station-dial-scale>span{display:flex;align-items:center;flex-direction:column;justify-content:space-between;gap:5px}
.station-hero.news-hero .station-dial-scale>span::before{content:"";width:1px;height:7px;background:rgb(255 255 255 / 35%)}
.station-hero.news-hero .station-dial-scale>.station-dial-marker::before{width:3px;background:#f57e20}
#news-latest-title{scroll-margin-top:120px}
.station-hero :is(a,button):focus-visible{outline:2px solid #f57e20;outline-offset:4px}
@media(max-width:1023px){.station-hero .station-hero-layout{gap:32px;min-height:480px}.station-hero .station-hero-dial{padding:24px}.station-hero .station-dial-frequency{font-size:60px}}
@media(max-width:767px){.station-hero .station-hero-layout{grid-template-columns:minmax(0,1fr);padding:48px 20px 56px;min-height:auto}.station-hero .station-hero-dial{display:none}.station-hero .station-hero-copy h1{font-size:clamp(38px,8vw,54px)}.station-hero .station-hero-description{font-size:15px}}
@media(max-width:1023px){.station-hero.contact-hero .station-hero-dial{padding:20px;gap:12px 8px}}
@media(max-width:767px){.station-hero.contact-hero .station-hero-dial{display:none}}

/* Editorial content backgrounds only; the hero and cards remain unchanged. */
.news-content,.news-article-wrap,.article-wrap{position:relative;isolation:isolate}
.news-content-wave-backdrop{position:absolute;inset:0;z-index:-1;display:flex;flex-direction:column;justify-content:space-between;overflow:hidden;pointer-events:none;color:#f57e20;opacity:.18}
.news-content-wave-backdrop .news-content-wave{display:block;flex-shrink:0;width:100%;height:clamp(62px,10vw,128px)}

/* RSS subscription action in the News section heading. */
.news-content .news-rss-button{display:inline-flex;align-items:center;justify-content:center;gap:10px;min-height:44px;padding:8px 14px;border:1px solid #dbe3f1;border-radius:12px;background:#fff;color:#25397c;font-size:13px;font-weight:700;line-height:1.5;text-decoration:none;box-shadow:0 3px 10px rgb(37 57 124 / 6%);transition:background 180ms ease,border-color 180ms ease}
.news-content .news-rss-button:hover{background:#fff4ea;border-color:#f57e20}
.news-content .news-rss-button:focus-visible{outline:2px solid #f57e20;outline-offset:4px}
.news-content .news-rss-icon{box-sizing:content-box;display:block;flex-shrink:0;width:18px;height:18px;padding:5px;border-radius:8px;background:#fff0e3;color:#b75310}
@media(prefers-reduced-motion:reduce){.news-content .news-rss-button{transition:none}}

.news-rss-subscribe{max-width:100%;min-width:0}
.news-rss-subscribe>summary{width:fit-content;max-width:100%;cursor:pointer;list-style:none;margin-inline-start:auto}
.news-rss-subscribe>summary::-webkit-details-marker{display:none}
.news-rss-subscribe[open]{flex-basis:100%}
.news-rss-panel{box-sizing:border-box;width:min(100%,460px);margin-block-start:12px;margin-inline-start:auto;padding:16px;border:1px solid #dbe3f1;border-radius:14px;background:#fff;box-shadow:0 8px 24px rgb(37 57 124 / 7%);color:#25397c;font-size:13px;line-height:1.7}
.news-rss-panel>p{margin:0 0 12px}
.news-rss-row+ .news-rss-row{margin-top:14px;padding-top:14px;border-top:1px solid #dbe3f1}
.news-rss-row label{display:grid;gap:5px;font-weight:700}
.news-rss-row input{box-sizing:border-box;width:100%;min-width:0;padding:9px 10px;border:1px solid #dbe3f1;border-radius:8px;background:#f5f7fc;color:#25397c;font:12px/1.5 monospace;text-align:left}
.news-rss-actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:8px}
.news-rss-actions :is(button,a){display:inline-flex;align-items:center;justify-content:center;min-height:44px;padding:6px 12px;border:1px solid #cfd9ec;border-radius:8px;background:#fff;color:#25397c;font:inherit;font-weight:700;cursor:pointer;text-decoration:none}
.news-rss-actions .news-rss-copy{background:#25397c;border-color:#25397c;color:#fff}
.news-rss-actions :is(button,a):hover{border-color:#f57e20}
.news-rss-actions :is(button,a):focus-visible,.news-rss-row input:focus-visible{outline:2px solid #f57e20;outline-offset:3px}
.news-rss-panel .news-rss-feedback{margin:10px 0 0;color:#25397c;font-weight:600}
.news-rss-panel .news-rss-feedback:empty{margin:0}
`;
