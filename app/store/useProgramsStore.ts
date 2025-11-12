import { defineStore } from "pinia";
import type { Program, Episode } from "../types/content";
import { getImagePath, getAssetPath } from "../utils/assets";
// Nuxt global $fetch is available at runtime; we rely on it for SSR-safe asset loading
// (Avoid raw fetch for public assets during prerender to prevent 500 errors if base URL differs)

interface ProgramsState {
  programs: Program[];
  currentProgram: Program | null;
  episodes: Episode[];
  loading: boolean;
  error: string | null;
}

export const useProgramsStore = defineStore("programs", {
  state: (): ProgramsState => ({
    programs: [],
    currentProgram: null,
    episodes: [],
    loading: false,
    error: null,
  }),

  getters: {
    featuredPrograms: (state) =>
      state.programs.filter((p) => p.isActive).slice(0, 6),
    programsByCategory: (state) => (category: string) =>
      state.programs.filter((p) => p.category === category && p.isActive),
    getProgramBySlug: (state) => (slug: string) =>
      state.programs.find((p) => p.slug === slug),
  },

  actions: {
    async fetchPrograms() {
      this.loading = true;
      this.error = null;
      try {
        // For public assets, use relative path without leading slash during SSR/prerender
        // This avoids issues with GitHub Pages base URLs and other deployment scenarios
        let programsData: unknown;

        if (typeof $fetch === "function") {
          // Try both absolute and relative paths for compatibility
          try {
            programsData = await $fetch("/data/programs.json", {
              responseType: "json",
            });
          } catch {
            // Fallback to asset utility for deployment compatibility
            const assetPath = getAssetPath("data/programs.json");
            const response = await fetch(assetPath);
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            programsData = await response.json();
          }
        } else {
          const response = await fetch(getAssetPath("data/programs.json"));
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          programsData = await response.json();
        }

        // Ensure array & strip any unexpected values
        this.programs = Array.isArray(programsData)
          ? (programsData as Program[]).filter(Boolean)
          : [];
      } catch (err: any) {
        // Avoid putting non-serializable objects in state during SSR
        console.error("Failed to load programs.json", err);
        this.error = "خطأ في تحميل البرامج"; // user-friendly message
        this.programs = [];
      } finally {
        this.loading = false;
      }
    },

    async fetchProgramDetails(slug: string) {
      this.loading = true;
      this.error = null;
      try {
        const program = this.getProgramBySlug(slug);
        if (program) {
          this.currentProgram = program;
          // Fetch episodes for this program
          await this.fetchEpisodes(program.id);
        } else {
          throw new Error("Program not found");
        }
      } catch {
        this.error = "خطأ في تحميل تفاصيل البرنامج";
      } finally {
        this.loading = false;
      }
    },

    async fetchEpisodes(programId: string) {
      try {
        // Mock data - replace with actual API call
        // Use ISO strings instead of Date objects to keep Pinia state fully serializable by devalue
        this.episodes = [
          {
            id: "1",
            programId,
            title: "الحلقة الأولى",
            titleEn: "Episode 1",
            description: "وصف الحلقة الأولى",
            descriptionEn: "Description of episode 1",
            slug: "episode-1",
            audioUrl: "/audio/episode-1.mp3",
            duration: 3600,
            publishedAt: "2025-01-01T00:00:00.000Z",
            image: getImagePath("images/episodes/episode-1.jpg"),
          },
        ];
      } catch {
        // Error fetching episodes - fail silently
      }
    },
  },
});
