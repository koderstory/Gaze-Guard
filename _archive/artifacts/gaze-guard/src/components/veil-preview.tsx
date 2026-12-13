import { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { useSettings } from '@/hooks/use-settings';

const IMG = `${import.meta.env.BASE_URL}images/illustrative-subject.jpg`;
// Hand-placed illustrative coordinates (percent of image), not detector output.
const HEAD = { x: 41.5, y: 20.5, w: 16, h: 12 };
const BODY = { x: 37.5, y: 31.5, w: 27.5, h: 64 };

export function VeilPreview() {
  const { settings } = useSettings();
  const [veiled, setVeiled] = useState(true);
  const blur = Math.round(settings.blurStrength / 2.5);

  return (
    <figure className="relative">
      <div className="relative aspect-square overflow-hidden rounded-[28px] bg-muted shadow-[0_30px_60px_-30px_hsl(224_60%_20%/0.45)]">
        <img src={IMG} alt="Illustrative photo: a fully clothed woman in a camel coat on a cobbled street" className="h-full w-full object-cover" />
        {veiled && (
          <div
            data-testid="overlay-illustrative-mask"
            className="absolute transition-opacity duration-500"
            style={{
              left: `${BODY.x}%`, top: `${BODY.y}%`, width: `${BODY.w}%`, height: `${BODY.h}%`,
              ...(settings.style === 'solid'
                ? { background: 'hsl(224 52% 20%)' }
                : { backdropFilter: `blur(${blur}px)`, WebkitBackdropFilter: `blur(${blur}px)`, background: 'hsl(224 52% 20% / 0.08)' }),
            }}
          >
            <span className="absolute inset-0 border border-dashed border-accent/80" />
            <span className="absolute -top-6 left-0 whitespace-nowrap rounded-md bg-accent px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-accent-foreground">body region</span>
          </div>
        )}
        {veiled && (
          <div
            className="absolute rounded-md border-2 border-primary-foreground/90"
            style={{ left: `${HEAD.x}%`, top: `${HEAD.y}%`, width: `${HEAD.w}%`, height: `${HEAD.h}%` }}
          >
            <span className="absolute -left-0.5 -top-6 rounded-md bg-primary px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-primary-foreground">head kept</span>
          </div>
        )}
        <div className="absolute inset-x-3 bottom-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-card/90 px-4 py-2.5 backdrop-blur">
          <span className="font-mono text-[11px] uppercase tracking-wider text-foreground/80" data-testid="text-illustration-label">
            Illustration only — not a detection result
          </span>
          <button
            onClick={() => setVeiled((v) => !v)}
            data-testid="button-toggle-illustration"
            aria-pressed={veiled}
            className="flex items-center gap-1.5 rounded-full bg-primary px-3 py-1 text-xs font-medium text-primary-foreground transition-transform active:scale-95"
          >
            {veiled ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
            {veiled ? 'Show original' : 'Show veil'}
          </button>
        </div>
      </div>
      <figcaption className="mt-3 text-xs leading-relaxed text-muted-foreground">
        Generated, fully clothed photo with hand-placed rectangles. It previews your current style ({settings.style}, strength {settings.blurStrength}). Real detection boxes are rectangular too, so some street around the body is blurred as well.
      </figcaption>
    </figure>
  );
}
