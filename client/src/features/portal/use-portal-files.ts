import type { Attachment } from '@deskora/shared';
import { useCallback, useState } from 'react';
import { portalApi } from './portal-api';

/** The files of a form that is not sent yet. Spread `picker` on <FilePicker>. */
export function usePortalFiles() {
  const [files, setFiles] = useState<Attachment[]>([]);
  const [uploading, setUploading] = useState(false);
  const [upload] = portalApi.useUploadFileMutation();
  const [discard] = portalApi.useDiscardFileMutation();
  const clear = useCallback(() => setFiles([]), []);
  return {
    files,
    uploading,
    clear,
    picker: {
      files,
      onAdd: (file: Attachment) => setFiles((before) => [...before, file]),
      onRemove: ({ id }: Attachment) => setFiles((before) => before.filter((f) => f.id !== id)),
      upload: (file: File) => upload(file).unwrap(),
      discard: (id: string) => discard(id).unwrap(),
      onBusy: setUploading,
    },
  };
}
