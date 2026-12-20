<template>
  <details class="radio-broadcast-configuration">
    <summary>Broadcast configuration</summary>
    <div class="rbc-content">
      <p class="rbc-description">
        Configuration confirmed by Shoutstream. Live measurements appear in the stream snapshot above.
      </p>
      <dl class="rbc-settings">
        <div><dt>Stream server</dt><dd>SHOUTcast 2.6.1.777</dd></div>
        <div><dt>MediaCP service</dt><dd>332</dd></div>
        <div><dt>Stream ID / port</dt><dd>1 / 8078</dd></div>
        <div><dt>Audio codec</dt><dd>HE-AAC (AAC+)</dd></div>
        <div><dt>Configured bitrate</dt><dd>128 kbps</dd></div>
        <div><dt>Sample rate</dt><dd>44.1 kHz</dd></div>
        <div><dt>Configured capacity</dt><dd>1,000 connections</dd></div>
        <div><dt>Delivery / fallback</dt><dd>HTTPS / AutoDJ</dd></div>
      </dl>
      <p class="rbc-note">
        AutoDJ supports live DJ disconnections. Silence detection and an HLS endpoint are unconfirmed;
        the public stream statistics cannot reliably distinguish AutoDJ from a live presenter.
      </p>
      <p class="rbc-note">
        The HTTPS proxy uses the same broadcast service and needs provider confirmation for continuous playback.
        It cannot provide an independent backup if that service is unavailable.
      </p>
    </div>
  </details>
</template>

<style scoped>
.radio-broadcast-configuration { margin: 24px 0 0; border: 1px solid #dfe6f1; border-radius: 12px; background: #fff; }
.radio-broadcast-configuration > summary { padding: 19px 24px; color: #34496d; font-size: .9375rem; font-weight: 700; line-height: 1.6; cursor: pointer; }
.radio-broadcast-configuration > summary:focus-visible { outline: 3px solid #f57e20; outline-offset: 3px; border-radius: 10px; }
.rbc-content { padding: 0 24px 22px; }
.rbc-description { margin: 0 0 16px; color: #76859d; font-size: .875rem; line-height: 1.8; }
.rbc-settings { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0 32px; margin: 0; }
.rbc-settings > div { display: flex; align-items: baseline; justify-content: space-between; gap: 16px; padding: 12px 0; border-bottom: 1px solid #edf0f6; font-size: .875rem; line-height: 1.7; }
.rbc-settings dt { color: #8792a6; }
.rbc-settings dd { max-width: 65%; margin: 0; color: #465d81; font-weight: 600; text-align: right; overflow-wrap: anywhere; font-variant-numeric: tabular-nums; }
.rbc-note { margin: 16px 0 0; max-width: 110ch; color: #76859d; font-size: .8125rem; line-height: 1.8; }
@media (max-width: 700px) { .rbc-settings { grid-template-columns: minmax(0, 1fr); }.radio-broadcast-configuration > summary { padding: 17px 20px; }.rbc-content { padding: 0 20px 19px; } }
</style>
