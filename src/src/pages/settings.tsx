import { FileDown, RotateCcw } from 'lucide-react';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';
import { PageHeader, Panel } from '@/components/shell';
import { VeilPreview } from '@/components/veil-preview';
import { useSettings } from '@/hooks/use-settings';
import { useToast } from '@/hooks/use-toast';
import { downloadSettings } from '@/lib/protection';
import { cn } from '@/lib/utils';

function Row({ id, title, desc, checked, onChange }: { id: string; title: string; desc: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-start justify-between gap-6 py-5">
      <label htmlFor={id} className="cursor-pointer">
        <span className="block font-medium">{title}</span>
        <span className="mt-1 block text-sm text-muted-foreground">{desc}</span>
      </label>
      <Switch id={id} checked={checked} onCheckedChange={onChange} data-testid={`switch-${id}`} />
    </div>
  );
}

export default function SettingsPage() {
  const { settings, update, reset } = useSettings();
  const { toast } = useToast();

  return (
    <>
      <PageHeader eyebrow="Protection settings" title="Shape the veil to your comfort.">
        Changes save automatically to this browser. To use them in the installed extension, export the file and import it from the extension's options page.
      </PageHeader>
      <div className="grid gap-8 lg:grid-cols-[1.2fr_1fr]">
        <div className="space-y-6">
          <Panel>
            <Row id="enabled" title="Protection on" desc="Controls the demo here and the exported file." checked={settings.enabled} onChange={(v) => update({ enabled: v })} />
            <div className="border-t border-border pt-5">
              <span className="font-medium">Cover style</span>
              <div className="mt-3 grid grid-cols-2 gap-3" role="radiogroup" aria-label="Cover style">
                {(['blur', 'solid'] as const).map((s) => (
                  <button
                    key={s}
                    role="radio"
                    aria-checked={settings.style === s}
                    onClick={() => update({ style: s })}
                    data-testid={`button-style-${s}`}
                    className={cn('rounded-2xl border p-4 text-left transition-all', settings.style === s ? 'border-primary bg-primary/5 ring-1 ring-primary' : 'border-input hover:bg-secondary/60')}
                  >
                    <span className={cn('mb-3 block h-10 rounded-lg', s === 'solid' ? 'bg-primary' : 'bg-[repeating-linear-gradient(90deg,hsl(var(--accent)/.5),hsl(var(--primary)/.35)_12px)] blur-[3px]')} />
                    <span className="font-medium capitalize">{s}</span>
                    <span className="block text-xs text-muted-foreground">{s === 'blur' ? 'Soft, keeps page colors' : 'Flat ink fill, nothing shows through'}</span>
                  </button>
                ))}
              </div>
            </div>
            <div className={cn('mt-6 border-t border-border pt-5 transition-opacity', settings.style === 'solid' && 'opacity-50')}>
              <div className="flex items-baseline justify-between">
                <label className="font-medium" id="blur-label">Blur strength</label>
                <span className="font-mono text-sm" data-testid="text-blur-value">{settings.blurStrength}px</span>
              </div>
              <Slider aria-labelledby="blur-label" className="mt-4" min={12} max={64} step={1} value={[settings.blurStrength]} onValueChange={([v]) => update({ blurStrength: v })} disabled={settings.style === 'solid'} data-testid="slider-blur" />
              <div className="mt-2 flex justify-between font-mono text-[11px] text-muted-foreground"><span>12 lighter</span><span>default 32</span><span>64 heavier</span></div>
            </div>
            <div className="mt-6 border-t border-border pt-5">
              <div className="flex items-baseline justify-between">
                <label className="font-medium" id="conf-label">Confidence threshold</label>
                <span className="font-mono text-sm" data-testid="text-confidence-value">{settings.confidence.toFixed(2)}</span>
              </div>
              <Slider aria-labelledby="conf-label" className="mt-4" min={0.5} max={0.95} step={0.01} value={[settings.confidence]} onValueChange={([v]) => update({ confidence: Math.round(v * 100) / 100 })} data-testid="slider-confidence" />
              <div className="mt-2 flex justify-between font-mono text-[11px] text-muted-foreground"><span>0.50 more covered</span><span>default 0.65</span><span>0.95 more missed</span></div>
              <p className="mt-3 rounded-xl bg-secondary/70 p-3 text-sm text-secondary-foreground">
                Higher values mean fewer matches and more misses. Lower values cover more people, including some who are not female-appearing. People below the threshold stay visible.
              </p>
            </div>
          </Panel>
          <Panel className="divide-y divide-border py-2 sm:py-2">
            <Row id="hide-scanning" title="Hide images while scanning" desc="Images stay covered until the check finishes, so nothing flashes past." checked={settings.hideWhileScanning} onChange={(v) => update({ hideWhileScanning: v })} />
            <Row id="block-error" title="Cover images that fail to scan" desc="If the model cannot read an image, keep it covered rather than showing it." checked={settings.blockOnError} onChange={(v) => update({ blockOnError: v })} />
          </Panel>
          <div className="flex flex-wrap gap-3">
            <button
              onClick={() => { downloadSettings(settings); toast({ title: 'Settings exported', description: 'Import the JSON file from the extension options page.' }); }}
              data-testid="button-export-settings"
              className="inline-flex items-center gap-2 rounded-full bg-primary px-5 py-2.5 text-sm font-medium text-primary-foreground transition-transform hover:-translate-y-0.5"
            >
              <FileDown className="h-4 w-4" /> Export settings JSON
            </button>
            <button
              onClick={() => { reset(); toast({ title: 'Defaults restored' }); }}
              data-testid="button-reset-settings"
              className="inline-flex items-center gap-2 rounded-full border border-input px-5 py-2.5 text-sm font-medium hover:bg-secondary"
            >
              <RotateCcw className="h-4 w-4" /> Restore defaults
            </button>
          </div>
        </div>
        <div className="lg:sticky lg:top-12 lg:self-start">
          <VeilPreview />
        </div>
      </div>
    </>
  );
}
