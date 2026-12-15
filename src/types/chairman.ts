export interface PublishedChairmanMessage {
  name_ar: string;
  name_en: string;
  message_ar: string;
  message_en: string;
  photo_url: string;
  published_at: string;
  first_published_at: string;
  last_published_at: string | null;
  created_at?: string | null;
  version: number;
  updated_at: string;
}
