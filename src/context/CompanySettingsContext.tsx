import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { db } from '../firebase';
import {
  DEFAULT_COMPANY_SETTINGS_PUBLIC,
  type CompanySettingsPublic,
} from '../types/bkta';

interface CompanySettingsContextValue {
  settings: CompanySettingsPublic;
  loading: boolean;
  buildWhatsAppUrl: (message?: string) => string;
  buildTelUrl: () => string;
}

const CompanySettingsContext = createContext<CompanySettingsContextValue>({
  settings: DEFAULT_COMPANY_SETTINGS_PUBLIC,
  loading: false,
  buildWhatsAppUrl: (message?: string) => {
    const base = `https://wa.me/${DEFAULT_COMPANY_SETTINGS_PUBLIC.whatsappRaw}`;
    return message ? `${base}?text=${encodeURIComponent(message)}` : base;
  },
  buildTelUrl: () => `tel:+${DEFAULT_COMPANY_SETTINGS_PUBLIC.whatsappRaw}`,
});

export function normalizeWhatsappDigits(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.startsWith('03') && digits.length === 11) {
    return `92${digits.slice(1)}`;
  }
  if (digits.startsWith('923') && digits.length === 12) {
    return digits;
  }
  return digits || DEFAULT_COMPANY_SETTINGS_PUBLIC.whatsappRaw;
}

export function CompanySettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<CompanySettingsPublic>(
    DEFAULT_COMPANY_SETTINGS_PUBLIC
  );
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const ref = doc(db, 'company_settings', 'public');
    const unsub = onSnapshot(
      ref,
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as Partial<CompanySettingsPublic>;
          setSettings({
            ...DEFAULT_COMPANY_SETTINGS_PUBLIC,
            ...data,
            whatsappRaw: normalizeWhatsappDigits(
              data.whatsappRaw || data.phoneDisplay || DEFAULT_COMPANY_SETTINGS_PUBLIC.whatsappRaw
            ),
          });
        } else {
          setSettings(DEFAULT_COMPANY_SETTINGS_PUBLIC);
        }
        setLoading(false);
      },
      () => {
        setSettings(DEFAULT_COMPANY_SETTINGS_PUBLIC);
        setLoading(false);
      }
    );
    return () => unsub();
  }, []);

  function buildWhatsAppUrl(message?: string): string {
    const digits = normalizeWhatsappDigits(settings.whatsappRaw || settings.phoneDisplay);
    const base = `https://wa.me/${digits}`;
    return message ? `${base}?text=${encodeURIComponent(message)}` : base;
  }

  function buildTelUrl(): string {
    const digits = normalizeWhatsappDigits(settings.whatsappRaw || settings.phoneDisplay);
    return `tel:+${digits}`;
  }

  return (
    <CompanySettingsContext.Provider
      value={{
        settings,
        loading,
        buildWhatsAppUrl,
        buildTelUrl,
      }}
    >
      {children}
    </CompanySettingsContext.Provider>
  );
}

export function useCompanySettings(): CompanySettingsContextValue {
  return useContext(CompanySettingsContext);
}
