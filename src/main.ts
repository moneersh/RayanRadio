import "./assets/main.css";

//Vue instance
import { createApp } from "vue";
import App from "./App.vue";

// Error handling for white screen debugging
const app = createApp(App);

// Global error handler
app.config.errorHandler = (err, vm, info) => {
  console.error("Vue Error:", err, "Info:", info);
  console.error("Component:", vm);
  // Show error on screen if in development
  if (import.meta.env.DEV) {
    alert(`Vue Error: ${err}\nInfo: ${info}`);
  }
};

// Catch unhandled promise rejections
window.addEventListener("unhandledrejection", (event) => {
  console.error("Unhandled Promise Rejection:", event.reason);
  if (import.meta.env.DEV) {
    // Show a more user-friendly error message
    const errorMessage =
      event.reason?.message || event.reason || "Unknown error";
    alert(`Promise Error: ${errorMessage}`);
  }
});

//Vue router
import router from "./router";
app.use(router);

//Unhead
import { createHead } from "@unhead/vue";
const head = createHead();
app.use(head);

//Pinia
import { createPinia } from "pinia";
const pinia = createPinia();
app.use(pinia);

//i18n
import i18n from "./i18n";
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
