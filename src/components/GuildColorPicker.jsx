'use client';

export default function GuildColorPicker({
  colors,
  selectedColor,
  onSelect,
  legend = 'Cor da Guilda',
}) {
  return (
    <fieldset className="space-y-1.5 border-0 p-0 m-0">
      <legend className="text-[10.5px] font-mono uppercase text-[#9ca698] font-bold mb-1.5">
        {legend}
      </legend>
      <div className="flex flex-wrap gap-2">
        {colors.map((c) => {
          const selected = selectedColor === c.hex;
          return (
            <button
              key={c.hex}
              type="button"
              title={c.label}
              aria-label={`${c.label}${selected ? ' (selecionada)' : ''}`}
              aria-pressed={selected}
              onClick={() => onSelect(c.hex)}
              className={`w-11 h-11 border-2 flex items-center justify-center font-mono text-sm font-black text-[#090b09] cursor-pointer touch-manipulation ${
                selected ? 'border-[#f0eadc] scale-105' : 'border-[#252b24] opacity-80 hover:opacity-100'
              }`}
              style={{ backgroundColor: c.hex }}
            >
              {selected ? '✓' : ''}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}
