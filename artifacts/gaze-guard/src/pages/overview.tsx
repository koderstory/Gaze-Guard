import { Link } from 'wouter';
import { ArrowRight, Check, Download, Minus } from 'lucide-react';
import { PageHeader, Panel, ZIP_URL } from '@/components/shell';
import { VeilPreview } from '@/components/veil-preview';

const COVERS = [
  'Still images on web pages',
  'Video thumbnails and poster images',
  'Female-appearing bodies the model is confident about',
  'All clothing on a selected body, head left visible',
];
const SKIPS = [
  'Playing video and animated frames (GIF, WebP animation)',
  'Canvas-drawn and DRM-protected media',
  'People the model is uncertain about — they stay visible',
  'Faces turned away or bodies without a visible head may not be classified',
];

export default function Overview() {
  return (
    <>
      <div className="grid items-start gap-10 lg:grid-cols-[1.1fr_1fr] lg:gap-14">
        <div>
          <PageHeader
            eyebrow="A private Chrome extension"
            title={<>Lower your gaze, <em className="text-primary">keep the face.</em></>}
          >
            Gaze Guard softly covers female-appearing bodies in still images while leaving heads visible, so a page stays readable and human without asking you to look at what you would rather not. It runs on your own machine. Nothing is uploaded.
          </PageHeader>
          <div className="rise flex flex-wrap gap-3" style={{ animationDelay: '120ms' }}>
            <a
              href={ZIP_URL}
              download
              data-testid="button-download-hero"
              className="inline-flex items-center gap-2 rounded-full bg-primary px-6 py-3 text-sm font-medium text-primary-foreground transition-transform hover:-translate-y-0.5"
            >
              <Download className="h-4 w-4" /> Download extension ZIP
            </a>
            <Link href="/install" data-testid="link-install-guide" className="inline-flex items-center gap-2 rounded-full border border-input px-6 py-3 text-sm font-medium hover:bg-secondary">
              Installation guide <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
          <p className="mt-4 text-xs text-muted-foreground">Unpacked developer build. Not published on the Chrome Web Store.</p>

          <Panel className="rise mt-10" >
            <h2 className="font-display text-2xl">How a frame is read</h2>
            <ol className="mt-5 space-y-4 text-sm">
              {[
                ['Find people', 'A local model looks for people in the image and estimates a box for each body and head.'],
                ['Estimate appearance', 'Each person gets a female-appearance score. This is visual appearance only, never gender identity, and no age is inferred.'],
                ['Apply the veil', 'Above your confidence threshold, the body box is blurred or filled, and the head box is cut back out.'],
              ].map(([t, d], i) => (
                <li key={t} className="flex gap-4">
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-accent font-mono text-xs text-accent-foreground">0{i + 1}</span>
                  <span><strong className="font-medium">{t}.</strong> <span className="text-muted-foreground">{d}</span></span>
                </li>
              ))}
            </ol>
          </Panel>
        </div>
        <div className="rise lg:sticky lg:top-12" style={{ animationDelay: '200ms' }}>
          <VeilPreview />
        </div>
      </div>

      <div className="mt-14 grid gap-6 md:grid-cols-[1fr_1fr]">
        <Panel>
          <p className="font-mono text-xs uppercase tracking-[0.2em] text-primary/70">In scope</p>
          <h2 className="font-display mt-2 text-2xl">What it covers</h2>
          <ul className="mt-5 space-y-3 text-sm">
            {COVERS.map((c) => (
              <li key={c} className="flex gap-3"><Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" />{c}</li>
            ))}
          </ul>
        </Panel>
        <Panel className="bg-secondary/60">
          <p className="font-mono text-xs uppercase tracking-[0.2em] text-primary/70">First release limits</p>
          <h2 className="font-display mt-2 text-2xl">What it leaves alone</h2>
          <ul className="mt-5 space-y-3 text-sm">
            {SKIPS.map((c) => (
              <li key={c} className="flex gap-3"><Minus className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />{c}</li>
            ))}
          </ul>
        </Panel>
      </div>

      <Panel className="mt-6 grid gap-6 md:grid-cols-3">
        {[
          ['/settings', 'Tune the veil', 'Blur strength, solid fill, confidence threshold and safety fallbacks.'],
          ['/exceptions', 'Trust a site', 'Skip scanning on sites you choose, like your own photo library.'],
          ['/lab', 'Try an image', 'Run the real detector on a photo from your device, entirely in this tab.'],
        ].map(([href, t, d]) => (
          <Link key={href} href={href} data-testid={`link-card-${href.slice(1)}`} className="group rounded-2xl p-2 transition-colors hover:bg-secondary/60">
            <h3 className="font-display flex items-center gap-2 text-xl">{t}<ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" /></h3>
            <p className="mt-1 text-sm text-muted-foreground">{d}</p>
          </Link>
        ))}
      </Panel>
    </>
  );
}
