import { cn } from "@/lib/utils";

/**
 * Gestaltung logo — the owner's own artwork, not a drawing of it.
 *
 * It used to be a hand-traced SVG path filled with a light-blue gradient, which
 * was the right shape but a flat approximation of a mark that is actually dark
 * and metallic. Every surface now serves the same file, built from the 1024 px
 * master by scratchpad/mark-assets.mjs: public/brand/gestaltung-mark.webp, the
 * glyph trimmed out of the master's empty margin and centred in a transparent
 * square, so any square box keeps its proportions.
 *
 * The mark is dark, so it belongs on a light surface — the chips that hold it
 * are white, not `bg-ink` as they were when the glyph was light.
 *
 * A plain <img> rather than next/image: image optimisation needs a top-level
 * `sharp`, and this project installs it only as the `sharp-admin` alias (see
 * CLAUDE.md). 13 kB, cached, one request for the whole site.
 */
export function LogoMark({
  className,
  title = "Gestaltung",
}: {
  className?: string;
  title?: string;
}) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- see the note above: no next/image in this project
    <img
      src="/brand/gestaltung-mark.webp"
      alt={title}
      width={192}
      height={192}
      className={cn("h-5 w-5 select-none", className)}
      draggable={false}
    />
  );
}
