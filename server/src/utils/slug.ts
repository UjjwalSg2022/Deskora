/**
 * The readable part of an address, such as "reset-your-password". Letters of every language
 * stay, so that a title in Hindi does not lose all of its letters. Accents are dropped.
 */
export function toSlug(text: string, { fallback, max = 80 }: { fallback: string; max?: number }) {
  const slug = text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f'’]/g, '')
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, '-')
    .slice(0, max)
    .replace(/^-+|-+$/g, '');
  return slug || fallback;
}
