import { useState, type FormEvent } from 'react';
import { FileDown, Globe, Plus, X } from 'lucide-react';
import { PageHeader, Panel } from '@/components/shell';
import { useSettings } from '@/hooks/use-settings';
import { useToast } from '@/hooks/use-toast';
import { downloadSettings } from '@/lib/protection';

function normalize(raw: string): string | null {
  let v = raw.trim().toLowerCase();
  if (!v) return null;
  if (!/^[a-z]+:\/\//.test(v)) v = `https://${v}`;
  try {
    const host = new URL(v).hostname.replace(/^www\./, '');
    return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host) || host === 'localhost' ? host : null;
  } catch {
    return null;
  }
}

export default function Exceptions() {
  const { settings, update } = useSettings();
  const { toast } = useToast();
  const [value, setValue] = useState('');
  const [error, setError] = useState('');

  const add = (e: FormEvent) => {
    e.preventDefault();
    const host = normalize(value);
    if (!host) return setError('Enter a site like example.org');
    if (settings.excludedSites.includes(host)) return setError(`${host} is already on the list`);
    update({ excludedSites: [...settings.excludedSites, host].sort() });
    setValue('');
    setError('');
  };

  return (
    <>
      <PageHeader eyebrow="Website exceptions" title="Sites you already trust.">
        The extension skips scanning on these sites and their subdomains. Keep this list short — everything else stays protected.
      </PageHeader>
      <div className="grid gap-8 lg:grid-cols-[1.3fr_1fr]">
        <Panel>
          <form onSubmit={add} className="flex flex-col gap-3 sm:flex-row" noValidate>
            <label htmlFor="site" className="sr-only">Website</label>
            <div className="relative flex-1">
              <Globe className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <input
                id="site"
                value={value}
                onChange={(e) => { setValue(e.target.value); setError(''); }}
                placeholder="family-photos.example.org"
                data-testid="input-site"
                aria-invalid={!!error}
                aria-describedby="site-error"
                className="w-full rounded-full border border-input bg-background py-3 pl-10 pr-4 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </div>
            <button type="submit" data-testid="button-add-site" className="inline-flex items-center justify-center gap-2 rounded-full bg-primary px-5 py-3 text-sm font-medium text-primary-foreground">
              <Plus className="h-4 w-4" /> Add exception
            </button>
          </form>
          <p id="site-error" role="alert" className="mt-2 min-h-5 text-sm text-destructive" data-testid="text-site-error">{error}</p>

          {settings.excludedSites.length === 0 ? (
            <div className="mt-4 rounded-2xl border border-dashed border-input p-10 text-center" data-testid="empty-exceptions">
              <div className="mx-auto mb-4 grid h-12 w-12 place-items-center rounded-full bg-secondary"><Globe className="h-5 w-5 text-primary" /></div>
              <p className="font-display text-xl">No exceptions yet</p>
              <p className="mt-1 text-sm text-muted-foreground">Every site is scanned. That is the safest place to start.</p>
            </div>
          ) : (
            <ul className="mt-4 divide-y divide-border">
              {settings.excludedSites.map((site) => (
                <li key={site} className="rise flex items-center justify-between py-3" data-testid={`row-site-${site}`}>
                  <span className="font-mono text-sm">{site}</span>
                  <button
                    onClick={() => update({ excludedSites: settings.excludedSites.filter((s) => s !== site) })}
                    aria-label={`Remove ${site}`}
                    data-testid={`button-remove-site-${site}`}
                    className="rounded-full p-2 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel className="self-start bg-secondary/60">
          <h2 className="font-display text-2xl">Carry it over</h2>
          <p className="mt-2 text-sm text-muted-foreground">
            This list is saved in this browser page. The extension has its own storage, so export the settings file and import it from the extension options page.
          </p>
          <button
            onClick={() => { downloadSettings(settings); toast({ title: 'Settings exported' }); }}
            data-testid="button-export-exceptions"
            className="mt-5 inline-flex items-center gap-2 rounded-full bg-primary px-5 py-2.5 text-sm font-medium text-primary-foreground"
          >
            <FileDown className="h-4 w-4" /> Export settings JSON
          </button>
        </Panel>
      </div>
    </>
  );
}
