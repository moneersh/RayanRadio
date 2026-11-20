export interface StaffMember {
  id: string;
  nameAr: string;
  nameEn: string;
  positionAr: string;
  positionEn: string;
  image: string;
  speciality?: string;
  experience?: string;
  programs?: string[];
  bio: { ar: string; en: string };
  sortOrder?: number;
  revision?: number;
  active?: boolean;
}

export interface StaffDepartment {
  nameAr: string;
  nameEn: string;
  memberIds: string[];
}

export interface StaffData {
  teamInfo: {
    titleAr: string;
    titleEn: string;
    descriptionAr: string;
    descriptionEn: string;
  };
  members: StaffMember[];
  departments: StaffDepartment[];
  metadata: {
    totalMembers: number;
    departments: number;
    lastUpdated: string;
    version: string;
  };
}
