import { createSlice, nanoid, type PayloadAction } from '@reduxjs/toolkit';

export interface Toast {
  id: string;
  tone: 'success' | 'error';
  message: string;
}

const toastSlice = createSlice({
  name: 'toasts',
  initialState: [] as Toast[],
  reducers: {
    toastShown: {
      // At most three at once. Older ones give way.
      reducer: (state, { payload }: PayloadAction<Toast>) => [...state.slice(-2), payload],
      prepare: (tone: Toast['tone'], message: string) => ({
        payload: { id: nanoid(), tone, message },
      }),
    },
    toastDismissed: (state, { payload }: PayloadAction<string>) =>
      state.filter((toast) => toast.id !== payload),
  },
});

export const { toastShown, toastDismissed } = toastSlice.actions;
export const toastReducer = toastSlice.reducer;
