import { MAX_MESSAGE_LENGTH } from '@deskora/shared';
import { useMemo, useRef, useState } from 'react';
import { Button } from '../../components/ui/Button';
import { textAreaClass } from '../../components/ui/control-styles';
import { useToast } from '../../hooks/use-toast';
import { FilePicker } from '../attachments/FilePicker';
import { useTyping, type TypingChannel } from '../conversations/use-typing';
import { portalApi } from './portal-api';
import { usePortalLive } from './portal-live';
import { usePortalFiles } from './use-portal-files';

export function ReplyForm({ ticketId }: { ticketId: string }) {
  const { socket } = usePortalLive();
  const toast = useToast();
  const field = useRef<HTMLTextAreaElement>(null);
  const [post, { isLoading }] = portalApi.usePostMessageMutation();
  const [body, setBody] = useState('');
  const { files, uploading, clear, picker } = usePortalFiles();
  /** Sending the same text again after an error uses the same ID, so it appears once. */
  const attempt = useRef<{ content: string; id: string } | null>(null);
  const channel = useMemo(
    (): TypingChannel => ({
      isOpen: () => socket?.connected ?? false,
      send: (event) => socket?.emit(event, { ticketId }),
    }),
    [socket, ticketId],
  );
  const typing = useTyping(channel);
  const isReady = body.trim() !== '' && !uploading;

  const send = async () => {
    if (!isReady || isLoading) return;
    typing.stop();
    const input = { body: body.trim(), attachmentIds: files.map(({ id }) => id) };
    const content = JSON.stringify(input);
    if (attempt.current?.content !== content) {
      attempt.current = { content, id: crypto.randomUUID() };
    }
    try {
      await post({ ticketId, input: { ...input, clientMessageId: attempt.current.id } }).unwrap();
      attempt.current = null;
      setBody('');
      clear();
      field.current?.focus();
    } catch (error) {
      toast.error(error);
    }
  };

  return (
    <form
      aria-label="New message"
      onSubmit={(event) => {
        event.preventDefault();
        void send();
      }}
      className="space-y-3"
    >
      <textarea
        ref={field}
        aria-label="Your message"
        placeholder="Write to the team"
        rows={4}
        maxLength={MAX_MESSAGE_LENGTH}
        // Not disabled while it is sent, because that would take the focus away.
        readOnly={isLoading}
        value={body}
        onChange={(event) => {
          const { value } = event.target;
          setBody(value);
          if (value.trim()) typing.typed();
          else typing.stop();
        }}
        onBlur={typing.stop}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || !(event.ctrlKey || event.metaKey)) return;
          event.preventDefault();
          void send();
        }}
        className={textAreaClass}
      />
      <FilePicker {...picker} disabled={isLoading} />
      <div className="flex justify-end">
        <Button type="submit" busy={isLoading} disabled={!isReady}>
          Send
        </Button>
      </div>
    </form>
  );
}
