import { MAX_TAGS, type Tag } from '@deskora/shared';
import { Plus } from 'lucide-react';
import { Button } from '../../components/ui/Button';
import { Menu, MenuCheckbox, MenuLabel } from '../../components/ui/Menu';
import { TagChip, TagDot } from '../taxonomy/TagChip';
import { useListTagsQuery } from '../taxonomy/taxonomy-api';

interface TagPickerProps {
  value: string[];
  onChange: (tagIds: string[]) => void;
  disabled?: boolean;
}

const NONE: Tag[] = [];

export function TagPicker({ value, onChange, disabled }: TagPickerProps) {
  const { data: tags = NONE } = useListTagsQuery();
  const chosen = tags.filter(({ id }) => value.includes(id));
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {chosen.map((tag) => (
        <TagChip key={tag.id} tag={tag} />
      ))}
      {chosen.length === 0 && disabled && <span className="text-ink-muted">None</span>}
      {!disabled && (
        <Menu
          trigger={
            <Button variant="ghost" size="sm" className="h-7 px-1.5">
              <Plus aria-hidden className="size-3.5" />
              {chosen.length > 0 ? 'Edit tags' : 'Add tags'}
            </Button>
          }
        >
          {tags.length === 0 && (
            <MenuLabel>There are no tags yet. Admins create them in Settings.</MenuLabel>
          )}
          {tags.map(({ id, name, color }) => (
            <MenuCheckbox
              key={id}
              checked={value.includes(id)}
              disabled={!value.includes(id) && value.length >= MAX_TAGS}
              onCheckedChange={(checked) =>
                onChange(checked ? [...value, id] : value.filter((other) => other !== id))
              }
            >
              <TagDot color={color} />
              {name}
            </MenuCheckbox>
          ))}
        </Menu>
      )}
    </div>
  );
}
