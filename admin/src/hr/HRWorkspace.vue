<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { request } from '../api';
import type { AdminSession } from '../types';
import { hrDownload, hrError, hrRead } from './api';
import { APPLICATION_STATUSES, dateLabel, label, permission, titleOf, type Application, type Dashboard, type Opportunity, type Reviewer } from './types';
import OpportunityEditor from './OpportunityEditor.vue';
import ApplicantDetails from './ApplicantDetails.vue';
import HRSettings from './HRSettings.vue';
import './hr.css';

const props = defineProps<{ session?: AdminSession | null }>();
const session = ref<AdminSession | null>(props.session || null);
watch(() => props.session, value => { if (value) session.value = value; });
type Pane = 'overview' | 'opportunities' | 'editor' | 'applications' | 'detail' | 'settings' | 'archived';
const pane = ref<Pane>('overview');
const dashboard = ref<Dashboard | null>(null), opportunities = ref<Opportunity[]>([]), applications = ref<Application[]>([]);
const reviewers = ref<Reviewer[]>([]), selectedOpportunity = ref<Opportunity | null>(null), applicationId = ref('');
const applicationOpportunity = ref(''), opportunityLabel = ref('');
const loading = ref(true), busy = ref(false), error = ref(''), notice = ref(''), childDirty = ref(false);
const query = ref(''), status = ref(''), reviewer = ref(''), rating = ref(''), from = ref(''), to = ref(''), sort = ref('newest');
const page = ref(1), pageSize = ref(25), total = ref(0);
const activeController = ref<AbortController | null>(null);
const canAccess = computed(() => permission(session.value, 'hr.access'));
const counts = computed(() => dashboard.value?.counts);
const pages = computed(() => Math.max(1, Math.ceil(total.value / pageSize.value)));
const navigation = computed(() => [
  { pane: 'overview' as Pane, title: 'Overview', visible: true },
  { pane: 'opportunities' as Pane, title: 'All opportunities', visible: permission(session.value, 'hr.opportunities.read') },
  { pane: 'applications' as Pane, title: 'All applications', visible: permission(session.value, 'hr.applications.read') },
  { pane: 'archived' as Pane, title: 'Archived opportunities', visible: permission(session.value, 'hr.opportunities.read') },
  { pane: 'settings' as Pane, title: 'Recruitment settings', visible: permission(session.value, 'hr.settings.manage') },
].filter(item => item.visible));
const dashboardStats = [
  { key: 'open_opportunities', title: 'Open opportunities' }, { key: 'total_applications', title: 'Applications' },
  { key: 'under_review', title: 'Under review' }, { key: 'selected', title: 'Selected' },
];
function preserve() { if (childDirty.value && !window.confirm('Discard your unsaved recruitment changes?')) return false; childDirty.value = false; return true; }
function path(next: Pane, id?: string) { return next === 'detail' ? `#/opportunities/applications/${encodeURIComponent(id || '')}` : next === 'editor' ? `#/opportunities/edit/${encodeURIComponent(id || 'new')}` : `#/opportunities${next === 'overview' ? '' : `/${next}`}`; }
function resetFilters() { query.value = ''; status.value = ''; reviewer.value = ''; rating.value = ''; from.value = ''; to.value = ''; sort.value = 'newest'; page.value = 1; }
async function navigate(next: Pane) {
  if (!preserve()) return;
  pane.value = next; applicationOpportunity.value = ''; opportunityLabel.value = ''; resetFilters(); error.value = ''; notice.value = '';
  window.history.pushState(null, '', path(next));
  await loadPane();
}
function queryString(extra: Record<string, string> = {}) {
  const values = { page: String(page.value), page_size: String(pageSize.value), q: query.value.trim(), status: status.value, sort: sort.value,
    ...(pane.value === 'applications' ? { opportunity_id: applicationOpportunity.value, reviewer: reviewer.value, rating: rating.value, from: from.value, to: to.value } : {}), ...extra };
  return new window.URLSearchParams(Object.entries(values).filter(([, value]) => value !== '')).toString();
}
async function loadPane() {
  if (!canAccess.value) { loading.value = false; return; }
  activeController.value?.abort();
  const controller = new AbortController(); activeController.value = controller; loading.value = true; error.value = '';
  try {
    if (pane.value === 'overview') dashboard.value = await hrRead<Dashboard>('/dashboard', controller.signal);
    if (['opportunities', 'archived'].includes(pane.value)) {
      const result = await hrRead<{ opportunities: Opportunity[]; total: number }>(`/opportunities?${queryString(pane.value === 'archived' ? { status: 'archived' } : {})}`, controller.signal);
      opportunities.value = result.opportunities; total.value = result.total;
    }
    if (pane.value === 'applications') {
      const root = applicationOpportunity.value ? `/opportunities/${encodeURIComponent(applicationOpportunity.value)}/applications` : '/applications';
      const values = new window.URLSearchParams(queryString()); if (applicationOpportunity.value) values.delete('opportunity_id');
      const result = await hrRead<{ applications: Application[]; total: number }>(`${root}?${values}`, controller.signal);
      applications.value = result.applications; total.value = result.total;
      if (permission(session.value, 'hr.applications.assign') && !reviewers.value.length) reviewers.value = (await hrRead<{ reviewers: Reviewer[] }>('/reviewers', controller.signal)).reviewers;
    }
  } catch (failure) { if (!controller.signal.aborted) error.value = hrError(failure); }
  finally { if (activeController.value === controller) { loading.value = false; activeController.value = null; } }
}
async function edit(opportunity: Opportunity | null) {
  if (!preserve()) return;
  selectedOpportunity.value = opportunity; pane.value = 'editor'; error.value = ''; notice.value = '';
  window.history.pushState(null, '', path('editor', opportunity?.id));
}
async function opportunityApplications(opportunity: Opportunity) {
  if (!preserve()) return;
  applicationOpportunity.value = opportunity.id; opportunityLabel.value = titleOf(opportunity); pane.value = 'applications'; resetFilters();
  window.history.pushState(null, '', `#/opportunities/position/${encodeURIComponent(opportunity.id)}/applications`);
  await loadPane();
}
function showApplication(application: Application) {
  if (!preserve()) return;
  applicationId.value = application.id; pane.value = 'detail'; window.history.pushState(null, '', path('detail', application.id));
}
async function returnApplications() { childDirty.value = false; pane.value = 'applications'; window.history.pushState(null, '', applicationOpportunity.value ? `#/opportunities/position/${encodeURIComponent(applicationOpportunity.value)}/applications` : path('applications')); await loadPane(); }
function saved(opportunity: Opportunity) { selectedOpportunity.value = opportunity; childDirty.value = false; notice.value = 'Opportunity saved.'; }
async function exportApplications() {
  if (!applicationOpportunity.value || !permission(session.value, 'hr.applications.export') || busy.value) return;
  busy.value = true; error.value = '';
  try { await hrDownload(`/opportunities/${encodeURIComponent(applicationOpportunity.value)}/export`, `applications-${applicationOpportunity.value}.csv`, 'csv'); }
  catch (failure) { error.value = hrError(failure); }
  finally { busy.value = false; }
}
async function filter() { page.value = 1; await loadPane(); }
async function paginate(value: number) { page.value = value; await loadPane(); }
async function syncRoute() {
  const parts = window.location.hash.replace(/^#\//, '').split('/');
  if (parts[0] !== 'opportunities') return;
  try {
    if (parts[1] === 'applications' && parts[2]) { applicationId.value = decodeURIComponent(parts[2]); pane.value = 'detail'; loading.value = false; return; }
    if (parts[1] === 'edit' && parts[2]) {
      selectedOpportunity.value = parts[2] === 'new' ? null : (await hrRead<{ opportunity: Opportunity }>(`/opportunities/${encodeURIComponent(decodeURIComponent(parts[2]))}`)).opportunity;
      pane.value = 'editor'; loading.value = false; return;
    }
    if (parts[1] === 'position' && parts[2] && parts[3] === 'applications') {
      applicationOpportunity.value = decodeURIComponent(parts[2]); pane.value = 'applications'; resetFilters(); await loadPane(); return;
    }
    const next = parts[1] as Pane;
    pane.value = ['opportunities', 'applications', 'archived', 'settings'].includes(next) ? next : 'overview';
    if (!navigation.value.some(item => item.pane === pane.value)) pane.value = 'overview';
    await loadPane();
  } catch (failure) { error.value = hrError(failure); loading.value = false; }
}
function beforeUnload(event: BeforeUnloadEvent) { if (childDirty.value) { event.preventDefault(); event.returnValue = ''; } }
onMounted(async () => {
  try {
    if (!session.value) session.value = await request<AdminSession>('/api/admin/session');
    window.addEventListener('hashchange', syncRoute); window.addEventListener('popstate', syncRoute); window.addEventListener('beforeunload', beforeUnload);
    await syncRoute();
  } catch (failure) { error.value = hrError(failure); loading.value = false; }
});
onBeforeUnmount(() => { activeController.value?.abort(); window.removeEventListener('hashchange', syncRoute); window.removeEventListener('popstate', syncRoute); window.removeEventListener('beforeunload', beforeUnload); });
</script>

<template>
  <section
    class="hr-workspace"
    data-private="true"
    data-clarity-mask="true"
    aria-labelledby="hr-workspace-title"
  >
    <header class="hr-heading">
      <div>
        <p class="eyebrow">
          RAYAN FM · HUMAN RESOURCES
        </p><h1 id="hr-workspace-title">
          Opportunities
        </h1><p>Publish opportunities and manage recruitment applications.</p>
      </div><div class="hr-actions">
        <a
          href="https://rayanfm.net/careers/"
          class="button button-secondary"
          target="_blank"
          rel="noopener noreferrer"
        >View Careers website</a><button
          v-if="permission(session, 'hr.opportunities.create')"
          class="button button-primary"
          type="button"
          @click="edit(null)"
        >
          Create opportunity
        </button>
      </div>
    </header>
    <p
      v-if="error"
      class="notice notice-error"
      role="alert"
    >
      {{ error }}
    </p>
    <p
      v-if="notice"
      class="notice notice-success"
      role="status"
    >
      {{ notice }}
    </p>
    <p
      v-if="!loading && !canAccess"
      class="hr-card"
      role="alert"
    >
      This account does not have access to recruitment.
    </p>
    <template v-if="session && canAccess">
      <nav
        class="hr-navigation"
        aria-label="Opportunities sections"
      >
        <button
          v-for="item in navigation"
          :key="item.pane"
          type="button"
          :aria-current="pane === item.pane ? 'page' : undefined"
          @click="navigate(item.pane)"
        >
          {{ item.title }}
        </button>
      </nav>
      <OpportunityEditor
        v-if="pane === 'editor'"
        :opportunity="selectedOpportunity"
        :session="session"
        @saved="saved"
        @cancel="navigate('opportunities')"
        @dirty="childDirty = $event"
      />
      <ApplicantDetails
        v-else-if="pane === 'detail'"
        :key="applicationId"
        :application-id="applicationId"
        :session="session"
        @back="returnApplications"
        @changed="dashboard = null"
        @dirty="childDirty = $event"
      />
      <HRSettings
        v-else-if="pane === 'settings' && permission(session, 'hr.settings.manage')"
        :session="session"
        @dirty="childDirty = $event"
      />
      <template v-else>
        <p
          v-if="loading"
          class="hr-card"
          role="status"
        >
          Loading recruitment data…
        </p>
        <template v-if="pane === 'overview'">
          <div class="hr-stat-grid">
            <article
              v-for="stat in dashboardStats"
              :key="stat.key"
              class="hr-stat"
            >
              <p>{{ stat.title }}</p><strong>{{ counts ? counts[stat.key] ?? 0 : '—' }}</strong>
            </article>
          </div>
          <div
            v-if="dashboard"
            class="hr-two-column"
          >
            <section class="hr-card">
              <h2>Applications by current stage</h2><p class="hr-help">
                Counts reflect the applications this account is authorized to view.
              </p><dl class="hr-funnel">
                <div
                  v-for="item in dashboard.funnel"
                  :key="item.status"
                >
                  <dt>{{ label(item.status) }}</dt><dd>{{ item.count }}</dd>
                </div>
              </dl>
            </section><section class="hr-card">
              <h2>Recruitment analytics</h2><dl class="hr-facts">
                <div><dt>Candidates hired</dt><dd>{{ counts?.hired ?? 0 }}</dd></div><div><dt>Average time to hire</dt><dd>{{ dashboard.averageTimeToHire === null ? 'No completed hires yet' : `${dashboard.averageTimeToHire.toFixed(1)} days` }}</dd></div>
              </dl><h3>Applications by department</h3><dl class="hr-funnel">
                <div
                  v-for="item in dashboard.byDepartment"
                  :key="item.department"
                >
                  <dt>{{ item.department || 'Unspecified' }}</dt><dd>{{ item.count }}</dd>
                </div>
              </dl><p
                v-if="!dashboard.byDepartment.length"
                class="hr-muted"
              >
                No applications have been received.
              </p>
            </section>
          </div>
        </template>
        <template v-if="['opportunities', 'archived', 'applications'].includes(pane)">
          <header class="hr-section-heading">
            <div><h2>{{ pane === 'applications' ? opportunityLabel ? `${opportunityLabel} — applications` : 'All applications' : pane === 'archived' ? 'Archived opportunities' : 'All opportunities' }}</h2><p>{{ total }} {{ pane === 'applications' ? 'applications' : 'opportunities' }}</p></div><button
              v-if="pane === 'applications' && applicationOpportunity && permission(session, 'hr.applications.export')"
              type="button"
              class="button button-secondary"
              :disabled="busy"
              @click="exportApplications"
            >
              Export position CSV
            </button>
          </header>
          <form
            class="hr-filters hr-card"
            @submit.prevent="filter"
          >
            <label>Search<input
              id="hr-search"
              v-model="query"
              type="search"
              maxlength="200"
              :placeholder="pane === 'applications' ? 'Name, email or reference' : 'Title, department or slug'"
            ></label><label v-if="pane !== 'archived'">Status<select
              id="hr-filter-status"
              v-model="status"
            ><option value="">All statuses</option><template v-if="pane === 'applications'"><option
              v-for="item in APPLICATION_STATUSES"
              :key="item"
              :value="item"
            >{{ label(item) }}</option></template><template v-else><option value="draft">Draft</option><option value="published">Published</option><option value="closed">Closed</option></template></select></label><template v-if="pane === 'applications'">
              <label v-if="permission(session, 'hr.applications.assign')">Reviewer<select
                id="hr-filter-reviewer"
                v-model="reviewer"
              ><option value="">All reviewers</option><option
                v-for="item in reviewers"
                :key="item.email"
                :value="item.email"
              >{{ item.email }}</option></select></label><label>Rating<select
                id="hr-filter-rating"
                v-model="rating"
              ><option value="">All ratings</option><option
                v-for="value in 5"
                :key="value"
                :value="String(value)"
              >{{ value }} / 5</option></select></label><label>Submitted from<input
                id="hr-filter-from"
                v-model="from"
                type="date"
              ></label><label>Submitted through<input
                id="hr-filter-to"
                v-model="to"
                type="date"
              ></label>
            </template><label>Sort<select
              id="hr-sort"
              v-model="sort"
            ><option value="newest">Newest</option><option value="oldest">Oldest</option><option value="name">Name</option><option
              v-if="pane === 'applications'"
              value="rating"
            >Rating</option></select></label><button
              class="button button-secondary"
              type="submit"
              :disabled="loading"
            >
              Apply filters
            </button>
          </form>
          <div class="hr-card hr-table-wrap">
            <table
              v-if="pane === 'applications'"
              class="hr-table"
            >
              <thead>
                <tr>
                  <th scope="col">
                    Applicant
                  </th><th scope="col">
                    Opportunity
                  </th><th scope="col">
                    Stage
                  </th><th scope="col">
                    Reviewer
                  </th><th scope="col">
                    Rating
                  </th><th scope="col">
                    Received
                  </th><th scope="col">
                    Actions
                  </th>
                </tr>
              </thead><tbody>
                <tr
                  v-for="application in applications"
                  :key="application.id"
                >
                  <td><strong>{{ application.first_name }} {{ application.last_name }}</strong><span class="hr-table-detail">{{ application.application_reference }}</span></td><td>{{ application.opportunity_title || opportunityLabel || application.opportunity_id }}</td><td><span class="hr-badge">{{ label(application.status) }}</span></td><td>{{ application.assigned_to || 'Unassigned' }}</td><td>{{ application.rating ? `${application.rating} / 5` : 'Not rated' }}</td><td>{{ dateLabel(application.submitted_at) }}</td><td>
                    <button
                      type="button"
                      class="button button-secondary"
                      @click="showApplication(application)"
                    >
                      View application
                    </button>
                  </td>
                </tr><tr v-if="!applications.length && !loading">
                  <td colspan="7">
                    No applications match these filters.
                  </td>
                </tr>
              </tbody>
            </table><table
              v-else
              class="hr-table"
            >
              <thead>
                <tr>
                  <th scope="col">
                    Opportunity
                  </th><th scope="col">
                    Type and department
                  </th><th scope="col">
                    Status
                  </th><th scope="col">
                    Deadline
                  </th><th scope="col">
                    Applications
                  </th><th scope="col">
                    Actions
                  </th>
                </tr>
              </thead><tbody>
                <tr
                  v-for="opportunity in opportunities"
                  :key="opportunity.id"
                >
                  <td><strong dir="auto">{{ titleOf(opportunity) }}</strong><span class="hr-table-detail">{{ opportunity.slug }}</span></td><td>{{ label(opportunity.opportunity_type) }}<span class="hr-table-detail">{{ opportunity.department || 'Unspecified' }}</span></td><td><span class="hr-badge">{{ label(opportunity.status) }}</span></td><td>{{ dateLabel(opportunity.application_deadline) }}</td><td>{{ opportunity.application_count ?? 0 }}</td><td>
                    <div class="hr-actions">
                      <button
                        type="button"
                        class="button button-secondary"
                        @click="edit(opportunity)"
                      >
                        {{ permission(session, 'hr.opportunities.update') && opportunity.status !== 'archived' ? 'Edit / preview' : 'Preview' }}
                      </button><button
                        v-if="permission(session, 'hr.applications.read')"
                        type="button"
                        class="button button-secondary"
                        @click="opportunityApplications(opportunity)"
                      >
                        View applications
                      </button>
                    </div>
                  </td>
                </tr><tr v-if="!opportunities.length && !loading">
                  <td colspan="6">
                    {{ pane === 'archived' ? 'No archived opportunities.' : 'No opportunities match these filters. Create an opportunity to start recruiting.' }}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <footer class="hr-pagination">
            <label>Rows per page<select
              id="hr-page-size"
              v-model.number="pageSize"
              @change="filter"
            ><option :value="25">25</option><option :value="50">50</option><option :value="100">100</option></select></label><span>Page {{ page }} of {{ pages }}</span><div class="hr-actions">
              <button
                type="button"
                class="button button-secondary"
                :disabled="page <= 1 || loading"
                @click="paginate(page - 1)"
              >
                Previous
              </button><button
                type="button"
                class="button button-secondary"
                :disabled="page >= pages || loading"
                @click="paginate(page + 1)"
              >
                Next
              </button>
            </div>
          </footer>
        </template>
      </template>
    </template>
  </section>
</template>
