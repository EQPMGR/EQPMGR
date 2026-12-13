'use client';

// Shown when a page crashes, instead of a blank screen. The crash is logged (Admin → Problems).
import { useEffect } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { reportProblem } from '@/lib/report-problem';

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    reportProblem('crash', error.message || 'Page crashed', [error.digest ? `digest ${error.digest}` : '', error.stack ?? ''].filter(Boolean).join('\n'));
  }, [error]);

  return (
    <main className="min-h-[60vh] flex items-center justify-center p-6">
      <div className="max-w-md text-center space-y-4">
        <h1 className="text-2xl font-semibold">Something went wrong</h1>
        <p className="text-muted-foreground">This page hit a problem. We've been told about it automatically. You can try again, or go back to your dashboard.</p>
        <div className="flex gap-3 justify-center">
          <Button onClick={() => reset()}>Try again</Button>
          <Button variant="outline" asChild><Link href="/dashboard">Go to dashboard</Link></Button>
        </div>
      </div>
    </main>
  );
}
