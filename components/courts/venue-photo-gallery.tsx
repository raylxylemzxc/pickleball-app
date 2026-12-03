"use client";

import Image from "next/image";
import { usePhotoCarousel } from "@/hooks/use-photo-carousel";

const venueImages = [
  { src: "/images/courts/venue-courtyard.jpg", alt: "Outdoor seating beside the pickleball courts" },
  { src: "/images/courts/pickleball-court-fence.jpg", alt: "Outdoor pickleball court with colorful court lines" },
  { src: "/images/courts/pickleball-court-wide.jpg", alt: "Wide view of the outdoor pickleball court" },
];

export function VenuePhotoGallery({ courtName, location }: { courtName: string; location: string }) {
  const { activeIndex, dialogRef, open, close, move } = usePhotoCarousel(venueImages.length);
  const activeImage = activeIndex === null ? null : venueImages[activeIndex];

  return <section aria-label={`${courtName} photos`} className="mb-6">
    <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
      <div><p className="text-xs font-bold uppercase tracking-[.15em] text-accent">Take a look around</p><p className="mt-1 text-sm font-semibold text-ink">{courtName}</p></div>
      <p className="text-xs text-muted">{location}</p>
    </div>
    <div className="flex snap-x snap-mandatory gap-3 overflow-x-auto pb-2 md:grid md:grid-cols-3 md:overflow-visible">
      {venueImages.map((image, index) => <button
        key={image.src}
        type="button"
        onClick={() => open(index)}
        aria-label={`View photo ${index + 1}: ${image.alt}`}
        className="relative aspect-[16/10] w-[78vw] shrink-0 snap-start overflow-hidden rounded-2xl border border-line bg-hellblau-soft shadow-card focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent md:w-auto"
      >
        <Image src={image.src} alt={image.alt} fill sizes="(max-width: 768px) 78vw, 33vw" className="object-cover transition-transform duration-300 hover:scale-[1.03]" />
      </button>)}
    </div>

    <dialog
      ref={dialogRef}
      aria-label="Court photo gallery"
      onClose={close}
      onClick={event => { if (event.target === dialogRef.current) close(); }}
      className="m-auto w-[min(96vw,1200px)] max-w-none overflow-hidden rounded-2xl border border-white/15 bg-ink p-0 text-white shadow-2xl backdrop:bg-black/85"
    >
      {activeImage && <div className="flex flex-col">
        <div className="flex items-center justify-between gap-4 px-4 py-3 sm:px-5">
          <p className="min-w-0 truncate text-sm font-medium">{activeImage.alt}</p>
          <div className="flex shrink-0 items-center gap-3">
            <span className="text-sm tabular-nums">{activeIndex! + 1} / {venueImages.length}</span>
            <button type="button" onClick={close} aria-label="Close gallery" className="grid size-10 place-items-center rounded-full bg-white/10 text-2xl leading-none hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-hellblau">×</button>
          </div>
        </div>
        <div className="relative h-[min(78vh,850px)] min-h-64 w-full bg-black">
          <Image src={activeImage.src} alt={activeImage.alt} fill sizes="96vw" priority className="object-contain" />
          <button type="button" onClick={() => move(-1)} aria-label="Previous photo" className="absolute left-3 top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-full bg-black/60 text-2xl hover:bg-black/80 focus-visible:outline-2 focus-visible:outline-hellblau">‹</button>
          <button type="button" onClick={() => move(1)} aria-label="Next photo" className="absolute right-3 top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-full bg-black/60 text-2xl hover:bg-black/80 focus-visible:outline-2 focus-visible:outline-hellblau">›</button>
        </div>
      </div>}
    </dialog>
  </section>;
}
