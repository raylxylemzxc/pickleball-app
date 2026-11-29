import { existsSync } from "node:fs";
import { join } from "node:path";
import Image from "next/image";

const placeholderImages = [
  { src: "/images/courts/court-placeholder-1.jpg", alt: "Pickleball court photo 1", label: "Court photo placeholder 1" },
  { src: "/images/courts/court-placeholder-2.jpg", alt: "Pickleball court photo 2", label: "Court photo placeholder 2" },
  { src: "/images/courts/court-placeholder-3.jpg", alt: "Pickleball court photo 3", label: "Court photo placeholder 3" },
];

export function VenuePhotoGallery({ courtName, location }: { courtName: string; location: string }) {
  return <section aria-label={`${courtName} photos`} className="mb-6">
    <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1"><div><p className="text-xs font-bold uppercase tracking-[.15em] text-accent">Take a look around</p><p className="mt-1 text-sm font-semibold text-ink">{courtName}</p></div><p className="text-xs text-muted">{location}</p></div>
    <div className="flex snap-x snap-mandatory gap-3 overflow-x-auto pb-2 md:grid md:grid-cols-3 md:overflow-visible">{placeholderImages.map(image => {
      const hasImage = existsSync(join(process.cwd(), "public", image.src.slice(1)));
      return <div key={image.src} role={hasImage ? undefined : "img"} aria-label={hasImage ? undefined : image.label} className="relative grid aspect-[16/10] w-[78vw] shrink-0 snap-start place-items-center overflow-hidden rounded-2xl border border-line bg-gradient-to-br from-hellblau-soft via-hellblau-border to-hellblau shadow-card md:w-auto">
        {!hasImage && <><div aria-hidden="true" className="absolute inset-4 rounded-xl border border-ink/15"><span className="absolute inset-y-0 left-1/2 border-l border-ink/15"/><span className="absolute inset-x-0 top-1/2 border-t border-ink/15"/><span className="absolute inset-y-[28%] left-[22%] w-[56%] rounded-lg border border-ink/15"/></div><span className="absolute bottom-3 left-3 rounded-full border border-white/70 bg-white/80 px-3 py-1.5 text-[9px] font-bold uppercase tracking-[.12em] text-ink">{image.label}</span><span aria-hidden="true" className="absolute right-[22%] top-[22%] size-8 rounded-full border-4 border-white/70 bg-hellblau shadow-md"/></>}
        {hasImage && <Image src={image.src} alt={image.alt} fill sizes="(max-width: 768px) 78vw, 33vw" className="object-cover" />}
      </div>;
    })}</div>
  </section>;
}
