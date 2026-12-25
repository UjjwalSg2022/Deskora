const FRAME_NAME = 'deskora-download';

/**
 * Saves a file without leaving the page. The link opens in a hidden frame, because Firefox
 * closes the live connection of a page as soon as the page itself starts to load a link.
 * `download` covers files of our own address, and the answer's header covers Cloudinary.
 */
export function startDownload(url: string, fileName: string): void {
  if (!document.querySelector(`iframe[name="${FRAME_NAME}"]`)) {
    const frame = document.createElement('iframe');
    frame.name = FRAME_NAME;
    frame.title = 'Downloads';
    frame.hidden = true;
    document.body.append(frame);
  }
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.target = FRAME_NAME;
  document.body.append(link);
  link.click();
  link.remove();
}
