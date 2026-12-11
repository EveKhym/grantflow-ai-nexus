import { useId } from "react";
import { BRAND } from "@/lib/brand";
import { cn } from "@/lib/utils";

/**
 * Official SYNARA AI logo, rebuilt as vector from the founder's master artwork (public/brand/synara-logo-master.png):
 * gold ring with a sparkle, four rising gold bars, and a swoosh beneath (silver on dark backgrounds, royal blue on light).
 * Wordmark: "SYNARA" + gold "AI" in Cinzel caps, descriptor "FUNDING & OPPORTUNITY OS" in spaced Inter caps.
 * Never stretch it: the emblem keeps its 6:5 viewBox and the text scales with font size.
 */
export function BrandEmblem({ tone = "dark", className, title }: { tone?: "dark" | "light"; className?: string; title?: string }) {
  const id = useId().replace(/:/g, "");
  return (
    <svg viewBox="0 0 120 100" className={cn("shrink-0", className)} role={title ? "img" : undefined} aria-hidden={title ? undefined : true}>
      {title && <title>{title}</title>}
      <defs>
        <linearGradient id={`g${id}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#F1DFAE" />
          <stop offset="0.5" stopColor="#C9AB75" />
          <stop offset="1" stopColor="#9A7636" />
        </linearGradient>
        <linearGradient id={`s${id}`} x1="0" y1="0" x2="1" y2="0">
          {tone === "dark" ? (
            <>
              <stop offset="0" stopColor="#9EA3AB" />
              <stop offset="0.6" stopColor="#F4F4F2" />
              <stop offset="1" stopColor="#C9CCD1" />
            </>
          ) : (
            <>
              <stop offset="0" stopColor="#3276B5" />
              <stop offset="0.6" stopColor="#174A8B" />
              <stop offset="1" stopColor="#0B1F3A" />
            </>
          )}
        </linearGradient>
      </defs>
      {/* ring, open at the lower left where the swoosh enters */}
      <path d="M24 78 A42 42 0 1 1 102 66" fill="none" stroke={`url(#g${id})`} strokeWidth="5" strokeLinecap="round" />
      <path d="M33 70 A33 33 0 0 1 84 22" fill="none" stroke={`url(#g${id})`} strokeWidth="2.2" strokeLinecap="round" opacity="0.85" />
      {/* rising bars */}
      <rect x="34" y="56" width="11" height="20" fill={`url(#g${id})`} />
      <rect x="48" y="44" width="11" height="32" fill={`url(#g${id})`} />
      <rect x="62" y="32" width="11" height="44" fill={`url(#g${id})`} />
      <rect x="76" y="20" width="11" height="56" fill={`url(#g${id})`} />
      {/* swoosh */}
      <path d="M6 90 C30 76 70 86 102 56 C98 78 66 98 6 90 Z" fill={`url(#s${id})`} />
      {/* sparkle */}
      <path d="M93 4 L95.2 13.8 L105 16 L95.2 18.2 L93 28 L90.8 18.2 L81 16 L90.8 13.8 Z" fill={tone === "dark" ? "#F7E7BC" : "#C9AB75"} />
    </svg>
  );
}

type LogoProps = {
  /** "dark": navy/dark backgrounds (white wordmark). "light": white/sky backgrounds (navy wordmark). "auto": follows the theme. */
  tone?: "dark" | "light" | "auto";
  /** compact: emblem + SYNARA AI only (navigation). full: adds the descriptor. hero: adds tagline and attribution. */
  variant?: "compact" | "full" | "hero";
  className?: string;
};

export function BrandLogo({ tone = "light", variant = "full", className }: LogoProps) {
  const word = tone === "dark" ? "text-white" : tone === "auto" ? "text-navy dark:text-white" : "text-navy";
  const sub = tone === "dark" ? "text-platinum" : tone === "auto" ? "text-navy/70 dark:text-platinum" : "text-navy/70";
  const size = variant === "hero" ? "h-16 w-[77px] sm:h-24 sm:w-[115px]" : "h-9 w-[43px]";
  const big = variant === "hero";
  return (
    <span role="img" className={cn("inline-flex items-center", big ? "gap-4" : "gap-2.5", className)} aria-label={`${BRAND.product}, ${BRAND.productLine}`}>
      {tone === "auto" ? (
        <>
          <BrandEmblem tone="light" className={cn(size, "dark:hidden")} />
          <BrandEmblem tone="dark" className={cn(size, "hidden dark:block")} />
        </>
      ) : (
        <BrandEmblem tone={tone} className={size} />
      )}
      <span className="flex min-w-0 flex-col leading-none" aria-hidden="true">
        <span className={cn("whitespace-nowrap font-logo font-semibold tracking-[0.04em]", word, big ? "text-3xl sm:text-5xl" : "text-[1.35rem]")}>
          SYNARA <span className="bg-gradient-to-b from-champagne-light via-champagne to-champagne-deep bg-clip-text text-transparent">AI</span>
        </span>
        {variant !== "compact" && (
          <span className={cn("mt-1 whitespace-nowrap font-sans font-medium uppercase", sub, big ? "text-[0.65rem] tracking-[0.2em] sm:text-sm sm:tracking-[0.32em]" : "text-[0.55rem] tracking-[0.22em]")}>
            {BRAND.productLine}
          </span>
        )}
        {big && (
          <>
            <span className={cn("mt-3 font-display text-sm italic sm:text-lg", tone === "dark" ? "text-white/90" : tone === "auto" ? "text-navy/80 dark:text-white/90" : "text-navy/80")}>{BRAND.tagline}</span>
            <span className={cn("mt-3 self-start rounded-full border border-champagne/70 px-3 py-1 text-[0.6rem] font-semibold uppercase tracking-[0.3em]", tone === "dark" ? "text-champagne" : tone === "auto" ? "text-champagne-deep dark:text-champagne" : "text-champagne-deep")}>
              {BRAND.endorsement}
            </span>
          </>
        )}
      </span>
    </span>
  );
}
