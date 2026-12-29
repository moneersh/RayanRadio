<script setup lang="ts">
import { computed, onActivated, onBeforeUnmount, onDeactivated, onMounted, ref } from 'vue';
import { CMS_TIME_ZONE_LABEL, cmsDateTimeIso } from './time';
import {
  MESSENGER_TOPICS, MESSENGER_TOPIC_LABELS, messengerApi, messengerSession, messengerCount, messengerDate, messengerFailure, messengerLink, messengerConnectionIssue,
  type MessengerAuditEvent, type MessengerCampaign, type MessengerConnectionCheck, type MessengerContact, type MessengerPreview,
  type MessengerRules, type MessengerSignal, type MessengerStatus, type MessengerTemplate, type MessengerTopic,
} from './messenger';

type Tab = 'overview' | 'audience' | 'campaigns' | 'templates' | 'rules';
type MessengerSnapshot = [MessengerStatus, { contacts: MessengerContact[]; nextCursor: string | null }, { campaigns: MessengerCampaign[] }, { templates: MessengerTemplate[] }, MessengerRules | null, { events: MessengerAuditEvent[] }];
const tabs: { id: Tab; label: string }[] = [{ id: 'overview', label: 'Overview' }, { id: 'audience', label: 'Audience' }, { id: 'campaigns', label: 'Campaigns' }, { id: 'templates', label: 'Templates' }, { id: 'rules', label: 'Rules & activity' }];
const tab = ref<Tab>('overview');
const status = ref<MessengerStatus | null>(null);
const connection = ref<MessengerConnectionCheck | null>(null);
const connectionIssue = computed(() => connection.value ? messengerConnectionIssue(connection.value) : null);
const contacts = ref<MessengerContact[]>([]);
const nextCursor = ref<string | null>(null);
const campaigns = ref<MessengerCampaign[]>([]);
const templates = ref<MessengerTemplate[]>([]);
const rules = ref<MessengerRules | null>(null);
const audit = ref<MessengerAuditEvent[]>([]);
const templateDrafts = ref<Record<string, { text: string; baseRevision: number }>>({});
const previews = ref<Record<string, { revision: number; value: MessengerPreview }>>({});
const campaignDraft = ref({ name: '', topic: 'episodes' as MessengerTopic, text: '', url: '', scheduledAt: '' });
const campaignLength = computed(() => {
  const url = campaignDraft.value.url.trim();
  return campaignDraft.value.text.trim().length + (url ? (messengerLink(url) || url).length + 2 : 0);
});
const cancelId = ref<string | null>(null);
const deleteId = ref<string | null>(null);
const loading = ref(false);
const operation = ref<string | null>(null);
const problem = ref('');
const notice = ref('');
const loaded = ref(false);
let active = true;
let generation = 0;
let controller: AbortController | undefined;
const busy = computed(() => loading.value || operation.value !== null);
const topicLabel = (topic: MessengerTopic) => rules.value?.topics.find(item => item.id === topic)?.label || MESSENGER_TOPIC_LABELS[topic];
const overview = computed(() => [
  { label: 'Contacts', value: status.value?.stats?.contacts },
  { label: 'Subscribed', value: status.value?.stats?.subscribed },
  { label: 'Eligible now', value: status.value?.stats?.eligible },
  { label: 'Sent today', value: status.value?.stats?.sentToday },
  { label: 'Needs review', value: status.value?.stats?.reviewRequired },
]);

