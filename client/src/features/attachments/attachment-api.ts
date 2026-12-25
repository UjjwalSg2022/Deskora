import type { ApiSuccess, Attachment, DownloadLink } from '@deskora/shared';
import { baseApi, unwrap } from '../../services/base-api';
import { fileForm } from './file-form';

const attachmentApi = baseApi.injectEndpoints({
  endpoints: (build) => ({
    uploadFile: build.mutation<Attachment, File>({
      query: (file) => ({ url: '/attachments', method: 'POST', body: fileForm(file) }),
      transformResponse: (response: ApiSuccess<Attachment>) => unwrap(response),
    }),
    discardFile: build.mutation<unknown, string>({
      query: (id) => ({ url: `/attachments/${id}`, method: 'DELETE' }),
    }),
    /** A mutation, because every click needs a new link. The old one may have ended. */
    getFileLink: build.mutation<DownloadLink, string>({
      query: (id) => `/attachments/${id}/download`,
      transformResponse: (response: ApiSuccess<DownloadLink>) => unwrap(response),
    }),
  }),
});

export const { useUploadFileMutation, useDiscardFileMutation, useGetFileLinkMutation } =
  attachmentApi;
