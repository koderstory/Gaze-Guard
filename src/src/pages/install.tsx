import { FileDown } from 'lucide-react';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion';
import { DownloadExtensionButton, PageHeader, Panel } from '@/components/shell';
import { useSettings } from '@/hooks/use-settings';
import { downloadSettings } from '@/lib/protection';

const STEPS = [
  ['Download the ZIP', 'Save gaze-guard-extension.zip from this page.'],
  ['Unzip it', 'Extract it to a folder you will keep, for example Documents/gaze-guard. Chrome loads from this folder, so do not delete it.'],
  ['Open chrome://extensions', 'Type chrome://extensions in the address bar. Browsers block links to it, so it has to be typed or pasted.'],
  ['Turn on Developer mode', 'Use the toggle in the top-right corner of the extensions page.'],
  ['Load unpacked', 'Click Load unpacked and choose the unzipped folder (the one containing manifest.json).'],
  ['Import your settings', 'Optional: open the extension options and import the settings JSON exported from this site.'],
];

const FAQ = [
  ['Is it on the Chrome Web Store?', 'No. This is an unpacked developer build you install yourself. Chrome may show a notice about developer mode extensions on startup; that is expected.'],
  ['Does this website protect my other tabs?', 'No. This site is a companion for settings, testing and installation. Only the installed extension acts on web pages, and the two are not connected — settings move between them by file.'],
  ['What does "female-appearing" mean here?', 'A visual estimate from the model, not a statement about anyone\'s gender identity. No age is inferred. People the model is unsure about stay visible.'],
  ['Why is some background blurred too?', 'The model locates heads and bodies with rectangles, not exact outlines. Margins around a person can be covered along with them, and all clothing on a selected body is covered.'],
  ['What is not covered yet?', 'Playing video, animated frames, and canvas-drawn or DRM-protected media. Video thumbnails and still images are covered. People facing away or without a visible head may not be classified.'],
  ['Is anything uploaded?', 'No. Detection runs on your device.'],
];

export default function Install() {
  const { settings } = useSettings();
  return (
    <>
      <PageHeader eyebrow="Install & help" title="Six steps, about two minutes.">
        Gaze Guard is installed as an unpacked extension in Chrome or another Chromium browser.
      </PageHeader>
      <div className="grid gap-8 lg:grid-cols-[1.4fr_1fr]">
        <Panel>
          <ol className="relative space-y-7 before:absolute before:bottom-2 before:left-[15px] before:top-2 before:w-px before:bg-border">
            {STEPS.map(([t, d], i) => (
              <li key={t} className="relative flex gap-5" data-testid={`step-install-${i + 1}`}>
                <span className="z-10 grid h-8 w-8 shrink-0 place-items-center rounded-full bg-primary font-mono text-xs text-primary-foreground">{i + 1}</span>
                <div>
                  <h3 className="font-medium">{t}</h3>
                  <p className="mt-1 text-sm text-muted-foreground">{d}</p>
                  {i === 0 && (
                    <DownloadExtensionButton
                      testId="button-download-install"
                      wrapperClassName="mt-3"
                      className="inline-flex items-center gap-2 rounded-full bg-accent px-5 py-2.5 text-sm font-medium text-accent-foreground transition-transform hover:-translate-y-0.5"
                    />
                  )}
                  {i === 2 && <code className="mt-2 inline-block rounded-md bg-secondary px-2 py-1 font-mono text-sm" data-testid="text-chrome-url">chrome://extensions</code>}
                  {i === 5 && (
                    <button onClick={() => downloadSettings(settings)} data-testid="button-export-install" className="mt-3 inline-flex items-center gap-2 rounded-full border border-input px-4 py-2 text-sm hover:bg-secondary">
                      <FileDown className="h-4 w-4" /> Export settings JSON
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ol>
        </Panel>
        <Panel className="self-start">
          <h2 className="font-display text-2xl">Questions</h2>
          <Accordion type="single" collapsible className="mt-2">
            {FAQ.map(([q, a], i) => (
              <AccordionItem key={q} value={`q${i}`}>
                <AccordionTrigger data-testid={`button-faq-${i}`} className="text-left">{q}</AccordionTrigger>
                <AccordionContent className="text-muted-foreground">{a}</AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        </Panel>
      </div>
    </>
  );
}