async function readSnapshot(signal: MessengerSignal): Promise<MessengerSnapshot> {
  const configuration = await messengerApi.status(signal);
  if (!configuration.configured) return [configuration, { contacts: [], nextCursor: null }, { campaigns: [] }, { templates: [] }, null, { events: [] }];
  const [audience, campaignData, templateData, ruleData, activity] = await Promise.all([
    messengerApi.contacts('', signal), messengerApi.campaigns(signal), messengerApi.templates(signal), messengerApi.rules(signal), messengerApi.audit(signal),
  ]);
  return [configuration, audience, campaignData, templateData, ruleData, activity];
}
function applySnapshot(data: Awaited<ReturnType<typeof readSnapshot>>) {
  const [configuration, audience, campaignData, templateData, ruleData, activity] = data;
  const previousTemplates = new Map(templates.value.map(item => [item.id, item]));
  for (const item of templateData.templates) {
    const draft = templateDrafts.value[item.id];
    if (!draft || draft.text === previousTemplates.get(item.id)?.text) templateDrafts.value[item.id] = { text: item.text, baseRevision: item.revision };
  }
  status.value = configuration;
  contacts.value = audience.contacts;
  nextCursor.value = audience.nextCursor;
  campaigns.value = campaignData.campaigns;
  templates.value = templateData.templates;
  rules.value = ruleData;
  audit.value = activity.events;
  loaded.value = true;
}
async function load() {
  if (busy.value) return;
  const current = ++generation;
  controller?.abort();
  const requestController = new AbortController();
  controller = requestController;
  loading.value = true;
  problem.value = '';
  previews.value = {};
  try {
    await messengerSession(requestController.signal);
    const data = await readSnapshot(requestController.signal);
    if (active && current === generation) applySnapshot(data);
  } catch (cause) { if (active && current === generation) problem.value = messengerFailure(cause); }
  finally { if (active && current === generation) loading.value = false; }
}
async function perform(key: string, action: (signal: MessengerSignal) => Promise<void>) {
  if (busy.value) return;
  const current = ++generation;
  const requestController = new AbortController();
  controller?.abort();
  controller = requestController;
  operation.value = key;
  problem.value = '';
  notice.value = '';
  try { await action(requestController.signal); }
  catch (cause) {
    if (active && current === generation) { previews.value = {}; problem.value = messengerFailure(cause); }
  } finally { if (active && current === generation) operation.value = null; }
}
async function refreshSaved(signal: MessengerSignal) {
  if (signal.aborted) return;
  const current = generation;
  const data = await readSnapshot(signal);
  if (active && !signal.aborted && current === generation) { applySnapshot(data); previews.value = {}; }
}
async function checkMetaConnection() {
  if (busy.value) return;
  connection.value = null;
  await perform('connection', async signal => {
    const result = await messengerApi.connection(signal);
    if (active && !signal.aborted) connection.value = result;
  });
}
async function createCampaign() {
  const draft = campaignDraft.value;
  if (draft.url.trim() && (!messengerLink(draft.url.trim()) || draft.url.trim().length > 500)) { problem.value = 'Use a Rayan FM or YouTube HTTPS link of up to 500 characters, or leave the link blank.'; return; }
  if (campaignLength.value > 2000) { problem.value = 'The message and link together must fit within 2000 characters, including their separator. Shorten the message or link.'; return; }
  let scheduledAt: string | undefined;
  if (draft.scheduledAt) {
    const instant = cmsDateTimeIso(draft.scheduledAt);
    const time = instant ? Date.parse(instant) : NaN;
    if (!Number.isFinite(time) || time < Date.now() - 60000 || time > Date.now() + 30 * 86400000) { problem.value = 'Choose a schedule within the next 30 days.'; return; }
    scheduledAt = instant!;
  }
  await perform('create', async signal => {
    await messengerApi.create({ name: draft.name.trim(), topic: draft.topic, text: draft.text.trim(), url: draft.url.trim(), ...(scheduledAt ? { scheduledAt } : {}) }, signal);
    if (!active || signal.aborted) return;
    campaignDraft.value = { name: '', topic: 'episodes', text: '', url: '', scheduledAt: '' };
    await refreshSaved(signal);
    if (active && !signal.aborted) notice.value = 'Campaign draft saved. Preview its audience before approval.';
  });
}
async function previewCampaign(campaign: MessengerCampaign) {
  await perform(`preview:${campaign.id}`, async signal => {
    const value = await messengerApi.preview(campaign.id, signal);
    if (active && !signal.aborted) previews.value[campaign.id] = { revision: campaign.revision, value };
  });
}
function currentPreview(campaign: MessengerCampaign) {
  const preview = previews.value[campaign.id];
  return preview?.revision === campaign.revision ? preview.value : undefined;
}
async function approveCampaign(campaign: MessengerCampaign) {
  if (!status.value?.configured || !currentPreview(campaign)?.eligibleCount) return;
  await perform(`approve:${campaign.id}`, async signal => {
    await messengerApi.approve(campaign.id, campaign.revision, signal);
    await refreshSaved(signal);
    if (active && !signal.aborted) notice.value = status.value?.sendEnabled ? 'Campaign approved and scheduled. Eligibility is checked again before delivery.' : 'Campaign approved and scheduled. Server-side sending is disabled.';
  });
}
async function controlCampaign(campaign: MessengerCampaign, action: 'pause' | 'resume' | 'cancel') {
  await perform(`${action}:${campaign.id}`, async signal => {
    await messengerApi.control(campaign.id, action, signal);
    await refreshSaved(signal);
    if (active && !signal.aborted) { cancelId.value = null; notice.value = `Campaign ${action === 'pause' ? 'paused' : action === 'resume' ? 'resumed' : 'cancelled'}.`; }
  });
}
async function moreContacts() {
  if (!nextCursor.value) return;
  await perform('contacts', async signal => {
    const data = await messengerApi.contacts(nextCursor.value || '', signal);
    if (active && !signal.aborted) { contacts.value = [...new Map([...contacts.value, ...data.contacts].map(item => [item.id, item])).values()]; nextCursor.value = data.nextCursor; }
  });
}
async function deleteContact(contact: MessengerContact) {
  await perform(`delete:${contact.id}`, async signal => {
    await messengerApi.deleteContact(contact.id, signal);
    await refreshSaved(signal);
    if (active && !signal.aborted) { deleteId.value = null; notice.value = 'Contact deleted from the custom Messenger system.'; }
  });
}
function templateConflict(template: MessengerTemplate) { return templateDrafts.value[template.id]?.baseRevision !== template.revision; }
function resetTemplate(template: MessengerTemplate) { templateDrafts.value[template.id] = { text: template.text, baseRevision: template.revision }; }
async function saveTemplate(template: MessengerTemplate) {
  const draft = templateDrafts.value[template.id];
  if (!draft || templateConflict(template)) return;
  await perform(`template:${template.id}`, async signal => {
    const saved = await messengerApi.saveTemplate(template.id, draft.text.trim(), draft.baseRevision, signal);
    if (!active || signal.aborted) return;
    templateDrafts.value[template.id] = { text: saved.text, baseRevision: saved.revision };
    await refreshSaved(signal);
    if (active && !signal.aborted) notice.value = 'Message template saved.';
  });
}
function stop() { active = false; generation++; controller?.abort(); loading.value = false; operation.value = null; }
onMounted(() => { void load(); });
onActivated(() => { if (!active) { active = true; void load(); } });
onDeactivated(stop);
onBeforeUnmount(stop);
</script>

