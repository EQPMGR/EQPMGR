'use client';

// Last-resort error screen when the whole app fails to load (it replaces the root
// layout, so it brings its own <html>). The crash is logged (Admin → Problems).
import { useEffect } from 'react';
import { reportProblem } from '@/lib/report-problem';

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    reportProblem('crash', error.message || 'App failed to load', [error.digest ? `digest ${error.digest}` : '', error.stack ?? ''].filter(Boolean).join('\n'));
  }, [error]);

  return (
    <html lang="en">
      <body style={{ fontFamily: 'system-ui, sans-serif', display: 'flex', minHeight: '100vh', alignItems: 'center', justifyContent: 'center', margin: 0, padding: 24 }}>
        <div style={{ maxWidth: 420, textAlign: 'center' }}>
          <h1 style={{ fontSize: 24, marginBottom: 12 }}>Something went wrong</h1>
          <p style={{ color: '#555', marginBottom: 20 }}>EQPMGR hit a problem loading. We've been told about it automatically.</p>
          <button onClick={() => reset()} style={{ padding: '10px 18px', borderRadius: 6, border: 0, background: '#e07b39', color: '#fff', cursor: 'pointer' }}>Try again</button>
        </div>
      </body>
    </html>
  );
}
