/**
 * Get the correct asset path for deployment
 * Handles both development and static deployment (relative paths)
 */
export function getAssetPath(path: string): string {
  // Remove leading slash if present
  const cleanPath = path.startsWith("/") ? path.slice(1) : path;

  // Get base URL from import.meta.env
  const baseUrl = import.meta.env?.BASE_URL || "/";

  // If base URL is relative (./) just return the clean path
  if (baseUrl === "./") {
    return cleanPath;
  }

  // For absolute base URLs, combine properly
  if (baseUrl.endsWith("/")) {
    return `${baseUrl}${cleanPath}`;
  } else {
    return `${baseUrl}/${cleanPath}`;
  }
}

/**
 * Get image path specifically
 */
export function getImagePath(imagePath: string): string {
  return getAssetPath(imagePath);
}

/**
 * Return a category image path from `public/images/Category`.
 * Encodes the filename so spaces and special chars are safe in URLs.
 */
export function getCategoryImagePath(
  category: string | undefined | null
): string | null {
  if (!category) return null;

  // Known mapping from category slug -> filename in `public/images/Category`
  const map: Record<string, string> = {
    morning: "Culture.webp",
    interactive: "LocalNews.webp",
    heritage: "Trindat.webp",
    cultural: "Culture.webp",
    culture: "Culture.webp",
    localnews: "LocalNews.webp",
    "local-news": "LocalNews.webp",
    sports: "Sports.webp",
    education: "Education and universities.webp",
    "education-and-universities": "Education and universities.webp",
    world: "worldNews.webp",
    worldnews: "worldNews.webp",
    trindat: "Trindat.webp",
    legal: "worldNews.webp",
  };

  const key = String(category).trim();
  // Prefer mapped filename when available
  if (map[key]) {
    return getAssetPath(`images/Category/${encodeURIComponent(map[key])}`);
  }

  // Fallbacks: try a few sensible filename variants (slug, capitalized, title case)
  const candidates: string[] = [];
  candidates.push(`${key}.webp`);
  candidates.push(`${key.toLowerCase()}.webp`);
  candidates.push(`${key.charAt(0).toUpperCase()}${key.slice(1)}.webp`);
  const title = key
    .replace(/[-_]+/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
  candidates.push(`${title}.webp`);

  // Return the first candidate path (browser will fallback to program.image on load error)
  const filename = candidates[0];
  return getAssetPath(`images/Category/${encodeURIComponent(filename)}`);
}
