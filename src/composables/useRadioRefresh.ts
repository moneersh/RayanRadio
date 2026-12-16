import { onMounted, onUnmounted } from "vue";

/** Keep server-fed widgets current while visible and after returning online. */
export function useRadioRefresh(reload: () => Promise<void>) {
  let interval: number | undefined;
  const refresh = () => {
    if (document.visibilityState === "visible") void reload();
  };

  onMounted(() => {
    interval = window.setInterval(refresh, 60000);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("online", refresh);
  });

  onUnmounted(() => {
    if (interval !== undefined) window.clearInterval(interval);
    document.removeEventListener("visibilitychange", refresh);
    window.removeEventListener("online", refresh);
  });
}
