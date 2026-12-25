import { useMemo, type ComponentProps } from 'react';
import { allTimezones } from '../../utils/format';
import { SelectField } from '../ui/Field';

export function TimezoneField(props: ComponentProps<typeof SelectField>) {
  const zones = useMemo(() => allTimezones(), []);
  return (
    <SelectField {...props}>
      {props.children}
      {zones.map((zone) => (
        <option key={zone} value={zone}>
          {zone.replaceAll('_', ' ')}
        </option>
      ))}
    </SelectField>
  );
}
