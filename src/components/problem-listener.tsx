'use client';

// Logs script errors the app didn't catch (Admin → Problems). Noise from
// browser extensions and harmless browser warnings is skipped.
import { useEffect } from 'react';
import { reportProblem } from '@/lib/report-problem';

const IGNORE = /ResizeObserver loop|^Script error\.?$|chrome-extension:|moz-extension:|safari-extension:|AbortError|The user aborted a request/i;

export function ProblemListener() {
  useEffect(() => {
    const onError = (e: ErrorEvent) => {
      const msg = e.message || String(e.error ?? '');
      const stack = e.error instanceof Error ? e.error.stack ?? '' : `${e.filename}:${e.lineno}`;
      if (!msg || IGNORE.test(msg) || IGNORE.test(stack)) return;
      reportProblem('script_error', msg, stack);
    };
    const onRejection = (e: PromiseRejectionEvent) => {
      const r = e.reason;
      const msg = r instanceof Error ? r.message : typeof r === 'string' ? r : '';
      const stack = r instanceof Error ? r.stack ?? '' : '';
      if (!msg || IGNORE.test(msg) || IGNORE.test(stack)) return;
      reportProblem('script_error', msg, stack);
    };
    window.addEventListener('error', onError);
    window.addEventListener('unhandledrejection', onRejection);
    return () => {
      window.removeEventListener('error', onError);
      window.removeEventListener('unhandledrejection', onRejection);
    };
  }, []);
  return null;
}
