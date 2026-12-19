type TooltipEntry = {
  name?: string | number;
  value?: number | string;
  color?: string;
  dataKey?: string | number;
  payload?: Record<string, unknown>;
};

export function ChartTooltip({
  active, payload, label, formatter,
}: {
  active?: boolean;
  payload?: ReadonlyArray<TooltipEntry>;
  label?: string | number;
  formatter?: (value: number | string, name: string) => string;
}) {
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div className="min-w-[130px] rounded-[10px] border border-slate-200 bg-white px-3 py-2 text-xs shadow-tooltip">
      {label !== undefined && label !== '' && <p className="mb-1.5 font-semibold text-navy-950">{label}</p>}
      <div className="space-y-1">
        {payload.map((entry, i) => {
          const rawName = entry.name ?? entry.dataKey ?? '';
          const name = typeof rawName === 'string' || typeof rawName === 'number' ? String(rawName) : '';
          const swatch = entry.color || (typeof entry.payload?.fill === 'string' ? entry.payload.fill : '#94a3b8');
          const rawValue = entry.value ?? '';
          const shown = formatter ? formatter(rawValue, name) : String(rawValue);
          return (
            <div key={`${name}-${i}`} className="flex items-center gap-2">
              <span className="h-2 w-2 shrink-0 rounded-[2px]" style={{ backgroundColor: swatch }} aria-hidden="true" />
              {name && <span className="text-slate-500">{name}</span>}
              <span className="ml-auto pl-3 font-semibold text-navy-950 tabular">{shown}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
