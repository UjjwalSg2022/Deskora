interface CheckboxGroupProps {
  label: string;
  options: { id: string; name: string }[];
  value: string[];
  onChange: (value: string[]) => void;
  error?: string;
  hint?: string;
}

export function CheckboxGroup({
  label,
  options,
  value,
  onChange,
  error,
  hint,
}: CheckboxGroupProps) {
  const toggle = (id: string) =>
    onChange(value.includes(id) ? value.filter((other) => other !== id) : [...value, id]);
  return (
    <fieldset>
      <legend className="mb-1.5 font-medium">{label}</legend>
      <div className="border-line-strong rounded-control max-h-44 overflow-y-auto border p-1">
        {options.map(({ id, name }) => (
          <label
            key={id}
            className="hover:bg-canvas rounded-control flex min-h-8 cursor-pointer items-center gap-2.5 px-2"
          >
            <input
              type="checkbox"
              checked={value.includes(id)}
              onChange={() => toggle(id)}
              className="accent-accent size-4"
            />
            <span className="truncate">{name}</span>
          </label>
        ))}
      </div>
      {(error ?? hint) && (
        <p
          role={error ? 'alert' : undefined}
          className={`mt-1.5 ${error ? 'text-danger' : 'text-ink-muted'}`}
        >
          {error ?? hint}
        </p>
      )}
    </fieldset>
  );
}
