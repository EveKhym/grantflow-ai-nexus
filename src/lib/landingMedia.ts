/**
 * Images on the public landing page. All files live in public/images/landing (served by Vercel, no Lovable paths) and
 * are optimized WebP. Product screens are real SYNARA AI screens with sample data (captured by scripts/ui-e2e-*.mjs).
 * Photos: original generated images licensed to the founder; they never show real customers, logos, government
 * insignia or results. An empty list hides the photo strip.
 */
export type LandingPhoto = { src: string; alt: string };

export const LANDING_MEDIA: { heroScreenshot?: string; prepScreenshot?: string; photos: LandingPhoto[] } = {
  heroScreenshot: "/images/landing/workspace.webp",
  prepScreenshot: "/images/landing/questions.webp",
  photos: [],
};
