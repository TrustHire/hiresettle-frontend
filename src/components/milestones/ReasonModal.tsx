'use client';

import type { ReactNode } from 'react';
import { useTranslations } from '@/lib/i18n';
import { cn } from '@/lib/utils';

/** Minimum length for dispute reasons and resolution rationales. */
export const MIN_REASON_LENGTH = 20;

interface Props {
  title: string;
  description: string;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  submitLabel: ReactNode;
  submitClassName: string;
  onSubmit: () => void;
  onCancel: () => void;
}

/** Modal with a required free-text reason (dispute reason, arbiter rationale). */
export function ReasonModal({
  title, description, value, onChange, placeholder,
  submitLabel, submitClassName, onSubmit, onCancel,
}: Props) {
  const t = useTranslations();
  const length = value.trim().length;
  const tooShort = length < MIN_REASON_LENGTH;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="w-full max-w-md rounded-lg bg-white p-5 shadow-xl">
        <h3 className="text-sm font-semibold text-gray-900 mb-1">{title}</h3>
        <p className="text-xs text-gray-500 mb-3">{description}</p>
        <textarea
          value={value}
          onChange={(e) => onChange(e.target.value)}
          rows={4}
          required
          minLength={MIN_REASON_LENGTH}
          placeholder={placeholder}
          className="input w-full text-xs"
        />
        <p className={cn('text-xs mt-1', tooShort ? 'text-gray-400' : 'text-green-600')}>
          {t('milestone.minChars', { count: length, min: MIN_REASON_LENGTH })}
        </p>
        <div className="flex justify-end gap-2 mt-4">
          <button onClick={onCancel} className="btn-ghost text-xs">
            {t('milestone.cancel')}
          </button>
          <button
            disabled={tooShort}
            onClick={onSubmit}
            className={cn('text-xs disabled:opacity-50', submitClassName)}
          >
            {submitLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
