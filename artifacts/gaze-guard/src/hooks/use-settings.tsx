import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import { DEFAULT_SETTINGS, readSettings, saveSettings, type ProtectionSettings } from '@/lib/protection';

interface Ctx {
  settings: ProtectionSettings;
  update: (patch: Partial<ProtectionSettings>) => void;
  reset: () => void;
}

const SettingsContext = createContext<Ctx | null>(null);

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<ProtectionSettings>(() => {
    try {
      return readSettings();
    } catch {
      return DEFAULT_SETTINGS;
    }
  });

  const update = useCallback((patch: Partial<ProtectionSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      saveSettings(next);
      return next;
    });
  }, []);

  const reset = useCallback(() => {
    const next = { ...DEFAULT_SETTINGS, excludedSites: [...DEFAULT_SETTINGS.excludedSites] };
    saveSettings(next);
    setSettings(next);
  }, []);

  return <SettingsContext.Provider value={{ settings, update, reset }}>{children}</SettingsContext.Provider>;
}

export function useSettings() {
  const ctx = useContext(SettingsContext);
  if (!ctx) throw new Error('useSettings must be used inside SettingsProvider');
  return ctx;
}
