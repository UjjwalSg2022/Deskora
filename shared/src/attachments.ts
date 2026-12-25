export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_FILES = 5;
/** A file that was not sent with a ticket or message by then is deleted. */
export const UNSENT_FILE_HOURS = 24;

/** What may be uploaded, with the endings that belong to it. The server checks the content. */
export const FILE_TYPES = {
  'image/png': ['png'],
  'image/jpeg': ['jpg', 'jpeg'],
  'image/webp': ['webp'],
  'image/gif': ['gif'],
  'application/pdf': ['pdf'],
  'text/plain': ['txt'],
  'text/csv': ['csv'],
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['docx'],
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['xlsx'],
} as const;
export type FileType = keyof typeof FILE_TYPES;

/** For `<input accept>`, such as ".png,.jpg". */
export const FILE_ENDINGS = Object.values(FILE_TYPES)
  .flat()
  .map((ending) => `.${ending}`);

export interface Attachment {
  id: string;
  fileName: string;
  mimeType: FileType;
  sizeBytes: number;
}

/** The address works for a few minutes and always downloads the file. */
export interface DownloadLink {
  url: string;
  expiresAt: string;
}
