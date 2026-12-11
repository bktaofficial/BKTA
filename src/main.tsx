import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  const updateSW = registerSW({
    immediate: true,
    onNeedRefresh() {
      void updateSW(true);
    },
  });
}

declare global {
  interface Window {
    gm_authFailure?: () => void;
    __gmpQuotaWarned?: boolean;
  }
}

if (typeof window !== 'undefined') {
  window.gm_authFailure = () => {
    window.dispatchEvent(
      new CustomEvent('gmp-quota-exceeded', {
        detail: 'Google Maps authentication or billing limit check required.',
      })
    );
  };

  const originalConsoleError = console.error.bind(console);
  console.error = (...args: unknown[]) => {
    const joined = args.map((a) => String(a ?? '')).join(' ');
    if (
      !window.__gmpQuotaWarned &&
      /OverQuotaMapError|QuotaExceededError|BillingNotEnabledMapError/i.test(joined)
    ) {
      window.__gmpQuotaWarned = true;
      window.dispatchEvent(
        new CustomEvent('gmp-quota-exceeded', {
          detail: 'Google Maps usage limit reached or billing verification needed.',
        })
      );
    }
    originalConsoleError(...args);
  };
}

createRoot(document.getElementById('root')!).render(<App />);
