import { defineStore } from 'pinia';
import type { Program, ProgramsPageContent } from '../types/programs';
import { fetchPublicPrograms } from '../services/programsApi';
import { setPublishedPrograms } from '../../../seo/site';

interface ProgramsState {
  programs: Program[];
  page: ProgramsPageContent | null;
  loading: boolean;
  loaded: boolean;
  error: string | null;
}

export const useProgramsStore = defineStore('programs', {
  state: (): ProgramsState => ({ programs: [], page: null, loading: false, loaded: false, error: null }),
  getters: {
    featuredPrograms: state => state.programs.filter(program => program.isActive),
    programsByCategory: state => (category: string) => state.programs.filter(program => program.category === category && program.isActive),
    getProgramBySlug: state => (slug: string) => state.programs.find(program => program.slug === slug && program.isActive),
  },
  actions: {
    async fetchPrograms() {
      if (this.loading) return;
      this.loading = true;
      this.error = null;
      try {
        const document = await fetchPublicPrograms();
        this.programs = document.programs;
        this.page = document.page;
        this.loaded = true;
        setPublishedPrograms(document.programs);
      } catch {
        this.error = 'programs_unavailable';
      } finally {
        this.loading = false;
      }
    },
  },
});
