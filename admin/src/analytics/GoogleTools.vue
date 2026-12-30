<script setup lang="ts">
import { formatTimestamp } from './report';

defineProps<{ owner: boolean; checking: boolean; failed: boolean; generatedAt: string | null }>();
const analyticsUrl = 'https://analytics.google.com/analytics/web/#/p565274094';
const searchConsoleUrl = 'https://search.google.com/search-console?resource_id=https%3A%2F%2Frayanfm.net%2F';
</script>

<template>
  <section
    class="google-tools"
    aria-labelledby="google-tools-title"
  >
    <h2 id="google-tools-title">
      Your Google tools
    </h2>
    <p>Use website reports to understand visits. Use search reports to understand how people find the station on Google.</p>
    <div class="google-tool-cards">
      <section aria-labelledby="google-visitors-title">
        <h3 id="google-visitors-title">
          Website visitors · Google Analytics
        </h3>
        <p
          class="google-analytics-status"
          role="status"
        >
          {{ generatedAt ? 'A website report has been received from Google Analytics.' : checking ? 'Checking website reporting…' : failed ? 'A website report has not been received. Use Retry to check the connection.' : 'Website reporting has not been checked yet.' }}
        </p>
        <p v-if="generatedAt">
          Last successful report: <time :datetime="generatedAt">{{ formatTimestamp(generatedAt) }}</time>.
        </p>
        <p>Reports cover completed days. New activity can take 24–48 hours to finish processing.</p>
        <a
          v-if="owner"
          class="google-tools-analytics-link"
          :href="analyticsUrl"
          target="_blank"
          rel="noopener noreferrer"
        >Open the station’s Google Analytics</a>
      </section>
      <section aria-labelledby="google-search-title">
        <h3 id="google-search-title">
          Google Search visibility · Search Console
        </h3>
        <p class="google-search-status">
          Search Console ownership has not been checked by this dashboard. A verification file on the website does not confirm the account’s current access.
        </p>
        <a
          v-if="owner"
          class="google-tools-search-link"
          :href="searchConsoleUrl"
          target="_blank"
          rel="noopener noreferrer"
        >Open Search Console to check ownership</a>
        <p v-else>
          The station owner can check ownership in Google Search Console.
        </p>
      </section>
    </div>
    <details class="google-tools-glossary">
      <summary>What do these figures mean?</summary>
      <dl>
        <div><dt>Visitors</dt><dd>An estimate of people using the website. The same person can appear on more than one device.</dd></div>
        <div><dt>Visits (sessions)</dt><dd>A set of interactions during a visit. One visitor can make several visits.</dd></div>
        <div><dt>Page views</dt><dd>How many times pages were viewed, including repeat views.</dd></div>
        <div><dt>Search clicks and impressions</dt><dd>A search click opens a result from Google. An impression means a page appeared in search results; it does not mean someone visited the website.</dd></div>
      </dl>
    </details>
    <details
      v-if="owner"
      class="google-owner-checklist"
    >
      <summary>Owner setup checklist</summary>
      <ol>
        <li>Open Google Analytics with the owner’s account and check the station’s website property. If Google shows data but this CMS cannot load a report, ask the site maintainer to check reporting access.</li>
        <li>Open Search Console and check access to https://rayanfm.net/. Review its ownership and sitemap status there.</li>
        <li>Keep approval steps separate: Google reporting access, Search Console ownership, advertising approval, and Meta app review each have their own status. If Meta says “pending review”, Meta still needs to complete that approval step.</li>
      </ol>
    </details>
  </section>
</template>

<style scoped>
.google-tools { margin-block: 20px 24px; padding: 22px; border: 1px solid #dfe6f1; border-radius: 12px; background: #f8faff; color: #53698a; font-size: .875rem; line-height: 1.8; }
h2 { margin: 0; color: #34496d; font-size: 1.0625rem; font-weight: 700; }
h3 { margin: 0 0 8px; color: #34496d; font-size: .9375rem; font-weight: 700; }
p { margin-block: 8px 12px; }
.google-tool-cards { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; margin-top: 16px; }
.google-tool-cards > section { min-width: 0; padding: 17px; border: 1px solid #e1e7f2; border-radius: 10px; background: #fff; }
a { display: inline-flex; align-items: center; min-height: 44px; padding-block: 8px; color: #25397c; font-weight: 650; text-decoration: underline; text-underline-offset: 3px; }
details { margin-top: 16px; }
summary { min-height: 44px; padding-block: 9px; color: #344d80; font-weight: 650; cursor: pointer; }
dl { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px 24px; margin-top: 10px; }
dt { color: #34496d; font-weight: 700; }
dd { margin: 4px 0 0; }
ol { margin: 8px 0 0; padding-inline-start: 22px; }
li + li { margin-top: 8px; }
:is(a,summary):focus-visible { outline: 3px solid #f57e20; outline-offset: 3px; }
@media (max-width: 700px) { .google-tools { padding: 18px; } .google-tool-cards, dl { grid-template-columns: minmax(0, 1fr); } }
</style>
