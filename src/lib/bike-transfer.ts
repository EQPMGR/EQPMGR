// Bike transfer codes (migration 029). Server only: used by the transfer actions.
import { createHash, randomInt } from 'node:crypto';

// No 0/O, 1/I/L: easy to read out loud and type.
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const TRANSFER_DAYS = 7;
/** Failed code lookups allowed per account per hour (stops guessing). */
export const MAX_FAILED_TRIES_PER_HOUR = 10;

/** A new code like "K7QF-9XMB" (31^8 ≈ 850 billion possibilities). */
export function newTransferCode(): string {
  let s = '';
  for (let i = 0; i < 8; i++) s += ALPHABET[randomInt(ALPHABET.length)];
  return `${s.slice(0, 4)}-${s.slice(4)}`;
}

/** What the buyer typed, tidied: capitals, no spaces or dashes. */
export function cleanTransferCode(input: string): string {
  return (input || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function hashTransferCode(input: string): string {
  return createHash('sha256').update(cleanTransferCode(input)).digest('hex');
}

/** Plain words for transfer_bike()'s errors. */
export function transferErrorText(message: string): string {
  if (/TRANSFER_USED/.test(message)) return 'This code has already been used.';
  if (/TRANSFER_CANCELLED/.test(message)) return 'The seller cancelled this code. Ask them for a new one.';
  if (/TRANSFER_EXPIRED/.test(message)) return 'This code has expired. Ask the seller for a new one.';
  if (/TRANSFER_SELF/.test(message)) return 'This is already your bike.';
  if (/TRANSFER_NOT_OWNER/.test(message)) return 'The seller no longer owns this bike.';
  if (/TRANSFER_OPEN_WORK_ORDER/.test(message)) return 'This bike has a shop job still open. The seller needs it closed or cancelled first.';
  if (/TRANSFER_NOT_FOUND/.test(message)) return "We couldn't find that code. Check it and try again.";
  return "Couldn't transfer the bike. Please try again.";
}
