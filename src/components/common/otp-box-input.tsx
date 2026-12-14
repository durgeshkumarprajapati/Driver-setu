'use client';

import { useId, useState } from 'react';
import { cn } from '@/shared/utils/cn';

/**
 * Four-box OTP entry (Stitch look) backed by ONE real <input>: screen readers, autofill
 * (`one-time-code`), paste and test automation all see a single numeric field; the boxes are
 * visual. Digits only, max length 4. The code is never stored anywhere but component state.
 */
export function OtpBoxInput({
  value,
  onChange,
  label,
  testId,
  length = 4,
}: {
  value: string;
  onChange: (next: string) => void;
  label: string;
  testId?: string;
  length?: number;
}) {
  const id = useId();
  const [focused, setFocused] = useState(false);

  return (
    <div className="relative" dir="ltr">
      <div
        className="grid gap-2"
        style={{ gridTemplateColumns: `repeat(${length}, minmax(0, 1fr))` }}
        aria-hidden="true"
      >
        {Array.from({ length }).map((_, i) => {
          const isCurrent = focused && i === Math.min(value.length, length - 1);
          return (
            <div
              key={i}
              className={cn(
                'h-14 rounded-lg border bg-slate-charcoal text-accent font-mono text-2xl flex items-center justify-center tabular-nums',
                isCurrent ? 'border-accent ring-2 ring-accent' : 'border-accent/60'
              )}
            >
              {value[i] ?? ''}
            </div>
          );
        })}
      </div>
      <input
        id={id}
        type="text"
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern={`\\d{${length}}`}
        maxLength={length}
        required
        aria-label={label}
        data-testid={testId}
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, length))}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        className="absolute inset-0 h-full w-full cursor-text opacity-0"
      />
    </div>
  );
}
