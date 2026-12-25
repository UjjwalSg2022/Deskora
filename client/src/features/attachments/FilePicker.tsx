import { FILE_ENDINGS, MAX_FILES, type Attachment } from '@deskora/shared';
import { LoaderCircle, Paperclip, X } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { Button } from '../../components/ui/Button';
import { messageOf } from '../../services/api-error';
import { formatBytes, problemWith } from './file-form';

interface FilePickerProps {
  files: Attachment[];
  onAdd: (file: Attachment) => void;
  onRemove: (file: Attachment) => void;
  upload: (file: File) => Promise<Attachment>;
  discard: (id: string) => Promise<unknown>;
  /** While a file is on its way, the form should wait with sending. */
  onBusy?: (busy: boolean) => void;
  disabled?: boolean;
}

/** Uploads files at once when they are chosen. Sending the form then only names them. */
export function FilePicker(props: FilePickerProps) {
  const { files, onAdd, onRemove, upload, discard, onBusy, disabled } = props;
  const input = useRef<HTMLInputElement>(null);
  const hintId = useId();
  const [uploading, setUploading] = useState<string[]>([]);
  const [problems, setProblems] = useState<string[]>([]);

  const choose = async (chosen: File[]) => {
    const room = MAX_FILES - files.length;
    const found = chosen.flatMap((file) => problemWith(file) ?? []);
    const good = chosen.filter((file) => problemWith(file) === null);
    if (good.length > room) found.push(`You can add at most ${MAX_FILES} files.`);
    const accepted = good.slice(0, room);
    setProblems(found);
    if (accepted.length === 0) return;

    setUploading(accepted.map(({ name }) => name));
    onBusy?.(true);
    // One after the other, so that the list keeps the order in which they were chosen.
    for (const file of accepted) {
      try {
        onAdd(await upload(file));
      } catch (error) {
        setProblems((before) => [...before, `${file.name}: ${messageOf(error)}`]);
      }
      setUploading((before) => before.slice(1));
    }
    onBusy?.(false);
  };

  const remove = (file: Attachment) => {
    onRemove(file);
    // If this fails, the server deletes it a day later.
    void discard(file.id).catch(() => undefined);
  };

  const isBusy = uploading.length > 0;
  return (
    <div>
      {(files.length > 0 || isBusy) && (
        <ul aria-label="Chosen files" className="mb-2 space-y-1.5">
          {files.map((file) => (
            <li
              key={file.id}
              className="border-line bg-surface rounded-control flex items-center gap-2 border py-1 pr-1 pl-2.5"
            >
              <Paperclip aria-hidden className="text-ink-muted size-3.5 shrink-0" />
              <span className="min-w-0 flex-1 truncate">{file.fileName}</span>
              <span className="text-ink-muted shrink-0 text-xs">{formatBytes(file.sizeBytes)}</span>
              <Button
                variant="ghost"
                size="icon"
                aria-label={`Remove ${file.fileName}`}
                disabled={disabled}
                onClick={() => remove(file)}
              >
                <X aria-hidden className="size-4" />
              </Button>
            </li>
          ))}
          {uploading.map((name, index) => (
            <li
              key={`${index}-${name}`}
              className="text-ink-muted flex items-center gap-2 px-2.5 py-1.5"
            >
              <LoaderCircle aria-hidden className="size-3.5 shrink-0 animate-spin" />
              <span className="truncate">Uploading {name}</span>
            </li>
          ))}
        </ul>
      )}
      {problems.length > 0 && (
        <ul role="alert" className="text-danger mb-2 leading-5 break-words">
          {problems.map((problem, index) => (
            <li key={index}>{problem}</li>
          ))}
        </ul>
      )}
      <Button
        variant="secondary"
        size="sm"
        aria-describedby={hintId}
        disabled={disabled || isBusy || files.length >= MAX_FILES}
        onClick={() => input.current?.click()}
      >
        <Paperclip aria-hidden className="size-3.5" />
        Add files
      </Button>
      <span id={hintId} className="text-ink-muted ml-2.5 text-xs">
        Up to {MAX_FILES}, each at most 10 MB
      </span>
      <input
        ref={input}
        type="file"
        multiple
        hidden
        aria-label="Files"
        accept={FILE_ENDINGS.join(',')}
        onChange={(event) => {
          const chosen = [...(event.target.files ?? [])];
          // So that the same file can be chosen again after it was removed.
          event.target.value = '';
          void choose(chosen);
        }}
      />
    </div>
  );
}
