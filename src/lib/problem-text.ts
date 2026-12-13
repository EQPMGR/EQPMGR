// Shared by the problem log's reporter, endpoint and admin page.

/** A page path without its query, with ids replaced, so the same page groups together ("/equipment/:id/drivetrain"). */
export function tidyPage(page: string | null | undefined): string | null {
  if (!page) return null;
  const path = page.split(/[?#]/)[0];
  return path.replace(/\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?=\/|$)/gi, '/:id').replace(/\/\d{3,}(?=\/|$)/g, '/:id').slice(0, 200) || '/';
}

/** The same message with ids and numbers taken out, for grouping ("Ride 12345 not found" and "Ride 678 not found"). */
export function messageKey(message: string): string {
  return message.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '…').replace(/\d+/g, '#').trim().slice(0, 200);
}
