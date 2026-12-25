/** Finds out what a file is from its content, because its name and its header can lie. */
import { FILE_TYPES, type FileType } from '@deskora/shared';

const startsWith = (content: Buffer, text: string, at = 0) =>
  content.subarray(at, at + text.length).toString('latin1') === text;

const END_OF_DIRECTORY = 0x06054b50;
const DIRECTORY_ENTRY = 0x02014b50;
/** An Office file has a few dozen parts. */
const MAX_ENTRIES = 5_000;

/** The names in the directory at the end of a ZIP file. Null if it is damaged. */
function zipNames(content: Buffer): string[] | null {
  // The end record is 22 bytes long and may be followed by a comment of up to 65,535 bytes.
  const earliest = Math.max(0, content.length - 22 - 65_535);
  let end = content.length - 22;
  while (end >= earliest && content.readUInt32LE(end) !== END_OF_DIRECTORY) end -= 1;
  if (end < earliest) return null;

  const count = content.readUInt16LE(end + 10);
  let position = content.readUInt32LE(end + 16);
  const names: string[] = [];
  if (count > MAX_ENTRIES) return null;
  for (let index = 0; index < count; index += 1) {
    if (position + 46 > content.length) return null;
    if (content.readUInt32LE(position) !== DIRECTORY_ENTRY) return null;
    const nameLength = content.readUInt16LE(position + 28);
    const rest = content.readUInt16LE(position + 30) + content.readUInt16LE(position + 32);
    names.push(content.toString('utf8', position + 46, position + 46 + nameLength));
    position += 46 + nameLength + rest;
  }
  return names;
}

function officeType(content: Buffer): FileType | null {
  const names = zipNames(content);
  if (!names?.includes('[Content_Types].xml')) return null;
  // Macros are programs. Office itself gives such files another ending.
  if (names.some((name) => /vbaProject\.bin$/i.test(name))) return null;
  if (names.includes('word/document.xml')) {
    return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  }
  if (names.includes('xl/workbook.xml')) {
    return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  }
  return null;
}

/** Text has no such characters, and almost every other kind of file does. */
// eslint-disable-next-line no-control-regex
const CONTROL_CHARACTERS = /[\x00-\x08\x0b\x0e-\x1a\x1c-\x1f]/;
/** What a browser or a computer could run if it trusted the content more than the name. */
const LOOKS_LIKE_CODE = /^\s*(<[!?a-z]|#!|%PDF)/i;

/** Old spreadsheets save CSV in other encodings than UTF-8, so those are accepted too. */
function isPlainText(content: Buffer): boolean {
  const text = content.toString('latin1').replace(/^\u00ef\u00bb\u00bf/, '');
  return !CONTROL_CHARACTERS.test(text) && !LOOKS_LIKE_CODE.test(text);
}

function detect(content: Buffer, ending: string): FileType | null {
  if (startsWith(content, '\x89PNG\r\n\x1a\n')) return 'image/png';
  if (startsWith(content, '\xff\xd8\xff')) return 'image/jpeg';
  if (startsWith(content, 'GIF87a') || startsWith(content, 'GIF89a')) return 'image/gif';
  if (startsWith(content, 'RIFF') && startsWith(content, 'WEBP', 8)) return 'image/webp';
  if (startsWith(content, '%PDF-')) return 'application/pdf';
  if (startsWith(content, 'PK\x03\x04')) return officeType(content);
  if (!isPlainText(content)) return null;
  // The content cannot tell these two apart, so here the name decides.
  return ending === 'csv' ? 'text/csv' : 'text/plain';
}

const endingOf = (fileName: string) => /\.([a-z0-9]+)$/i.exec(fileName)?.[1]?.toLowerCase() ?? '';

/** Null if the content is not allowed, or is something else than the name says. */
export function fileTypeOf(content: Buffer, fileName: string): FileType | null {
  const ending = endingOf(fileName);
  const type = detect(content, ending);
  const endings: readonly string[] = type ? FILE_TYPES[type] : [];
  return endings.includes(ending) ? type : null;
}

const MAX_NAME = 200;

/** The name as people will see it, without anything that could mislead a computer or a person. */
export function cleanFileName(name: string): string {
  const cleaned = name
    .normalize('NFC')
    // Some browsers send the whole path.
    .replace(/^.*[\\/]/, '')
    // Control characters, and those that turn the direction of the text, which can make
    // "photo.exe" look like "photoexe.png".
    .replace(/[\p{Cc}\p{Cf}]/gu, '')
    .replace(/[<>:"|?*]/g, '_')
    .replace(/\s+/g, ' ')
    .trim();
  const ending = endingOf(cleaned);
  const stem = ending ? cleaned.slice(0, -ending.length - 1) : cleaned;
  const room = MAX_NAME - ending.length - 1;
  return `${stem.slice(0, room).replace(/^\.+/, '').trim() || 'file'}${ending && `.${ending}`}`;
}
