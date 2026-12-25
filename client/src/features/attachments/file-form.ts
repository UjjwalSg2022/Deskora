import { FILE_ENDINGS, MAX_FILE_BYTES } from '@deskora/shared';

export function fileForm(file: File): FormData {
  const form = new FormData();
  form.append('file', file);
  return form;
}

/** Null if the file looks fine. The server checks again, and also looks inside. */
export function problemWith({ name, size }: Pick<File, 'name' | 'size'>): string | null {
  const isKnown = FILE_ENDINGS.some((ending) => name.toLowerCase().endsWith(ending));
  if (!isKnown) return `${name}: this kind of file is not allowed.`;
  if (size > MAX_FILE_BYTES) return `${name} is larger than 10 MB.`;
  if (size === 0) return `${name} is empty.`;
  return null;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kilobytes = bytes / 1024;
  if (kilobytes < 1024) return `${Math.round(kilobytes)} KB`;
  return `${(kilobytes / 1024).toFixed(1)} MB`;
}
