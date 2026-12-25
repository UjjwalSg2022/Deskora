import { shareOf, type Figures, type PromiseFigures } from '@deskora/shared';
import { formatLength } from '../../utils/duration';
import { formatShare } from '../../utils/format';

/** What stands in place of a number that does not exist. */
export const NONE = '–';

export const lengthText = (minutes: number | null) =>
  minutes === null ? NONE : formatLength(minutes);
export const shareText = (share: number | null) => (share === null ? NONE : formatShare(share));

export const inTime = ({ met, breached }: PromiseFigures) => shareOf(met, met + breached);
export const satisfaction = ({ ratings }: Pick<Figures, 'ratings'>) =>
  shareOf(ratings.positive, ratings.count);

/** "Up from 12 before". Whether that is good is for the reader to say. */
export function compareText(
  now: number | null,
  before: number | null,
  write: (value: number) => string,
): string {
  if (before === null) return 'Nothing to compare with before';
  const text = write(before);
  if (now === null) return `${text} before`;
  if (write(now) === text) return 'Same as before';
  return `${now > before ? 'Up' : 'Down'} from ${text} before`;
}