<template>
  <main
    class="messenger-page"
    :aria-busy="busy"
  >
    <header class="messenger-heading">
      <div>
        <p class="messenger-eyebrow">
          RAYAN FM · AUDIENCE
        </p><h1>Messenger</h1><p>Manage the custom Messenger audience, Arabic replies and approved campaigns.</p>
      </div>
      <button
        class="button button-secondary"
        type="button"
        :disabled="busy"
        @click="load"
      >
        Reload saved data
      </button>
    </header>
    <p
      v-if="problem"
      class="messenger-alert"
      role="alert"
    >
      {{ problem }}
    </p>
    <p
      v-if="notice"
      class="messenger-notice"
      role="status"
    >
      {{ notice }}
    </p>
    <p
      v-if="loading && !loaded"
      class="messenger-empty"
      role="status"
    >
      Loading Messenger data…
    </p>
    <template v-if="loaded && status">
      <section
        class="messenger-connection"
        aria-label="Messenger connection"
      >
        <strong>{{ status.configured ? 'Custom Messenger configured' : 'Server configuration needed' }}</strong>
        <span :class="{ 'messenger-paused': !status.sendEnabled }">{{ status.sendEnabled ? 'Sending enabled' : 'Sending disabled on the server' }}</span>
        <p v-if="!status.configured">
          Audience and campaign data are unavailable until the custom Messenger service is configured.
        </p>
        <p v-else-if="!status.sendEnabled">
          Drafts and reviews can be prepared. Approved campaigns will wait while server-side sending is disabled.
        </p>
        <ul v-if="status.limitations.length">
          <li
            v-for="limitation in status.limitations"
            :key="limitation"
          >
            {{ limitation }}
          </li>
        </ul>
        <div class="messenger-meta-check">
          <button
            class="button button-secondary"
            type="button"
            :disabled="busy"
            @click="checkMetaConnection"
          >
            {{ operation === 'connection' ? 'Checking Meta connection…' : 'Check Meta connection' }}
          </button>
          <p class="messenger-help">
            This checks Page identity and webhook subscriptions; message delivery is tested separately.
          </p>
          <section
            v-if="connection"
            class="messenger-meta-result"
            aria-label="Meta connection check"
          >
            <dl class="messenger-meta-badges">
              <div>
                <dt>Page identity</dt><dd :class="{ verified: connection.pageVerified === true }">
                  {{ connection.pageVerified === true ? 'Verified' : 'Not verified' }}
                </dd>
              </div>
              <div>
                <dt>App subscription</dt><dd :class="{ verified: connection.appSubscribed === true }">
                  {{ connection.appSubscribed === true ? 'Verified' : 'Not verified' }}
                </dd>
              </div>
              <div>
                <dt>Required events</dt><dd :class="{ verified: connection.requiredFieldsSubscribed === true }">
                  {{ connection.requiredFieldsSubscribed === true ? 'Verified' : 'Not verified' }}
                </dd>
              </div>
            </dl>
            <p class="messenger-help">
              Page {{ connection.pageId || 'not verified' }} · App {{ connection.appId || 'not verified' }} · {{ connection.graphVersion || 'Version unavailable' }} · Checked {{ messengerDate(connection.checkedAt) }}
            </p>
            <p
              v-if="connectionIssue"
              class="messenger-alert"
              role="alert"
            >
              {{ connectionIssue }}
            </p>
          </section>
        </div>
      </section>
      <nav
        class="messenger-tabs"
        aria-label="Messenger sections"
      >
        <button
          v-for="item in tabs"
          :key="item.id"
          type="button"
          :aria-current="tab === item.id ? 'page' : undefined"
          @click="tab = item.id"
        >
          {{ item.label }}
        </button>
      </nav>

      <section
        v-if="tab === 'overview'"
        aria-labelledby="messenger-overview"
      >
        <h2 id="messenger-overview">
          Audience overview
        </h2>
        <dl class="messenger-metrics">
          <div
            v-for="metric in overview"
            :key="metric.label"
          >
            <dt>{{ metric.label }}</dt><dd>{{ messengerCount(metric.value) }}</dd>
          </div>
        </dl>
        <div class="messenger-grid">
          <section class="messenger-card">
            <h3>Topic preferences</h3><dl class="messenger-details">
              <div
                v-for="topic in MESSENGER_TOPICS"
                :key="topic"
              >
                <dt dir="auto">
                  {{ topicLabel(topic) }}
                </dt><dd>{{ messengerCount(status.stats?.topics?.[topic]) }}</dd>
              </div>
            </dl>
          </section>
          <section class="messenger-card">
            <h3>Service settings</h3><dl class="messenger-details">
              <div><dt>Page</dt><dd>{{ status.pageId || 'Not configured' }}</dd></div><div><dt>Graph API</dt><dd>{{ status.graphVersion || 'Not configured' }}</dd></div><div><dt>Daily send limit</dt><dd>{{ messengerCount(status.dailySendLimit) }}</dd></div><div><dt>Standard message window</dt><dd>24 hours</dd></div>
            </dl><p class="messenger-help">
              Connection and send controls are managed on the server. A topic tag alone does not authorize delivery.
            </p>
          </section>
        </div>
      </section>

      <section
        v-else-if="tab === 'audience'"
        aria-labelledby="messenger-audience"
      >
        <h2 id="messenger-audience">
          Contacts and preferences
        </h2><p class="messenger-help">
          Times use {{ CMS_TIME_ZONE_LABEL }}.
        </p>
        <p
          v-if="!contacts.length"
          class="messenger-empty"
        >
          {{ status.configured ? 'No contacts have been collected by the custom Messenger service.' : 'Audience data is unavailable until the custom service is configured.' }}
        </p>
        <div
          v-else
          class="messenger-table-scroll"
        >
          <table>
            <thead><tr><th>Contact</th><th>Status and topics</th><th>Last interaction</th><th>Preference record</th><th>Manage</th></tr></thead><tbody>
              <tr
                v-for="contact in contacts"
                :key="contact.id"
              >
                <td><strong>{{ contact.displayName || 'Messenger contact' }}</strong><small>{{ contact.id }}</small></td><td>
                  <span class="messenger-badge">{{ contact.status }}</span><ul class="messenger-topic-list">
                    <li
                      v-for="topic in contact.topics"
                      :key="topic"
                      dir="auto"
                    >
                      {{ topicLabel(topic) }}
                    </li>
                  </ul>
                </td><td>{{ messengerDate(contact.lastInteractionAt) }}</td><td><span>Confirmed: {{ messengerDate(contact.confirmedAt) }}</span><small>Opted out: {{ messengerDate(contact.optedOutAt) }}</small></td><td>
                  <template v-if="deleteId === contact.id">
                    <p>Delete this contact from the custom Messenger system?</p><button
                      class="button button-danger"
                      :disabled="busy"
                      @click="deleteContact(contact)"
                    >
                      Confirm delete contact
                    </button><button
                      class="messenger-text-button"
                      :disabled="busy"
                      @click="deleteId = null"
                    >
                      Keep contact
                    </button>
                  </template><button
                    v-else
                    class="messenger-text-button"
                    :disabled="busy"
                    @click="deleteId = contact.id"
                  >
                    Delete contact
                  </button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <button
          v-if="nextCursor"
          class="button button-secondary"
          :disabled="busy"
          @click="moreContacts"
        >
          Load more contacts
        </button>
      </section>

      <section
        v-else-if="tab === 'campaigns'"
        aria-labelledby="messenger-campaigns"
      >
        <h2 id="messenger-campaigns">
          Campaigns
        </h2>
        <form
          class="messenger-card messenger-campaign-form"
          @submit.prevent="createCampaign"
        >
          <h3>New campaign draft</h3><div class="messenger-form-grid">
            <label>Campaign name<input
              v-model="campaignDraft.name"
              name="campaign-name"
              required
              maxlength="120"
              :disabled="busy"
            ></label><label>Topic<select
              v-model="campaignDraft.topic"
              name="campaign-topic"
              :disabled="busy"
            ><option
              v-for="topic in MESSENGER_TOPICS"
              :key="topic"
              :value="topic"
            >{{ topicLabel(topic) }}</option></select></label>
          </div>
          <label>Message<textarea
            v-model="campaignDraft.text"
            name="campaign-text"
            dir="auto"
            required
            maxlength="1800"
            rows="5"
            :disabled="busy"
          /></label><p class="messenger-help">
            {{ campaignDraft.text.length }}/1800 message characters · {{ campaignLength }}/2000 including the link and separator
          </p>
          <div class="messenger-form-grid">
            <label>Website or YouTube link (optional)<input
              v-model="campaignDraft.url"
              name="campaign-url"
              type="url"
              maxlength="500"
              :disabled="busy"
            ></label><label>Schedule · {{ CMS_TIME_ZONE_LABEL }} (optional)<input
              v-model="campaignDraft.scheduledAt"
              name="campaign-schedule"
              type="datetime-local"
              :disabled="busy"
            ></label>
          </div>
          <p class="messenger-help">
            Optional link: up to 500 characters. Message and link together: up to 2000 characters. Leave the schedule blank to queue delivery on approval. Eligibility is checked again at send time.
          </p>
          <p
            v-if="campaignLength > 2000"
            class="messenger-alert"
            role="alert"
          >
            Shorten the message or link to stay within 2000 characters together.
          </p>
          <button
            class="button button-primary"
            :disabled="busy || !status.configured || !campaignDraft.name.trim() || !campaignDraft.text.trim() || campaignLength > 2000"
          >
            Save campaign draft
          </button>
        </form>
        <p
          v-if="!campaigns.length"
          class="messenger-empty"
        >
          {{ status.configured ? 'No campaigns yet. Save a draft to review its message and audience.' : 'Campaign data is unavailable until the custom service is configured.' }}
        </p>
        <article
          v-for="campaign in campaigns"
          :key="campaign.id"
          class="messenger-card messenger-campaign"
          :data-campaign="campaign.id"
        >
          <header>
            <div>
              <h3>{{ campaign.name }}</h3><p dir="auto">
                {{ topicLabel(campaign.topic) }}
              </p>
            </div><span class="messenger-badge">{{ campaign.status }}</span>
          </header>
          <p
            class="messenger-message-preview"
            dir="auto"
          >
            {{ campaign.text }}
          </p><a
            v-if="messengerLink(campaign.url)"
            :href="messengerLink(campaign.url)!"
            target="_blank"
            rel="noopener noreferrer"
          >{{ campaign.url }}</a>
          <p class="messenger-help">
            Schedule: {{ campaign.scheduledAt ? messengerDate(campaign.scheduledAt) : 'On approval' }}
          </p>
          <dl class="messenger-campaign-counts">
            <div
              v-for="(value, name) in campaign.counts"
              :key="name"
            >
              <dt>{{ name === 'reviewRequired' ? 'Needs review' : name }}</dt><dd>{{ messengerCount(value) }}</dd>
            </div>
          </dl>
          <section
            v-if="currentPreview(campaign)"
            class="messenger-recipient-preview"
            aria-label="Recipient preview"
          >
            <strong>Recipient preview</strong><p>{{ messengerCount(currentPreview(campaign)!.eligibleCount) }} eligible · {{ messengerCount(currentPreview(campaign)!.excludedCount) }} excluded · {{ currentPreview(campaign)!.windowHours }}-hour window</p><p class="messenger-help">
              Review the message above. This preview is an estimate; preferences and eligibility are rechecked before every send.
            </p>
          </section>
          <div class="messenger-actions">
            <template v-if="campaign.status === 'draft'">
              <button
                class="button button-secondary"
                :disabled="busy"
                @click="previewCampaign(campaign)"
              >
                Preview recipients
              </button><button
                class="button button-primary"
                :disabled="busy || !status.configured || !currentPreview(campaign)?.eligibleCount"
                @click="approveCampaign(campaign)"
              >
                Approve and schedule
              </button>
            </template>
            <button
              v-if="campaign.status === 'scheduled' || campaign.status === 'running'"
              class="button button-secondary"
              :disabled="busy"
              @click="controlCampaign(campaign, 'pause')"
            >
              Pause campaign
            </button>
            <button
              v-if="campaign.status === 'paused'"
              class="button button-secondary"
              :disabled="busy"
              @click="controlCampaign(campaign, 'resume')"
            >
              Resume campaign
            </button>
            <template v-if="!['completed', 'cancelled'].includes(campaign.status)">
              <template v-if="cancelId === campaign.id">
                <span>Cancel pending delivery for this campaign?</span><button
                  class="button button-danger"
                  :disabled="busy"
                  @click="controlCampaign(campaign, 'cancel')"
                >
                  Confirm cancel campaign
                </button><button
                  class="messenger-text-button"
                  :disabled="busy"
                  @click="cancelId = null"
                >
                  Keep campaign
                </button>
              </template><button
                v-else
                class="messenger-text-button"
                :disabled="busy"
                @click="cancelId = campaign.id"
              >
                Cancel campaign
              </button>
            </template>
          </div>
        </article>
      </section>

      <section
        v-else-if="tab === 'templates'"
        aria-labelledby="messenger-templates"
      >
        <h2 id="messenger-templates">
          Arabic message templates
        </h2><p class="messenger-help">
          Rules and subscription actions are fixed on the server. Edit only the message copy.
        </p><p
          v-if="!templates.length"
          class="messenger-empty"
        >
          {{ status.configured ? 'No templates are available.' : 'Message templates are unavailable until the custom service is configured.' }}
        </p>
        <form
          v-for="template in templates"
          :key="template.id"
          class="messenger-card"
          @submit.prevent="saveTemplate(template)"
        >
          <h3>{{ template.name }}</h3><label :for="`messenger-template-${template.id}`">Message text</label><textarea
            v-if="templateDrafts[template.id]"
            :id="`messenger-template-${template.id}`"
            v-model="templateDrafts[template.id].text"
            dir="auto"
            required
            maxlength="1800"
            rows="6"
            :disabled="busy"
          /><p class="messenger-help">
            {{ templateDrafts[template.id]?.text.length || 0 }}/1800 characters · Saved {{ messengerDate(template.updatedAt) }}
          </p><p
            v-if="templateConflict(template)"
            role="alert"
            class="messenger-alert"
          >
            This template changed in another session. Load the saved version before editing again.
          </p><div class="messenger-actions">
            <button
              class="button button-primary"
              :disabled="busy || templateConflict(template) || !templateDrafts[template.id]?.text.trim() || templateDrafts[template.id]?.text === template.text"
            >
              Save template
            </button><button
              v-if="templateConflict(template) || templateDrafts[template.id]?.text !== template.text"
              type="button"
              class="button button-secondary"
              :disabled="busy"
              @click="resetTemplate(template)"
            >
              Load saved version
            </button>
          </div>
        </form>
      </section>

      <section
        v-else
        aria-labelledby="messenger-rules"
      >
        <h2 id="messenger-rules">
          Chatbot rules and activity
        </h2><div
          v-if="rules"
          class="messenger-grid"
        >
          <section class="messenger-card">
            <h3>Subscribe keywords</h3><p
              class="messenger-keywords"
              dir="auto"
            >
              {{ rules.subscribeKeywords.join(' · ') }}
            </p>
          </section><section class="messenger-card">
            <h3>Unsubscribe keywords</h3><p
              class="messenger-keywords"
              dir="auto"
            >
              {{ rules.unsubscribeKeywords.join(' · ') }}
            </p>
          </section>
        </div><p
          v-if="rules"
          class="messenger-help"
        >
          Preference notice: {{ rules.noticeVersion }}. Keyword rules are read-only.
        </p><h3>Audit activity</h3><p
          v-if="!audit.length"
          class="messenger-empty"
        >
          {{ status.configured ? 'No recorded Messenger activity.' : 'Activity is unavailable until the custom service is configured.' }}
        </p><ol
          v-else
          class="messenger-audit"
        >
          <li
            v-for="event in audit"
            :key="event.id"
          >
            <strong>{{ event.action }}</strong><time>{{ messengerDate(event.createdAt) }}</time><span v-if="event.subjectId">{{ event.subjectId }}</span><p v-if="event.detail">
              {{ event.detail }}
            </p>
          </li>
        </ol>
      </section>
    </template>
  </main>
