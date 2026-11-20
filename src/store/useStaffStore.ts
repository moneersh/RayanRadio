import { defineStore } from 'pinia';
import initialStaffData from '../data/staff.json';
import type { StaffData, StaffMember } from '../types/staff';
import { fetchPublicStaff } from '../utils/staffApi';

export type { StaffData, StaffDepartment, StaffMember } from '../types/staff';

interface StaffState {
  staffData: StaffData;
  loading: boolean;
  error: string | null;
}

const visibleMembers = (members: StaffMember[]) => members
  .filter(member => member.active !== false)
  .sort((left, right) => (left.sortOrder ?? 0) - (right.sortOrder ?? 0));

export const useStaffStore = defineStore('staff', {
  state: (): StaffState => ({
    // The imported roster keeps the current team readable in static HTML and offline.
    staffData: initialStaffData,
    loading: false,
    error: null,
  }),
  getters: {
    teamMembers: state => visibleMembers(state.staffData.members),
    departments: state => state.staffData.departments,
    membersByDepartment: state => (departmentName: string) => {
      const department = state.staffData.departments.find(item => item.nameEn === departmentName || item.nameAr === departmentName);
      return department ? visibleMembers(state.staffData.members).filter(member => department.memberIds.includes(member.id)) : [];
    },
    getMemberById: state => (id: string) => state.staffData.members.find(member => member.id === id),
  },
  actions: {
    async fetchStaffData(signal?: AbortSignal) {
      if (this.loading) return;
      this.loading = true;
      this.error = null;
      try {
        const staffData = await fetchPublicStaff(signal);
        if (!signal?.aborted) this.staffData = staffData;
      } catch {
        // A failed refresh must not remove staff already shown to visitors.
        if (!signal?.aborted) this.error = 'staff_unavailable';
      } finally {
        this.loading = false;
      }
    },
  },
});
