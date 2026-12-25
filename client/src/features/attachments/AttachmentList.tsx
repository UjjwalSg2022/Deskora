import type { Attachment, DownloadLink } from '@deskora/shared';
import { Download, FileText, Image, LoaderCircle } from 'lucide-react';
import { useState } from 'react';
import { useToast } from '../../hooks/use-toast';
import { formatBytes } from './file-form';
import { startDownload } from './start-download';

/** Staff and customers ask for links at different addresses. */
export type GetLink = (attachmentId: string) => Promise<DownloadLink>;

/** The files of a message or a description. Each click asks for a link that soon ends. */
export function AttachmentList({ files, getLink }: { files: Attachment[]; getLink: GetLink }) {
  const [loading, setLoading] = useState<string | null>(null);
  const toast = useToast();
  if (files.length === 0) return null;

  const download = async ({ id, fileName }: Attachment) => {
    setLoading(id);
    try {
      const { url } = await getLink(id);
      startDownload(url, fileName);
    } catch (error) {
      toast.error(error);
    } finally {
      setLoading(null);
    }
  };

  return (
    <ul aria-label="Attached files" className="mt-3 flex flex-wrap gap-2">
      {files.map((file) => {
        const { id, fileName, mimeType, sizeBytes } = file;
        const Icon = mimeType.startsWith('image/') ? Image : FileText;
        return (
          <li key={id} className="max-w-full">
            <button
              type="button"
              aria-label={`Download ${fileName}, ${formatBytes(sizeBytes)}`}
              disabled={loading === id}
              onClick={() => void download(file)}
              className="border-line bg-surface hover:bg-canvas rounded-control flex max-w-full cursor-pointer items-center gap-2 border px-2.5 py-1.5 text-left"
            >
              <Icon aria-hidden className="text-ink-muted size-4 shrink-0" />
              <span className="truncate">{fileName}</span>
              <span className="text-ink-muted shrink-0 text-xs">{formatBytes(sizeBytes)}</span>
              {loading === id ? (
                <LoaderCircle aria-hidden className="size-3.5 shrink-0 animate-spin" />
              ) : (
                <Download aria-hidden className="text-ink-muted size-3.5 shrink-0" />
              )}
            </button>
          </li>
        );
      })}
    </ul>
  );
}
