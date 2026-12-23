'use client';

import { Info, Plus, Trash2 } from 'lucide-react';
import { LEDGERS_PER_DAY, stroopsToUsdc } from '@/lib/utils';
import type { MilestoneInput } from '@/types';
import { FieldError } from './shared';

interface Props {
  milestones: MilestoneInput[];
  totalPercent: number;
  percentValid: boolean;
  /** Total fee in stroops, or null while the amount is invalid. */
  totalStroops: bigint | null;
  retentionErrors: Record<number, string>;
  onAdd: () => void;
  onRemove: (index: number) => void;
  onUpdate: <K extends keyof MilestoneInput>(index: number, field: K, value: MilestoneInput[K]) => void;
}

/** Editable list of fee milestones with the running percentage total. */
export function MilestonesEditor({
  milestones,
  totalPercent,
  percentValid,
  totalStroops,
  retentionErrors,
  onAdd,
  onRemove,
  onUpdate,
}: Props) {
  return (
    <div className="card p-5">
      <div className="flex items-start justify-between gap-3 mb-4">
        <div>
          <h2 className="text-sm font-semibold text-gray-900">Fee milestones</h2>
          <p className="text-xs text-gray-400 mt-0.5">
            Placement milestones unlock immediately. Retention milestones are time-locked.
          </p>
        </div>
        {/* Running total badge */}
        <span className={`text-xs font-medium px-2 py-1 rounded-lg ${
          percentValid ? 'bg-green-50 text-green-700' : 'bg-red-50 text-red-700'
        }`}>
          {totalPercent}% / 100%
        </span>
      </div>

      {!percentValid && (
        <FieldError
          message={
            totalPercent < 100
              ? `Percentages must add up to 100 — ${100 - totalPercent}% still unallocated.`
              : `Percentages must add up to 100 — currently ${totalPercent - 100}% over budget.`
          }
        />
      )}

      <div className="space-y-3 mb-4 mt-3">
        {milestones.map((m, i) => (
          <div key={i} className={`p-3 rounded-xl border bg-gray-50 ${
            retentionErrors[i] ? 'border-red-300' : 'border-gray-100'
          }`}>
            <div className="flex items-center gap-2 mb-2.5">
              <div className={`w-5 h-5 rounded-full text-[10px] font-bold flex items-center justify-center flex-shrink-0 ${
                m.kind === 'PLACEMENT' ? 'bg-brand-100 text-brand-700' : 'bg-amber-100 text-amber-700'
              }`}>
                {i + 1}
              </div>
              <select
                value={m.kind}
                onChange={(e) => onUpdate(i, 'kind', e.target.value as 'PLACEMENT' | 'RETENTION')}
                className="input py-1.5 w-auto text-xs min-h-[44px]"
              >
                <option value="PLACEMENT">Placement</option>
                <option value="RETENTION">Retention</option>
              </select>
              {milestones.length > 1 && (
                <button type="button" onClick={() => onRemove(i)}
                  className="ml-auto p-2 text-gray-400 hover:text-red-500 rounded-lg hover:bg-red-50 transition-colors min-h-[44px] min-w-[44px] flex items-center justify-center">
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              <input placeholder="Milestone name" value={m.name}
                onChange={(e) => onUpdate(i, 'name', e.target.value)}
                required className="input flex-1 text-xs" />
              <div className="relative w-20">
                <input
                  type="number" min="1" max="100"
                  value={m.paymentPercent}
                  onChange={(e) => onUpdate(i, 'paymentPercent', Number(e.target.value))}
                  required className="input pr-6 text-xs"
                />
                <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-gray-400">%</span>
              </div>
              {totalStroops !== null && (
                <span className="text-xs text-gray-500 whitespace-nowrap">
                  = {stroopsToUsdc((totalStroops * BigInt(Math.max(0, Number(m.paymentPercent) || 0))) / 100n, 2)} USDC
                </span>
              )}
              {m.kind === 'RETENTION' && (
                <div className="relative flex-1 sm:w-24 sm:flex-none">
                  <input type="number" min="1" max="365" value={m.retentionDays ?? 30}
                    onChange={(e) => onUpdate(i, 'retentionDays', Number(e.target.value))}
                    required className="input pr-6 text-xs w-full min-h-[44px]" />
                  <span className="absolute right-2 top-1/2 -translate-y-1/2 text-[10px] text-gray-400">d</span>
                </div>
              )}
            </div>

            {m.kind === 'RETENTION' && retentionErrors[i] && (
              <FieldError message={retentionErrors[i]} />
            )}

            {m.kind === 'RETENTION' && !retentionErrors[i] && (
              <p className="text-[10px] text-amber-600 mt-1.5 flex items-center gap-1">
                <Info className="w-3 h-3" />
                Unlocks after {m.retentionDays ?? 30} days (~ledger {((m.retentionDays ?? 30) * LEDGERS_PER_DAY).toLocaleString()})
              </p>
            )}
          </div>
        ))}
      </div>

      <button type="button" onClick={onAdd} className="btn-ghost text-xs">
        <Plus className="w-3.5 h-3.5" />
        Add milestone
      </button>
    </div>
  );
}
