import type { Attachment, MessageType } from '@deskora/shared';
import { createSlice, type PayloadAction } from '@reduxjs/toolkit';
import { baseApi } from '../../services/base-api';

export interface Draft {
  body: string;
  /** Uploaded, but not sent yet. A file of a note never moves to a reply either. */
  files: Attachment[];
  /**
   * Set when it is sent. Sending the same text again after an error uses the same ID, so
   * the message cannot appear twice. Any change makes it a new message.
   */
  clientMessageId: string | null;
}

interface TicketDrafts {
  type: MessageType;
  /** Two texts, so that a note can never turn into a reply by switching. */
  texts: Partial<Record<MessageType, Draft>>;
}

const EMPTY: TicketDrafts = { type: 'public', texts: {} };
export const NO_DRAFT: Draft = { body: '', files: [], clientMessageId: null };

interface Target {
  ticketId: string;
  type: MessageType;
}

/** Unfinished messages, so that a look at another ticket does not lose them. */
const draftSlice = createSlice({
  name: 'drafts',
  initialState: (): Record<string, TicketDrafts> => ({}),
  reducers: {
    typeChosen: (state, { payload: { ticketId, type } }: PayloadAction<Target>) => {
      (state[ticketId] ??= { ...EMPTY, texts: {} }).type = type;
    },
    draftChanged: (state, { payload }: PayloadAction<Target & { body: string }>) => {
      const { ticketId, type, body } = payload;
      const drafts = (state[ticketId] ??= { ...EMPTY, texts: {} });
      drafts.texts[type] = { ...NO_DRAFT, ...drafts.texts[type], body, clientMessageId: null };
    },
    draftFilesChanged: (
      state,
      { payload }: PayloadAction<Target & { change: 'add' | 'remove'; file: Attachment }>,
    ) => {
      const { ticketId, type, change, file } = payload;
      const drafts = (state[ticketId] ??= { ...EMPTY, texts: {} });
      const draft = drafts.texts[type] ?? NO_DRAFT;
      const others = draft.files.filter(({ id }) => id !== file.id);
      const files = change === 'add' ? [...others, file] : others;
      drafts.texts[type] = { ...draft, files, clientMessageId: null };
    },
    draftSending: (state, { payload }: PayloadAction<Target & { clientMessageId: string }>) => {
      const draft = state[payload.ticketId]?.texts[payload.type];
      if (draft) draft.clientMessageId = payload.clientMessageId;
    },
    /** Only clears the text that was sent, and not what was written since. */
    draftSent: (state, { payload }: PayloadAction<Target & { clientMessageId: string }>) => {
      const texts = state[payload.ticketId]?.texts;
      if (texts?.[payload.type]?.clientMessageId === payload.clientMessageId) {
        delete texts[payload.type];
      }
    },
  },
  // Drafts belong to one person in one workspace, like all loaded data.
  extraReducers: (builder) => builder.addCase(baseApi.util.resetApiState, () => ({})),
});

export const { typeChosen, draftChanged, draftFilesChanged, draftSending, draftSent } =
  draftSlice.actions;
export const draftReducer = draftSlice.reducer;
export const draftsOf = (state: Record<string, TicketDrafts>, ticketId: string): TicketDrafts =>
  state[ticketId] ?? EMPTY;
