import { MAX_MESSAGE_LENGTH, type MessageType, type TicketDetail } from '@deskora/shared';
import { Lock, Reply } from 'lucide-react';
import { useId, useMemo, useRef, useState } from 'react';
import { Button } from '../../components/ui/Button';
import { useAppDispatch, useAppSelector } from '../../hooks/store';
import { useShortcuts } from '../../hooks/use-shortcuts';
import { useToast } from '../../hooks/use-toast';
import { useDiscardFileMutation, useUploadFileMutation } from '../attachments/attachment-api';
import { FilePicker } from '../attachments/FilePicker';
import { useLive } from '../live/live-context';
import { useWorkspace } from '../workspace/workspace-context';
import { usePostMessageMutation } from './conversation-api';
import {
  draftChanged,
  draftFilesChanged,
  draftSending,
  draftSent,
  draftsOf,
  NO_DRAFT,
  typeChosen,
} from './draft-slice';
import { useTyping, type TypingChannel } from './use-typing';

const isMac = /Mac|iPhone|iPad/.test(navigator.userAgent);

const KINDS = {
  public: {
    label: 'Reply',
    Icon: Reply,
    permission: 'messages.reply',
    field: 'Your reply',
    send: 'Send reply',
    hint: (customer: string) => `${customer} will see this.`,
  },
  internal_note: {
    label: 'Internal note',
    Icon: Lock,
    permission: 'messages.note',
    field: 'Your internal note',
    send: 'Save note',
    hint: () => 'Only your team sees this. The customer never does.',
  },
} as const;

export function Composer({ ticket }: { ticket: TicketDetail }) {
  const { workspace } = useWorkspace();
  const reason =
    ticket.status === 'closed'
      ? 'This ticket is closed. A new problem needs a new ticket.'
      : workspace.status !== 'active' &&
        'This workspace is suspended, so nobody can write messages.';
  if (reason) return <p className="text-ink-muted border-line border-t pt-4">{reason}</p>;
  return <MessageForm ticket={ticket} />;
}

function MessageForm({ ticket }: { ticket: TicketDetail }) {
  const { id: ticketId, customer } = ticket;
  const { can } = useWorkspace();
  const dispatch = useAppDispatch();
  const toast = useToast();
  const hintId = useId();
  const field = useRef<HTMLTextAreaElement>(null);
  const [post, { isLoading }] = usePostMessageMutation();
  const { type, texts } = useAppSelector((state) => draftsOf(state.drafts, ticketId));
  const draft = texts[type] ?? NO_DRAFT;
  const [upload] = useUploadFileMutation();
  const [discard] = useDiscardFileMutation();
  const [uploading, setUploading] = useState(false);

  const kind = KINDS[type];
  const isNote = type === 'internal_note';
  const { socket } = useLive();
  const channel = useMemo(
    (): TypingChannel => ({
      isOpen: () => socket.connected,
      send: (event) => socket.emit(event, { ticketId, note: isNote }),
    }),
    [socket, ticketId, isNote],
  );
  const typing = useTyping(channel);
  const kinds = (Object.keys(KINDS) as MessageType[]).filter((key) => can(KINDS[key].permission));

  const choose = (next: MessageType) => {
    dispatch(typeChosen({ ticketId, type: next }));
    field.current?.focus();
  };
  useShortcuts({
    r: kinds.includes('public') && !uploading ? () => choose('public') : undefined,
    n: kinds.includes('internal_note') && !uploading ? () => choose('internal_note') : undefined,
  });

  const send = async () => {
    const body = draft.body.trim();
    if (!body || isLoading || uploading) return;
    typing.stop();
    const attachmentIds = draft.files.map(({ id }) => id);
    const clientMessageId = draft.clientMessageId ?? crypto.randomUUID();
    dispatch(draftSending({ ticketId, type, clientMessageId }));
    try {
      await post({ ticketId, input: { type, body, clientMessageId, attachmentIds } }).unwrap();
      dispatch(draftSent({ ticketId, type, clientMessageId }));
      field.current?.focus();
    } catch (error) {
      toast.error(error);
    }
  };

  if (kinds.length === 0) return null;
  return (
    <form
      aria-label="New message"
      onSubmit={(event) => {
        event.preventDefault();
        void send();
      }}
      className={`rounded-control border transition-colors duration-150 ${
        isNote ? 'border-warning bg-warning-soft' : 'border-line-strong bg-surface'
      }`}
    >
      <div role="group" aria-label="Kind of message" className="flex gap-1 p-1.5">
        {kinds.map((key) => {
          const { label, Icon } = KINDS[key];
          return (
            <button
              key={key}
              type="button"
              aria-pressed={key === type}
              disabled={isLoading || uploading}
              onClick={() => choose(key)}
              className="text-ink-muted hover:text-ink aria-pressed:bg-ink rounded-control inline-flex h-7 cursor-pointer items-center gap-1.5 px-2.5 text-[13px] font-medium aria-pressed:text-white"
            >
              <Icon aria-hidden className="size-3.5" />
              {label}
            </button>
          );
        })}
      </div>
      <textarea
        ref={field}
        aria-label={kind.field}
        aria-describedby={hintId}
        rows={4}
        maxLength={MAX_MESSAGE_LENGTH}
        // Not disabled while it is sent, because that would take the focus away.
        readOnly={isLoading}
        value={draft.body}
        onChange={(event) => {
          const { value } = event.target;
          dispatch(draftChanged({ ticketId, type, body: value }));
          if (value.trim()) typing.typed();
          else typing.stop();
        }}
        onBlur={typing.stop}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || !(event.ctrlKey || event.metaKey)) return;
          event.preventDefault();
          void send();
        }}
        className="block w-full resize-y bg-transparent px-3 py-1.5 leading-6 focus-visible:-outline-offset-1"
      />
      <div className="px-3 py-1.5">
        <FilePicker
          // A file that is still on its way belongs to the kind it was chosen for.
          key={type}
          files={draft.files}
          onAdd={(file) => dispatch(draftFilesChanged({ ticketId, type, change: 'add', file }))}
          onRemove={(file) =>
            dispatch(draftFilesChanged({ ticketId, type, change: 'remove', file }))
          }
          upload={(file) => upload(file).unwrap()}
          discard={(id) => discard(id).unwrap()}
          onBusy={setUploading}
          disabled={isLoading}
        />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 p-2 pl-3">
        <p
          id={hintId}
          className={`text-xs leading-5 ${isNote ? 'text-warning font-medium' : 'text-ink-muted'}`}
        >
          {kind.hint(customer.name)}
        </p>
        <div className="flex items-center gap-2.5">
          <span aria-hidden className="text-ink-muted hidden text-xs sm:inline">
            {isMac ? '⌘' : 'Ctrl'} + Enter
          </span>
          <Button
            type="submit"
            size="sm"
            busy={isLoading}
            disabled={!draft.body.trim() || uploading}
          >
            {kind.send}
          </Button>
        </div>
      </div>
    </form>
  );
}
