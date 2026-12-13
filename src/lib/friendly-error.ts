// Turns error text into something a rider can act on. The original text still
// reaches the problem log (pass the error as `errorDetail` on the toast), so we
// can fix the cause; the rider never sees database or code messages.

/** The raw text of an error, string or Error-like. */
export function errorText(err: unknown): string {
  if (err == null) return '';
  if (typeof err === 'string') return err;
  if (typeof err === 'object' && 'message' in (err as any)) return String((err as any).message ?? '');
  return String(err);
}

const RULES: [RegExp, string | null][] = [
  [/failed to fetch|fetch failed|networkerror|network request failed|^load failed|err_internet|econnrefused|enotfound/i, "Couldn't reach EQPMGR. Check your internet connection and try again."],
  [/timed? ?out|timeout|\baborted\b/i, 'That took too long. Please try again.'],
  [/\bjwt\b|session (has )?expired|refresh token|must be (signed|logged) in|not authenticated/i, 'Your sign-in has ended. Please sign in again.'],
  [/row-level security|permission denied/i, "You don't have permission to change that."],
  // Next.js hides server errors in production behind this text: show the fallback.
  [/server components render|specific message is omitted|\bdigest\b/i, null],
  [/duplicate key|violates|constraint|relation "|column |pgrst|syntax error|invalid input syntax|typeerror|referenceerror|cannot read prop|is not a function|undefined|unexpected token|\bjson\b|\bnull\b|\[object /i, null],
];

/**
 * A plain-language message for a red error toast. Messages that are already
 * friendly (most of our server actions write their own) are kept; technical
 * ones become `fallback`.
 */
export function friendlyError(err: unknown, fallback = 'Something went wrong. Please try again.'): string {
  const m = errorText(err).trim();
  if (!m) return fallback;
  for (const [re, text] of RULES) if (re.test(m)) return text ?? fallback;
  return m.length > 220 ? fallback : m;
}

/**
 * Sign-in and sign-up mistakes (wrong password, unconfirmed email...) in plain
 * words, or null when it's not one of those. These are not app problems, so
 * they aren't logged.
 */
export function authMistakeText(err: unknown): string | null {
  const code = typeof err === 'object' && err ? String((err as any).code ?? '') : '';
  const m = `${code} ${errorText(err)}`;
  if (/invalid_credentials|invalid login credentials/i.test(m)) return "That email and password don't match. Check them and try again.";
  if (/email_not_confirmed|email not confirmed/i.test(m)) return 'Please confirm your email first: check your inbox for the link we sent.';
  if (/user_already_exists|already registered/i.test(m)) return 'An account with this email already exists. Try signing in instead.';
  if (/weak_password|password should be/i.test(m)) return 'That password is too short or too simple. Please choose a stronger one.';
  if (/same_password|different from the old/i.test(m)) return 'Your new password must be different from the old one.';
  if (/rate.?limit|too many requests/i.test(m)) return 'Too many tries. Please wait a few minutes and try again.';
  return null;
}
