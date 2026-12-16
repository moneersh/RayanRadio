import "./assets/styles/main.css";
import { createApp } from "vue";
import { createHead } from "@unhead/vue";
import { createPinia } from "pinia";
import App from "./app/App.vue";
import router from "./app/router";
import i18n from "./i18n";
import { parseProgramsDocument } from "./features/programs/services/programsApi";
import { useProgramsStore } from "./features/programs/stores/useProgramsStore";
import { setPublishedPrograms } from "./seo/site";
import { isPrivateRecruitmentPath } from "./features/careers/utils/recruitmentPrivacy";

const app = createApp(App);

// Global error handler
app.config.errorHandler = (err, vm, info) => {
  if (isPrivateRecruitmentPath(window.location.pathname)) {
    console.error("Recruitment page error");
    return;
  }
  console.error("Vue Error:", err, "Info:", info);
  console.error("Component:", vm);
  // Show error on screen if in development
  if (import.meta.env.DEV) {
    alert(`Vue Error: ${err}\nInfo: ${info}`);
  }
};

// Catch unhandled promise rejections
window.addEventListener("unhandledrejection", (event) => {
  if (isPrivateRecruitmentPath(window.location.pathname)) {
    event.preventDefault();
    console.error("Recruitment request failed");
    return;
  }
  console.error("Unhandled Promise Rejection:", event.reason);
  if (import.meta.env.DEV) {
    // Show a more user-friendly error message
    const errorMessage =
      event.reason?.message || event.reason || "Unknown error";
    alert(`Promise Error: ${errorMessage}`);
  }
});

app.use(router);
app.use(createHead());
const pinia = createPinia();
app.use(pinia);
// Reuse the published data already fetched by the Worker for this document.
// This prevents replacing the prerendered program with a loading state.
const initialPrograms = document.getElementById("rayan-initial-programs");
if (initialPrograms?.textContent) {
  try {
    const data = parseProgramsDocument(JSON.parse(initialPrograms.textContent));
    const store = useProgramsStore(pinia);
    store.programs = data.programs;
    store.page = data.page;
    store.loaded = true;
    setPublishedPrograms(data.programs);
  } catch {
    // Invalid data falls back to the normal validated API read.
  }
}
app.use(i18n);

// Keep readable prerendered HTML until the initial language route is ready.
router.isReady().then(() => {
  try {
    document.head.querySelectorAll("[data-seo-prerender]").forEach(tag => tag.remove());
    app.mount("#app");
  } catch (error) {
    console.error("Failed to mount app:", error);
    document.body.innerHTML = `
    <div style="padding: 20px; background: #fee; border: 1px solid #f00; margin: 20px; font-family: monospace;">
      <h2>Application Failed to Mount</h2>
      <p><strong>Error:</strong> ${error}</p>
      <p><strong>Please check:</strong></p>
      <ul>
        <li>All dependencies are properly loaded</li>
        <li>No JavaScript errors in console</li>
        <li>All imports are resolved correctly</li>
      </ul>
    </div>
    `;
  }
});
