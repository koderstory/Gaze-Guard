import { useEffect, useRef, useState, type DragEvent } from 'react';
import { AlertTriangle, ImageUp, RefreshCw } from 'lucide-react';
import { PageHeader, Panel } from '@/components/shell';
import { useSettings } from '@/hooks/use-settings';
import { analyzeImage, renderProtectedImage, type AnalysisResult } from '@/lib/protection';

type Phase = 'idle' | 'loading' | 'done' | 'error';

export default function Lab() {
  const { settings } = useSettings();
  const [file, setFile] = useState<File | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase>('idle');
  const [progress, setProgress] = useState<string[]>([]);
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const [error, setError] = useState('');
  const [drag, setDrag] = useState(false);
  const outRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);

  const run = async (f: File) => {
    setPhase('loading');
    setProgress(['Decoding image locally']);
    setResult(null);
    setError('');
    if (outRef.current) outRef.current.innerHTML = '';
    const objectUrl = URL.createObjectURL(f);
    setUrl(objectUrl);
    try {
      const img = new Image();
      img.src = objectUrl;
      await img.decode();
      imgRef.current = img;
      const r = await analyzeImage(img, settings, (m) => setProgress((p) => [...p, m]));
      const canvas = renderProtectedImage(img, r, settings);
      canvas.className = 'h-auto w-full rounded-2xl';
      canvas.setAttribute('aria-label', 'Protected output image');
      canvas.setAttribute('data-testid', 'canvas-output');
      outRef.current?.appendChild(canvas);
      setResult(r);
      setPhase('done');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The image could not be analyzed.');
      setPhase('error');
    }
  };

  const pick = (f?: File | null) => {
    if (!f) return;
    if (!f.type.startsWith('image/')) {
      setError('Choose a still image file (JPEG, PNG or WebP).');
      setPhase('error');
      return;
    }
    setFile(f);
    void run(f);
  };

  const onDrop = (e: DragEvent) => { e.preventDefault(); setDrag(false); pick(e.dataTransfer.files[0]); };

  return (
    <>
      <PageHeader eyebrow="Image test lab" title="Run the real detector on your own photo.">
        The image is decoded and analyzed in this tab with your current settings. It is never uploaded. Use fully clothed photos you are comfortable viewing.
      </PageHeader>

      <div
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={onDrop}
        className={`rounded-3xl border-2 border-dashed p-8 text-center transition-colors ${drag ? 'border-primary bg-primary/5' : 'border-input bg-card'}`}
      >
        <input ref={inputRef} type="file" accept="image/*" className="sr-only" id="file" data-testid="input-file" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} />
        <ImageUp className="mx-auto h-8 w-8 text-primary" />
        <p className="font-display mt-3 text-xl">Drop an image here</p>
        <p className="mt-1 text-sm text-muted-foreground">or</p>
        <button onClick={() => inputRef.current?.click()} disabled={phase === 'loading'} data-testid="button-choose-file" className="mt-3 rounded-full bg-primary px-5 py-2.5 text-sm font-medium text-primary-foreground disabled:opacity-50">
          Choose a file
        </button>
        <p className="mt-3 font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
          Using: {settings.style} · strength {settings.blurStrength} · threshold {settings.confidence.toFixed(2)}{settings.enabled ? '' : ' · protection off'}
        </p>
      </div>

      {phase !== 'idle' && (
        <div className="mt-8 grid gap-6 lg:grid-cols-2">
          <Panel className="p-4 sm:p-5">
            <p className="mb-3 font-mono text-xs uppercase tracking-wider text-muted-foreground">Original{file ? ` · ${file.name}` : ''}</p>
            {url ? <img src={url} alt="Uploaded original" className="w-full rounded-2xl" data-testid="img-original" /> : <div className="aspect-[4/3] animate-pulse rounded-2xl bg-muted" />}
          </Panel>
          <Panel className="p-4 sm:p-5">
            <p className="mb-3 font-mono text-xs uppercase tracking-wider text-muted-foreground">Protected output</p>
            <div ref={outRef} className={phase === 'done' ? '' : 'hidden'} />
            {phase === 'loading' && (
              <div className="relative aspect-[4/3] overflow-hidden rounded-2xl bg-muted" aria-live="polite">
                <div className="scanline absolute inset-x-0 top-0 h-1/6 bg-gradient-to-b from-transparent via-accent/40 to-transparent" />
                <ul className="absolute bottom-4 left-4 right-4 space-y-1 font-mono text-xs" data-testid="list-progress">
                  {progress.slice(-4).map((m, i) => <li key={i} className="text-foreground/80">{m}</li>)}
                </ul>
              </div>
            )}
            {phase === 'error' && (
              <div className="rounded-2xl bg-destructive/10 p-6" role="alert" data-testid="status-error">
                <AlertTriangle className="h-5 w-5 text-destructive" />
                <p className="mt-2 font-medium">Analysis did not finish</p>
                <p className="mt-1 text-sm text-muted-foreground">{error}</p>
                {file && (
                  <button onClick={() => void run(file)} data-testid="button-retry" className="mt-4 inline-flex items-center gap-2 rounded-full border border-input bg-card px-4 py-2 text-sm">
                    <RefreshCw className="h-4 w-4" /> Try again
                  </button>
                )}
              </div>
            )}
          </Panel>
        </div>
      )}

      {result && phase === 'done' && (
        <Panel className="rise mt-6">
          <dl className="grid grid-cols-2 gap-6 sm:grid-cols-5" data-testid="stats-result">
            {[
              ['People found', result.people],
              ['Covered', result.protectedPeople],
              ['Left visible (uncertain)', result.uncertainPeople],
              ['Regions', result.regions.length],
              ['Time', `${Math.round(result.elapsedMs)} ms`],
            ].map(([k, v]) => (
              <div key={k as string}>
                <dt className="text-xs text-muted-foreground">{k}</dt>
                <dd className="font-display mt-1 text-3xl">{v}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-4 font-mono text-xs text-muted-foreground">{result.width} × {result.height}px</p>
          {result.warnings.length > 0 && (
            <ul className="mt-4 space-y-1 rounded-xl bg-secondary/70 p-4 text-sm" data-testid="list-warnings">
              {result.warnings.map((w, i) => <li key={i}>{w}</li>)}
            </ul>
          )}
          {file && (
            <button onClick={() => void run(file)} data-testid="button-rerun" className="mt-5 inline-flex items-center gap-2 rounded-full border border-input px-4 py-2 text-sm hover:bg-secondary">
              <RefreshCw className="h-4 w-4" /> Re-run with current settings
            </button>
          )}
        </Panel>
      )}
    </>
  );
}
