import { Dialog } from '../components/ui/Dialog';

const SHORTCUTS = [
  ['c', 'Create a ticket'],
  ['j', 'Next ticket'],
  ['k', 'Previous ticket'],
  ['a', 'Assign the open ticket to me'],
  ['r', 'Reply to the customer'],
  ['n', 'Write an internal note'],
  ['/', 'Search tickets'],
  ['?', 'Show this list'],
] as const;

export function ShortcutsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onClose={onClose} title="Keyboard shortcuts">
      <dl className="divide-line divide-y">
        {SHORTCUTS.map(([key, meaning]) => (
          <div key={key} className="flex items-center justify-between py-2.5">
            <dt>{meaning}</dt>
            <dd>
              <kbd className="border-line bg-canvas rounded-control inline-grid h-7 min-w-7 place-items-center border px-1.5 font-sans font-medium">
                {key}
              </kbd>
            </dd>
          </div>
        ))}
      </dl>
    </Dialog>
  );
}
