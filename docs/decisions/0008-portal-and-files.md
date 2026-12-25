# 8. Portal and files

**Decision:** the portal is part of the same React app and the same API, but has its own session, store, token secret, cookie and live channel. Files go through the API to a storage with two versions: Cloudinary, and a local folder for development. Multer reads uploads, and Cloudinary is called without its SDK.

**Why:**

- **One app, two stores:** a second app would mean a second build and copies of buttons, forms and messages. A shared store would need care in every slice, so that nothing of a customer reaches the staff app. With two stores there is nothing to forget.
- **A storage with two versions:** everybody can run Deskora and its tests without an account at Cloudinary.
- **No Cloudinary SDK:** we need three calls and one signature. That is one file, and one dependency less with access to our secret.
- **Files are uploaded before sending:** the person sees a problem with a file at once, and a message with files is still one transaction.

**Also different from the blueprint:**

- `attachments` have `expiresAt` instead of `status`. "Not sent yet" and "when to delete" are then one fact and cannot disagree.
- The storage key ends with the file name, because Cloudinary names the download after it.
- The clean-up of files runs every hour, not every day.
- New routes: `GET /portal/:orgSlug/notifications/unread-count`, `DELETE /portal/:orgSlug/attachments/:id`, and `/files/:token` for the local storage only.
- A customer can create at most 20 tickets in an hour.
- `pnpm demo:customer` is gone, because the portal does its job.

**Cost:** uploads use memory and bandwidth of the API. Uploading straight to Cloudinary would save that, but then a file is stored before anyone checks it.

**Review:** when files get larger than 10 MB, or when a company needs its portal under its own domain.
