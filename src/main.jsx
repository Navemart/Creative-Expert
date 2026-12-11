import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { ClerkProvider } from '@clerk/clerk-react';
import * as Sentry from '@sentry/react';
import './lib/apiAuth.js'; // adds the Clerk token to /api/ requests (server trusts only the token)
import App from './App.jsx';
import { DialogProvider } from './components/Dialog.jsx';
import './index.css';

if (import.meta.env.VITE_SENTRY_DSN) {
  Sentry.init({
    dsn: import.meta.env.VITE_SENTRY_DSN,
    environment: import.meta.env.MODE,
    integrations: [Sentry.browserTracingIntegration()],
    tracesSampleRate: 0.2,
    replaysOnErrorSampleRate: 1.0,
  });
}

// Visible viewport (shrinks when the iOS keyboard opens) — used by the mobile form-window CSS.
const vv = window.visualViewport;
if (vv) {
  const setVV = () => {
    const st = document.documentElement.style;
    st.setProperty('--vv-h', `${vv.height}px`);
    st.setProperty('--vv-top', `${vv.offsetTop}px`);
  };
  setVV();
  vv.addEventListener('resize', setVV);
  vv.addEventListener('scroll', setVV);
}

const PUBLISHABLE_KEY = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY;

if (!PUBLISHABLE_KEY) {
  throw new Error('Missing VITE_CLERK_PUBLISHABLE_KEY in .env');
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ClerkProvider publishableKey={PUBLISHABLE_KEY} localization={{ userButton: { action__manageAccount: 'עדכון פרטים אישיים' } }}>
      <BrowserRouter>
        <DialogProvider>
          <App />
        </DialogProvider>
      </BrowserRouter>
    </ClerkProvider>
  </React.StrictMode>
);
