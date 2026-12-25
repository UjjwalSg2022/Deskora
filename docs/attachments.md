# Attachments

Staff and customers can add up to 5 files of at most 10 MB to a ticket or a message.

## The way of a file

1. The browser uploads each file as soon as it is chosen. The API saves a record that belongs to nobody but the uploader.
2. Sending the ticket or message names the IDs of the files. In the same transaction they are linked to it. A file that is not theirs, already used or too old is refused with `ATTACHMENT_INVALID`, and then nothing is sent.
3. A download asks the API first. It checks who may see the ticket, and returns a link that works for 5 minutes. The link opens in a hidden frame, because Firefox closes the live connection of a page that starts to load a link itself. A content security policy for the app must therefore allow the address of Cloudinary in `frame-src`.
4. A file that was never sent is deleted after 24 hours. A job looks for them every hour.

**Simple Hinglish mein:** File upload karna cloakroom jaisa hai: pehle saamaan jama karo aur token (attachment ID) lo, phir message bhejte waqt token dikhao. Koi doosra aapka token use nahi kar sakta. 24 ghante tak message nahi bheja toh saamaan hata diya jaata hai, warna storage bekaar files se bhar jaata.

## What is checked

| Check                                                         | Why                                                      |
| ------------------------------------------------------------- | -------------------------------------------------------- |
| Size and number, while the file arrives                       | A large file is stopped early and never fills the memory |
| The first bytes of the content, not only the name             | `virus.exe` renamed to `photo.png` is refused            |
| A short list: PNG, JPEG, WebP, GIF, PDF, TXT, CSV, DOCX, XLSX | HTML and SVG could run code in the browser               |
| The name is cleaned                                           | No paths, control characters or hidden text direction    |
| Files of an internal note are `internal`                      | A customer gets 404 for them, even with the right ID     |
| Always a download, never shown inside Deskora                 | An uploaded file cannot act as a page of ours            |
| 20 uploads in 10 minutes for each person                      | Storage costs money                                      |

## Where files are stored

| Setting                         | Storage                                              |
| ------------------------------- | ---------------------------------------------------- |
| The three `CLOUDINARY_*` values | Cloudinary, as private files that need a signed link |
| None of them                    | The folder `FILES_DIR`, for development and tests    |

Production does not start without Cloudinary, because most hosts delete local files on every deployment. `storage/file-storage.ts` describes what a storage must do, so another one needs only one new file.

To use Cloudinary, copy the cloud name, key and secret from its dashboard into `server/.env`. The files are in `deskora/<environment>/<workspace ID>/`.

When a ticket or a workspace is erased, its files are erased first. If the storage is away, the job tries again later.

## Known limitations

- **Cloudinary was tested against a copy of its API, not against the real service.** Upload, download and delete one file by hand before going live, and try the download in Safari, too.
- There is no virus scan, as planned. Check with your company whether you need one.
- A file goes through the memory of the API, so many large uploads at once need memory. Only a few run at a time.
- There is no preview of pictures.
