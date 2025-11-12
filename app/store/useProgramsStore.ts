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
        // Use $fetch for SSR & prerender compatibility; relative path resolves correctly.
        // If running in a non-Nuxt context for any reason, fall back to native fetch.
        let programsData: unknown;
        const path = "/data/programs.json"; // public asset root
        if (typeof $fetch === "function") {
          programsData = await $fetch(path);
        } else {
          const response = await fetch(getAssetPath("data/programs.json"));
          programsData = await response.json();
        }
        this.programs = Array.isArray(programsData)
          ? (programsData as Program[])
          : [];
      } catch (err) {
        // Gracefully swallow errors to avoid prerender 500
        console.error("Failed to load programs.json", err);
        this.error = "خطأ في تحميل البرامج";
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
            publishedAt: new Date("2025-01-01"),
            image: getImagePath("images/episodes/episode-1.jpg"),
          },
        ];
      } catch {
        // Error fetching episodes - fail silently
      }
    },
  },
});
