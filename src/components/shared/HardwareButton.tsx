import React from 'react';

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  title?: string;
}

interface SegmentedControlProps<T extends string> {
  options: readonly SegmentedOption<NoInfer<T>>[] | readonly NoInfer<T>[];
  value: T;
  onChange: (value: T) => void;
  accentColor: string;
  ariaLabel?: string;
  size?: 'xs' | 'sm';
  fullWidth?: boolean;
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  accentColor,
  ariaLabel,
  size = 'sm',
  fullWidth = false,
}: SegmentedControlProps<T>) {
  const normalized: SegmentedOption<T>[] = options.map((opt) =>
    typeof opt === 'string' ? { value: opt as T, label: opt } : (opt as SegmentedOption<T>)
  );

  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className={`inline-flex items-center bg-[#060709] p-[2px] rounded-[2px] chassis-well ${
        fullWidth ? 'w-full' : ''
      }`}
    >
      {normalized.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            title={opt.title}
            aria-pressed={active}
            onClick={() => onChange(opt.value)}
            className={`${fullWidth ? 'flex-1' : ''} ${
              size === 'xs' ? 'px-2 py-[3px] text-[9.5px]' : 'px-2.5 py-1 text-[10px]'
            } font-mono font-semibold tracking-tight rounded-[2px] transition-all flex items-center justify-center whitespace-nowrap focus-visible:outline-2 focus-visible:outline-amber-400 ${
              active
                ? 'text-zinc-950 shadow-[0_1px_2px_rgba(0,0,0,0.7),inset_0_1px_0_rgba(255,255,255,0.45)]'
                : 'text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.04]'
            }`}
            style={
              active
                ? {
                    background: `linear-gradient(180deg, ${accentColor} 0%, ${accentColor}CC 100%)`,
                  }
                : undefined
            }
          >
            <span>{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}

interface TactileButtonProps {
  active?: boolean;
  onClick: () => void;
  accentColor: string;
  children: React.ReactNode;
  title?: string;
  ariaLabel?: string;
  className?: string;
  ledIndicator?: boolean;
}

export const TactileButton: React.FC<TactileButtonProps> = ({
  active = false,
  onClick,
  accentColor,
  children,
  title,
  ariaLabel,
  className = '',
  ledIndicator = false,
}) => {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      aria-label={ariaLabel}
      title={title}
      className={`px-2.5 py-1 rounded-[2px] text-[10px] font-semibold tracking-wide border flex items-center justify-center gap-1.5 transition-all select-none active:translate-y-px focus-visible:outline-2 focus-visible:outline-amber-400 ${
        active
          ? 'text-zinc-950'
          : 'bg-gradient-to-b from-[#1E2129] to-[#111318] border-white/15 text-zinc-200 hover:border-white/30 hover:text-white shadow-[0_1px_3px_rgba(0,0,0,0.65),inset_0_1px_0_rgba(255,255,255,0.1)]'
      } ${className}`}
      style={
        active
          ? {
              background: `linear-gradient(180deg, ${accentColor} 0%, ${accentColor}CF 100%)`,
              borderColor: 'rgba(255,255,255,0.38)',
              boxShadow: `0 0 10px -2px ${accentColor}70, inset 0 1px 0 rgba(255,255,255,0.42)`,
            }
          : undefined
      }
    >
      {ledIndicator && (
        <span
          className="w-1 h-2.5 rounded-[1px] shrink-0 transition-colors"
          style={{
            backgroundColor: active ? '#090A0D' : accentColor,
            opacity: active ? 0.75 : 0.45,
          }}
        />
      )}
      {children}
    </button>
  );
};
