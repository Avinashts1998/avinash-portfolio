export type ExternalPlatform =
  | "Medium"
  | "LinkedIn"
  | "Substack"
  | "Dev.io"
  | "Dev.to"
  | "Reddit"
  | string;

export const PORTAL_ICONS: Record<string, string> = {
  Substack: "https://ik.imagekit.io/kspu9a5hqj/migrated/mw0ulidqquntxz5smnmz.png?updatedAt=1796712190925",
  "Dev.io": "https://ik.imagekit.io/kspu9a5hqj/migrated/td1ndfxsrlnepjzhw1fa.jpg?updatedAt=1796712191149",
  "Dev.to": "https://ik.imagekit.io/kspu9a5hqj/migrated/td1ndfxsrlnepjzhw1fa.jpg?updatedAt=1796712191149",
  Reddit: "https://ik.imagekit.io/kspu9a5hqj/migrated/rxte8iwuolopxjcgshjs.jpg?updatedAt=1796712191353",
  Medium: "https://ik.imagekit.io/kspu9a5hqj/migrated/pailt5wgsvujldpjhsl0.png?updatedAt=1796712191786",
  LinkedIn: "https://ik.imagekit.io/kspu9a5hqj/migrated/hbzwr4eeotny0cvxzyop.svg?updatedAt=1796712191981",
};

export function getPortalIconUrl(platform: string): string {
  const norm = (platform || "").trim().toLowerCase();
  if (norm.includes("substack")) return PORTAL_ICONS.Substack;
  if (norm.includes("dev.io") || norm.includes("dev.to") || norm === "dev") return PORTAL_ICONS["Dev.io"];
  if (norm.includes("reddit")) return PORTAL_ICONS.Reddit;
  if (norm.includes("linkedin")) return PORTAL_ICONS.LinkedIn;
  return PORTAL_ICONS.Medium;
}

export interface ExternalArticle {
  id: string;
  title: string;
  excerpt?: string;
  platform: ExternalPlatform;
  publication?: string;
  author: {
    name: string;
    avatar?: string;
    handle?: string;
  };
  publishedDate: string;
  readTime: string;
  url: string;
  clapsOrLikes?: number;
  featured?: boolean;
  topic?: string;
  createdAt: number;
}
