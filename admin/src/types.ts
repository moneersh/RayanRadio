export interface StaffMember {
  id: string;
  nameEn: string;
  nameAr: string;
  positionEn: string;
  positionAr: string;
  image: string;
  bio: { en: string; ar: string };
  sortOrder: number;
  revision: number;
  active?: boolean;
}

export interface AdminSession {
  email: string;
  csrfToken: string;
}

export interface StaffDraft {
  nameEn: string;
  nameAr: string;
  positionEn: string;
  bioEn: string;
  image: string;
  sortOrder: number;
}