</template>

<style scoped>
.messenger-meta-check{margin-top:16px;padding-top:16px;border-top:1px solid #e4e9f2}.messenger-meta-badges{display:flex;flex-wrap:wrap;gap:12px;margin:14px 0}.messenger-meta-badges>div{display:flex;align-items:center;gap:9px;padding:8px 12px;border:1px solid #dde4ef;border-radius:9px;background:#f8fafd}.messenger-meta-badges dt{font-size:.8125rem;color:#64738b}.messenger-meta-badges dd{margin:0;color:#956121;font-size:.8125rem;font-weight:700}.messenger-meta-badges dd.verified{color:#23704e}
.messenger-page{max-width:1360px;margin:0 auto;padding:32px 30px 60px;color:#283b60}.messenger-heading{display:flex;align-items:flex-start;justify-content:space-between;gap:24px;margin-bottom:24px}.messenger-heading h1{margin:6px 0 10px;font-size:2rem;letter-spacing:-.04em}.messenger-heading p{max-width:65ch;line-height:1.7;color:#68768d}.messenger-heading .messenger-eyebrow{font-size:.72rem;font-weight:750;letter-spacing:.12em;color:#8c581d}.messenger-page h2{font-size:1.35rem;margin:24px 0 18px}.messenger-page h3{font-size:1rem;margin:0 0 14px}.messenger-connection{border:1px solid #dce3ef;background:#fff;padding:20px;border-radius:12px;line-height:1.7}.messenger-connection>span{display:inline-block;margin-left:16px;color:#23704e;font-size:.875rem;font-weight:650}.messenger-connection>span.messenger-paused{color:#996119}.messenger-connection p,.messenger-connection ul{margin-top:8px;font-size:.875rem;color:#62718a}.messenger-connection ul{padding-left:20px}.messenger-tabs{display:flex;gap:6px;flex-wrap:wrap;border-bottom:1px solid #dce3ef;margin:20px 0 24px}.messenger-tabs button{border:0;border-bottom:3px solid transparent;background:transparent;color:#62718a;padding:13px 16px;min-height:44px;font-weight:650}.messenger-tabs button[aria-current=page]{border-bottom-color:#ed7d2a;color:#25397c}.messenger-metrics{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:14px;margin:0 0 24px}.messenger-metrics>div,.messenger-card{border:1px solid #dfe5ef;background:#fff;padding:22px;border-radius:12px;min-width:0}.messenger-metrics dt{font-size:.8125rem;color:#738096}.messenger-metrics dd{font-size:2rem;font-weight:750;margin:8px 0 0;color:#25397c}.messenger-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:20px}.messenger-details{margin:0}.messenger-details>div{display:flex;justify-content:space-between;gap:20px;padding:12px 0;border-bottom:1px solid #edf0f5}.messenger-details dt{color:#718098}.messenger-details dd{margin:0;overflow-wrap:anywhere;text-align:right}.messenger-help{color:#748198;font-size:.8125rem;line-height:1.7;margin:10px 0 16px}.messenger-alert,.messenger-notice{padding:14px 18px;margin:0 0 18px;border:1px solid #e8c8c1;border-radius:10px;line-height:1.7;background:#fff5f2;color:#984c3e}.messenger-notice{background:#f0faf5;border-color:#cbe5d8;color:#2f6e52}.messenger-empty{border:1px dashed #d6dfed;background:#f9fbfe;border-radius:10px;padding:28px;color:#6f7e97;line-height:1.7}.messenger-table-scroll{overflow-x:auto;border:1px solid #dfe5ef;border-radius:12px;background:#fff;margin-bottom:20px}.messenger-page table{border-collapse:collapse;width:100%;font-size:.875rem;min-width:800px}.messenger-page th,.messenger-page td{padding:16px;text-align:left;vertical-align:top;border-bottom:1px solid #edf0f5;line-height:1.7}.messenger-page th{background:#f6f8fc;color:#65738b;font-size:.75rem}.messenger-page td small{display:block;color:#7d889a;max-width:220px;overflow-wrap:anywhere}.messenger-topic-list{padding:0;list-style:none;margin:8px 0 0}.messenger-topic-list li{margin:4px 0}.messenger-badge{display:inline-block;border:1px solid #dce4f1;padding:3px 9px;border-radius:20px;background:#f3f6fc;font-size:.75rem;color:#51688e}.messenger-form-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:18px}.messenger-page label{display:block;color:#4a5b78;font-size:.875rem;font-weight:650;line-height:1.6;margin:0 0 16px}.messenger-page input,.messenger-page select,.messenger-page textarea{display:block;width:100%;padding:11px 12px;margin-top:7px;border:1px solid #d4ddec;border-radius:7px;background:white;color:#283b60;min-height:44px;font:inherit;font-weight:400}.messenger-page textarea{resize:vertical;line-height:1.9}.messenger-page button:disabled{opacity:.5;cursor:not-allowed}.messenger-campaign-form,.messenger-campaign{margin-bottom:22px}.messenger-campaign header{display:flex;justify-content:space-between;gap:20px;align-items:start;margin-bottom:18px}.messenger-campaign header p{font-size:.875rem;color:#71829b}.messenger-message-preview{white-space:pre-wrap;line-height:1.9;background:#f7f9fd;border-radius:9px;padding:18px;margin:12px 0}.messenger-campaign a{display:inline-block;font-size:.875rem;overflow-wrap:anywhere;color:#25397c}.messenger-campaign-counts{display:flex;flex-wrap:wrap;gap:24px;margin:18px 0}.messenger-campaign-counts>div{display:flex;gap:8px;font-size:.8125rem}.messenger-campaign-counts dt{color:#7b879b;text-transform:capitalize}.messenger-campaign-counts dd{margin:0;font-weight:700}.messenger-actions{display:flex;flex-wrap:wrap;align-items:center;gap:12px;margin-top:16px}.messenger-text-button{border:0;background:transparent;color:#8c4a3d;font-size:.8125rem;min-height:44px;padding:8px;text-decoration:underline}.messenger-recipient-preview{padding:16px;border:1px solid #cbd9ee;border-radius:9px;background:#f4f8ff;line-height:1.8}.messenger-recipient-preview .messenger-help{margin-bottom:0}.messenger-keywords{line-height:2;overflow-wrap:anywhere}.messenger-audit{list-style:none;padding:0}.messenger-audit li{padding:16px 0;border-bottom:1px solid #e0e6f0;line-height:1.7;overflow-wrap:anywhere}.messenger-audit time,.messenger-audit span{display:block;font-size:.8125rem;color:#7b879a}.messenger-audit p{font-size:.875rem;color:#53647e}.messenger-page section>form{margin-bottom:20px}
@media(max-width:1000px){.messenger-metrics{grid-template-columns:repeat(3,minmax(0,1fr))}}@media(max-width:700px){.messenger-page{padding:24px 16px 44px}.messenger-heading{flex-direction:column;gap:16px}.messenger-heading h1{font-size:1.7rem}.messenger-grid,.messenger-form-grid{grid-template-columns:minmax(0,1fr)}.messenger-metrics{grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}.messenger-metrics>div,.messenger-card{padding:18px}.messenger-tabs{gap:0}.messenger-tabs button{padding-inline:12px}.messenger-connection>span{display:block;margin-left:0}.messenger-actions .button{width:100%}.messenger-page input,.messenger-page select,.messenger-page textarea{font-size:1rem}}
</style>
