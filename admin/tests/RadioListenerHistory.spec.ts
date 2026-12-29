import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { nextTick } from "vue";
import RadioListenerHistory from "../src/analytics/RadioListenerHistory.vue";
import {
  parseRadioHistory,
  type RadioHistoryDays,
  type RadioHistoryReport,
} from "../src/analytics/radioHistoryReport";

const clock = Date.parse("2026-12-04T12:00:00.000Z");
const iso = (value: number) => new Date(value).toISOString();
const json = (
  value: unknown,
  status = 200,
  headers: Record<string, string> = {},
) =>
  new Response(JSON.stringify(value), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
function snapshot(days: RadioHistoryDays = 7): RadioHistoryReport {
  const bucketMinutes = days <= 7 ? 15 : 60;
  const bucket = bucketMinutes * 60000;
  return {
    source: "shoutcast",
    fetchedAt: iso(clock),
    retentionDays: 90,
    intervalMinutes: 15,
    bucketMinutes,
    days,
    from: iso(clock - days * 86400000),
    to: iso(clock),
    sampleCount: 3,
    points: [
      {
        at: iso(clock - 3 * bucket),
        currentListeners: 12,
        peakListeners: 25,
        sampleCount: 1,
      },
      {
        at: iso(clock - 2 * bucket),
        currentListeners: null,
        peakListeners: null,
        sampleCount: 0,
      },
      {
        at: iso(clock - bucket),
        currentListeners: 15,
        peakListeners: 26,
        sampleCount: 1,
      },
      {
        at: iso(clock),
        currentListeners: 17,
        peakListeners: 28,
        sampleCount: 1,
      },
    ],
  };
}
function deferred() {
  let resolve: (value: Response) => void = () => {};
  const promise = new Promise<Response>((done) => {
    resolve = done;
  });
  return { resolve, promise };
}

describe("CMS listener history", () => {
  let wrapper: VueWrapper | undefined;
  let fetcher: ReturnType<typeof vi.fn>;
  let hidden: boolean;
  beforeEach(() => {
    vi.useFakeTimers({
      toFake: [
        "Date",
        "setTimeout",
        "clearTimeout",
        "setInterval",
        "clearInterval",
      ],
    });
    vi.setSystemTime(clock);
    hidden = false;
    vi.spyOn(document, "visibilityState", "get").mockImplementation(() =>
      hidden ? "hidden" : "visible",
    );
    fetcher = vi.fn(async (path: string) =>
      json(
        snapshot(
          Number(
            new URL(path, "https://cms.invalid").searchParams.get("days"),
          ) as RadioHistoryDays,
        ),
      ),
    );
    vi.stubGlobal("fetch", fetcher);
  });
  afterEach(() => {
    wrapper?.unmount();
    wrapper = undefined;
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });
  async function open() {
    wrapper = mount(RadioListenerHistory);
    await flushPromises();
    return wrapper;
  }
  async function advance(ms: number) {
    await vi.advanceTimersByTimeAsync(ms);
    await flushPromises();
  }

  it("uses As-Suwayda dates on the chart, selected reading and recorded values", async () => {
    const source = snapshot();
    source.from = "2026-11-27T22:00:00.000Z";
    source.points = [
      { at: "2026-12-03T22:00:00.000Z", currentListeners: 12, peakListeners: 25, sampleCount: 1 },
    ];
    source.sampleCount = 1;
    fetcher.mockResolvedValueOnce(json(source));
    const view = await open();
    expect(view.get(".history-axis").text()).toContain("Nov 28");
    expect(view.get(".history-reading time").text()).toBe("Dec 4, 2026, 1:00 AM GMT+3");
    expect(view.get("desc").text()).toContain("As-Suwayda time");
    expect(view.get(".history-note").text()).toContain("As-Suwayda time");
    const details = view.get("details");
    (details.element as HTMLDetailsElement).open = true;
    await details.trigger("toggle");
    expect(view.get("thead").text()).toContain("Time (As-Suwayda)");
    expect(view.get("tbody th").text()).toBe("Dec 4, 2026, 1:00 AM GMT+3");
  });

  it("shows raw current and peak history, preserving gaps and an equivalent keyboard/table view", async () => {
    const view = await open();
    expect(fetcher.mock.calls[0][0]).toBe(
      "/api/admin/analytics/radio/history?days=7",
    );
    expect(fetcher.mock.calls[0][1]).toMatchObject({
      credentials: "same-origin",
      redirect: "manual",
    });
    expect(view.get("[data-history-current]").text()).toBe("17");
    expect(view.get("[data-history-peak]").text()).toBe("28");
    expect(view.get("[data-history-samples]").text()).toBe("3");
    expect(view.get(".history-estimate").text()).toBe(
      "Actual stream listeners",
    );
    expect(view.text()).not.toContain("7×");
    expect(view.get("[data-history-selected-current]").text()).toBe("17");
    expect(view.findAll('[data-series="current"]')).toHaveLength(2);
    expect(view.findAll('[data-series="peak"]')).toHaveLength(2);
    expect(view.get('[data-series="current"]').attributes("d")).not.toContain(
      "L",
    );
    expect(view.get("svg").attributes("role")).toBe("img");
    expect(view.get("desc").text()).toContain("Missing readings leave gaps");
    const slider = view.get('input[type="range"]');
    await slider.setValue("0");
    expect(view.get("[data-history-selected-current]").text()).toBe("12");
    expect(slider.attributes("aria-valuetext")).toContain(
      "current 12; peak 25",
    );
    const details = view.get("details");
    (details.element as HTMLDetailsElement).open = true;
    await details.trigger("toggle");
    expect(view.findAll("tbody tr")).toHaveLength(3);
    expect(view.findAll("tbody tr")[0].text()).toContain("12");
    expect(view.get(".history-note").text()).toContain("every 15 minutes");
  });

  it("loads each requested range and describes hourly aggregation for longer periods", async () => {
    const view = await open();
    await view.get(".history-ranges button:last-child").trigger("click");
    await flushPromises();
    expect(fetcher.mock.calls.at(-1)![0]).toBe(
      "/api/admin/analytics/radio/history?days=90",
    );
    expect(view.get('.history-ranges button[aria-pressed="true"]').text()).toBe(
      "90 days",
    );
    expect(view.get(".history-note").text()).toContain("Hourly averages");
    expect(view.get(".history-updated").text()).toContain(
      "Retained for 90 days",
    );
    await view.get(".history-ranges button:first-child").trigger("click");
    await flushPromises();
    expect(fetcher.mock.calls.at(-1)![0]).toBe(
      "/api/admin/analytics/radio/history?days=1",
    );
  });

  it("keeps empty history empty and distinguishes recorded zero listeners", async () => {
    const empty = snapshot();
    empty.sampleCount = 0;
    empty.points = empty.points.map((point) => ({
      ...point,
      currentListeners: null,
      peakListeners: null,
      sampleCount: 0,
    }));
    fetcher.mockResolvedValueOnce(json(empty));
    const view = await open();
    expect(view.get(".history-empty").text()).toContain(
      "Your listener history starts here",
    );
    expect(view.get(".history-empty").text()).toContain(
      "earlier audience figures are not available",
    );
    expect(view.find("svg").exists()).toBe(false);
    expect(view.find("[data-history-current]").exists()).toBe(false);
    const zero = snapshot();
    zero.points = [
      { at: iso(clock), currentListeners: 0, peakListeners: 0, sampleCount: 1 },
    ];
    zero.sampleCount = 1;
    fetcher.mockResolvedValueOnce(json(zero));
    await advance(60000);
    expect(view.get("[data-history-current]").text()).toBe("0");
    expect(view.get("[data-history-peak]").text()).toBe("0");
    expect(view.find(".history-empty").exists()).toBe(false);
    expect(view.find("svg").exists()).toBe(true);
    expect(view.find('input[type="range"]').exists()).toBe(false);
  });

  it("retains the last successful history on refresh failure and recovers without showing fake zeros", async () => {
    const view = await open();
    fetcher.mockResolvedValueOnce(
      json({ error: "radio_history_unavailable" }, 503),
    );
    await view.get(".history-refresh").trigger("click");
    await flushPromises();
    expect(view.get('[role="alert"]').text()).toContain(
      "last saved report is shown",
    );
    expect(view.get("[data-history-current]").text()).toBe("17");
    expect(view.get(".history-refresh").text()).toContain("30s");
    await advance(60000);
    expect(view.find('[role="alert"]').exists()).toBe(false);
    expect(view.get("[data-history-current]").text()).toBe("17");
  });

  it("discards a superseded request when the selected period changes", async () => {
    const first = deferred();
    fetcher.mockReturnValueOnce(first.promise);
    wrapper = mount(RadioListenerHistory);
    await nextTick();
    const signal = fetcher.mock.calls[0][1].signal as AbortSignal;
    await wrapper.get(".history-ranges button:last-child").trigger("click");
    await flushPromises();
    expect(signal.aborted).toBe(true);
    const obsolete = snapshot();
    obsolete.points[3].currentListeners = 999;
    first.resolve(json(obsolete));
    await flushPromises();
    expect(wrapper.get("[data-history-current]").text()).toBe("17");
    expect(
      wrapper.get('.history-ranges button[aria-pressed="true"]').text(),
    ).toBe("90 days");
  });

  it("clears private history and stops polling when the manager session expires", async () => {
    const view = await open();
    fetcher.mockResolvedValueOnce(json({ error: "sign_in_required" }, 401));
    await view.get(".history-refresh").trigger("click");
    await flushPromises();
    expect(view.emitted("auth-required")).toHaveLength(1);
    expect(view.get('a[href="/api/admin/login"]').text()).toBe(
      "Continue with Google",
    );
    expect(view.find("svg").exists()).toBe(false);
    const calls = fetcher.mock.calls.length;
    await advance(120000);
    expect(fetcher).toHaveBeenCalledTimes(calls);
  });

  it("pauses hidden history polling and aborts pending reads on unmount", async () => {
    const view = await open();
    hidden = true;
    document.dispatchEvent(new Event("visibilitychange"));
    await advance(120000);
    expect(fetcher).toHaveBeenCalledTimes(1);
    hidden = false;
    const pending = deferred();
    fetcher.mockReturnValueOnce(pending.promise);
    document.dispatchEvent(new Event("visibilitychange"));
    await flushPromises();
    expect(fetcher).toHaveBeenCalledTimes(2);
    const signal = fetcher.mock.calls[1][1].signal as AbortSignal;
    view.unmount();
    wrapper = undefined;
    expect(signal.aborted).toBe(true);
    pending.resolve(json(snapshot()));
    await flushPromises();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("honors server retry limits and rejects invalid history while retaining the previous report", async () => {
    const view = await open();
    fetcher.mockResolvedValueOnce(
      json({ error: "rate_limited" }, 429, { "Retry-After": "120" }),
    );
    await view.get(".history-refresh").trigger("click");
    await flushPromises();
    expect(view.get(".history-refresh").text()).toContain("120s");
    await advance(119999);
    expect(fetcher).toHaveBeenCalledTimes(2);
    fetcher.mockResolvedValueOnce(
      json({ ...snapshot(), source: "unexpected" }),
    );
    await advance(1);
    expect(view.get("[data-history-current]").text()).toBe("17");
    expect(view.get('[role="alert"]').text()).toContain(
      "could not be refreshed",
    );
  });
});

describe("listener history response boundary", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(clock);
  });
  afterEach(() => {
    vi.useRealTimers();
  });
  it("preserves raw measurements and explicit missing buckets", () => {
    expect(parseRadioHistory(snapshot(), 7)).toEqual(snapshot());
    expect(parseRadioHistory(snapshot(90), 90).bucketMinutes).toBe(60);
  });
  it("rejects inconsistent ranges, malformed or duplicate times, invalid counts and fake missing-bucket zeros", () => {
    const variants: unknown[] = [
      { ...snapshot(), days: 30 },
      { ...snapshot(), bucketMinutes: 60 },
      { ...snapshot(), sampleCount: 4 },
      { ...snapshot(), fetchedAt: iso(clock + 360000) },
      { ...snapshot(), points: [null] },
      { ...snapshot(), points: [snapshot().points[0], snapshot().points[0]] },
      { ...snapshot(), points: [{ ...snapshot().points[0], at: "invalid" }] },
      {
        ...snapshot(),
        points: [{ ...snapshot().points[0], currentListeners: -1 }],
      },
      {
        ...snapshot(),
        points: [{ ...snapshot().points[0], currentListeners: 1.5 }],
      },
      {
        ...snapshot(),
        points: [
          {
            ...snapshot().points[0],
            sampleCount: 0,
            currentListeners: 0,
            peakListeners: 0,
          },
        ],
      },
      {
        ...snapshot(),
        points: [
          {
            ...snapshot().points[0],
            sampleCount: 1,
            currentListeners: null,
            peakListeners: null,
          },
        ],
      },
    ];
    for (const value of variants)
      expect(() => parseRadioHistory(value, 7)).toThrow(
        "radio_history_invalid_response",
      );
  });
});
