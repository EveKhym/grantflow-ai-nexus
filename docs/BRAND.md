# SYNARA AI brand guide (final, 11 Dec 2026)

**SYNARA AI** · Funding & Opportunity OS · *Intelligent Funding. Limitless Possibilities.* · Powered by SynthBridge.
Customer-facing text never says GrantFlow. Internal identifiers (Supabase project, Vercel project `grantflow-ai-nexus`,
the `team` plan id, env var names) stay as they are.

## Palette
| Role | Hex | Where |
|---|---|---|
| Deep navy | #0B1F3A | text, navigation, footer, dark bands |
| Royal blue | #174A8B | primary buttons and links (white text on it is AA) |
| Medium blue | #3276B5 | hover, gradients |
| Soft sky blue | #E8F2FC | alternating sections, light surfaces |
| Champagne gold | #C9AB75 | accents only: icons, badges, dividers, the "AI" in the logo. Never body text on white |
| Platinum | #E5E4E2 | subtle lines, logo descriptor on navy |
| White | #FFFFFF | cards, navigation bar |
| Warm ivory | #F8F5EF | occasional section background |

Tokens: `src/index.css` (themes: Daylight = default, Navy, Midnight) and fixed brand colours in `tailwind.config.ts`
(`navy`, `royal`, `azure`, `sky`, `champagne`, `platinum`, `ivory`). Status colours (eligible, warning, deadline,
progress) stay separate and meaningful. Text meets WCAG AA (checked with axe-core on the public pages).

## Type
Playfair Display for h1/h2 and premium headings; Inter for everything else; Cinzel only inside the logo wordmark.

## Logo
- Master artwork from the founder: `docs/brand/synara-logo-master.png` (navy background baked in); web copy `public/brand/synara-logo-master.webp`.
- Vector rebuild used everywhere in the app: `src/components/BrandLogo.tsx` (`BrandEmblem`, `BrandLogo` with tone `light` / `dark` / `auto` and variant `compact` / `full` / `hero`).
- Files in `public/brand/`: `synara-emblem-light.svg` (white backgrounds; royal-blue swoosh), `synara-emblem-dark.svg` (navy backgrounds; silver swoosh), `synara-logo-light.png` and `synara-logo-dark.png` (transparent lockups), `synara-logo-full-light.png` and `synara-logo-full-navy.png` (with tagline and attribution), `synara-logo-email.png` (email header, 560px), `synara-app-icon.svg`, `icon-192.png`, `icon-512.png`; plus `/favicon.svg`, `/favicon.ico`, `/apple-touch-icon.png`, `/site.webmanifest`.
- Compact lockup (emblem + SYNARA AI) in small navigation; full lockup adds the descriptor; tagline and attribution only in large placements. Never stretch or recolour the emblem.

## Imagery
Landing images live in `public/images/landing/` and are listed in `src/lib/landingMedia.ts`. Product screens are real
SYNARA AI screens with sample data and are captioned so. Photos must be licensed or original, realistic, and must not
imply customers, government endorsement or results.

## Emails and documents
Emails: navy header with the email logo and a gold rule, royal-blue links. Exports keep a neutral layout for funders and
say "Prepared with SYNARA AI"; the printable package shows the small light logo.
