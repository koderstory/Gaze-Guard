import { useState, type ReactNode } from 'react';
import { Link, useLocation } from 'wouter';
import { BookOpen, Download, FlaskConical, Globe, LayoutPanelTop, Loader2, Menu, SlidersHorizontal, X } from 'lucide-react';
import { useSettings } from '@/hooks/use-settings';
import { cn } from '@/lib/utils';

export const ZIP_URL = `${import.meta.env.BASE_URL}downloads/gaze-guard-extension.zip`;

export function DownloadExtensionButton({
  className,
  wrapperClassName,
  iconClassName = 'h-4 w-4',
  testId,
}: {
  className?: string;
  wrapperClassName?: string;
  iconClassName?: string;
  testId: string;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleDownload() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(ZIP_URL, { credentials: 'same-origin' });
      const contentType = response.headers.get('content-type') || '';
      if (!response.ok || contentType.includes('text/html')) {
        throw new Error('Could not fetch the ZIP archive.');
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = 'gaze-guard-extension.zip';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch {
      setError('Download failed in this embedded preview. Open the preview in a new browser tab and try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={cn('inline-flex flex-col items-start gap-2', wrapperClassName)}>
      <button
        type="button"
        onClick={() => void handleDownload()}
        disabled={busy}
        data-testid={testId}
        className={cn('cursor-pointer disabled:opacity-70', className)}
      >
        {busy ? <Loader2 className={cn(iconClassName, 'animate-spin')} /> : <Download className={iconClassName} />}
        {busy ? 'Preparing ZIP…' : 'Download extension ZIP'}
      </button>
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

const NAV = [
  { href: '/', label: 'Overview', icon: LayoutPanelTop, id: 'overview' },
  { href: '/settings', label: 'Protection settings', icon: SlidersHorizontal, id: 'settings' },
  { href: '/exceptions', label: 'Website exceptions', icon: Globe, id: 'exceptions' },
  { href: '/lab', label: 'Image test lab', icon: FlaskConical, id: 'lab' },
  { href: '/install', label: 'Install & help', icon: BookOpen, id: 'install' },
];

export function Mark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <circle cx="16" cy="9" r="5" fill="currentColor" />
      <path d="M7 30c0-9 4-15 9-15s9 6 9 15z" fill="currentColor" opacity=".35" />
      <path d="M5 19h22M5 23h22M5 27h22" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" opacity=".9" />
    </svg>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  const [open, setOpen] = useState(false);
  const { settings } = useSettings();

  const nav = (
    <nav className="flex flex-col gap-1" aria-label="Main">
      {NAV.map(({ href, label, icon: Icon, id }) => {
        const active = location === href;
        return (
          <Link
            key={href}
            href={href}
            onClick={() => setOpen(false)}
            data-testid={`link-nav-${id}`}
            aria-current={active ? 'page' : undefined}
            className={cn(
              'group flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring',
              active ? 'bg-sidebar-accent text-sidebar-accent-foreground' : 'text-sidebar-foreground/70 hover:text-sidebar-foreground hover:bg-sidebar-accent/50',
            )}
          >
            <Icon className={cn('h-4 w-4 transition-transform group-hover:translate-x-0.5', active && 'text-sidebar-primary')} />
            {label}
            {active && <span className="ml-auto h-1.5 w-1.5 rounded-full bg-sidebar-primary" />}
          </Link>
        );
      })}
    </nav>
  );

  const side = (
    <div className="flex h-full flex-col gap-8 p-5">
      <Link href="/" className="flex items-center gap-3" data-testid="link-home" onClick={() => setOpen(false)}>
        <span className="grid h-10 w-10 place-items-center rounded-xl bg-sidebar-primary text-sidebar-primary-foreground">
          <Mark className="h-6 w-6" />
        </span>
        <span>
          <span className="font-display block text-xl leading-none">Gaze Guard</span>
          <span className="text-[11px] uppercase tracking-[0.18em] text-sidebar-foreground/50">companion</span>
        </span>
      </Link>
      {nav}
      <div className="mt-auto space-y-3 rounded-2xl border border-sidebar-border p-4 text-xs text-sidebar-foreground/70">
        <div className="flex items-center gap-2 font-mono uppercase tracking-wider">
          <span className={cn('h-2 w-2 rounded-full', settings.enabled ? 'bg-sidebar-primary breathe' : 'bg-sidebar-foreground/30')} />
          <span data-testid="status-local-settings">Local settings: {settings.enabled ? 'on' : 'off'}</span>
        </div>
        <p>These settings live in this browser page only. Export them to import into the installed extension.</p>
        <DownloadExtensionButton
          testId="button-download-sidebar"
          wrapperClassName="flex w-full"
          iconClassName="h-3.5 w-3.5"
          className="flex w-full items-center justify-center gap-2 rounded-lg bg-sidebar-primary px-3 py-2 font-medium text-sidebar-primary-foreground transition-transform hover:-translate-y-0.5"
        />
      </div>
    </div>
  );

  return (
    <div className="min-h-[100dvh] lg:grid lg:grid-cols-[272px_1fr]">
      <aside className="sticky top-0 hidden h-[100dvh] bg-sidebar text-sidebar-foreground lg:block">{side}</aside>
      <header className="sticky top-0 z-40 flex items-center justify-between bg-sidebar px-4 py-3 text-sidebar-foreground lg:hidden">
        <Link href="/" className="flex items-center gap-2" data-testid="link-home-mobile">
          <Mark className="h-6 w-6 text-sidebar-primary" />
          <span className="font-display text-lg">Gaze Guard</span>
        </Link>
        <button
          onClick={() => setOpen(true)}
          aria-label="Open navigation"
          data-testid="button-open-nav"
          className="rounded-lg p-2 hover:bg-sidebar-accent"
        >
          <Menu className="h-5 w-5" />
        </button>
      </header>
      {open && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true">
          <div className="absolute inset-0 bg-foreground/40" onClick={() => setOpen(false)} />
          <div className="rise absolute inset-y-0 left-0 w-[86%] max-w-xs bg-sidebar text-sidebar-foreground">
            <button
              onClick={() => setOpen(false)}
              aria-label="Close navigation"
              data-testid="button-close-nav"
              className="absolute right-3 top-4 rounded-lg p-2 hover:bg-sidebar-accent"
            >
              <X className="h-5 w-5" />
            </button>
            {side}
          </div>
        </div>
      )}
      <main className="min-w-0 px-4 py-8 sm:px-8 lg:px-14 lg:py-12">
        <div className="mx-auto max-w-6xl">{children}</div>
      </main>
    </div>
  );
}

export function PageHeader({ eyebrow, title, children }: { eyebrow: string; title: ReactNode; children?: ReactNode }) {
  return (
    <header className="rise mb-10 max-w-3xl">
      <p className="mb-3 font-mono text-xs uppercase tracking-[0.2em] text-primary/70">{eyebrow}</p>
      <h1 className="font-display text-4xl leading-[1.05] sm:text-5xl">{title}</h1>
      {children && <div className="mt-4 text-base leading-relaxed text-muted-foreground">{children}</div>}
    </header>
  );
}

export function Panel({ children, className }: { children: ReactNode; className?: string }) {
  return <section className={cn('rounded-3xl border border-card-border bg-card p-6 sm:p-8', className)}>{children}</section>;
}
