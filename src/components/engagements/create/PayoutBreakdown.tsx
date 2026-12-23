'use client';

import { Layers } from 'lucide-react';
import type { MilestoneInput } from '@/types';

interface Props {
  milestones: MilestoneInput[];
  totalUsdc: string;
}

/** Formats a USDC amount string as e.g. `10,000.00`. */
export function formatUsdcTotal(totalUsdc: string): string {
  return parseFloat(totalUsdc).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** Review-step card listing each milestone with its USDC payout and the total. */
export function PayoutBreakdown({ milestones, totalUsdc }: Props) {
  // Per-milestone USDC amounts, computed for the review screen.
  const totalUsdcNum = parseFloat(totalUsdc) || 0;
  const milestoneUsdcAmounts = milestones.map((m) =>
    ((totalUsdcNum * (Number(m.paymentPercent) || 0)) / 100).toFixed(2),
  );

  return (
    <div className="card p-5">
      <div className="flex items-center gap-2 mb-4">
        <Layers className="w-4 h-4 text-gray-400" />
        <h2 className="text-sm font-semibold text-gray-900">Fee milestones</h2>
      </div>
      <div className="space-y-2">
        {milestones.map((m, i) => (
          <div
            key={i}
            className="flex items-center justify-between gap-3 rounded-xl border border-gray-100 bg-gray-50 px-4 py-3"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div className={`w-5 h-5 rounded-full text-[10px] font-bold flex items-center justify-center flex-shrink-0 ${
                m.kind === 'PLACEMENT' ? 'bg-brand-100 text-brand-700' : 'bg-amber-100 text-amber-700'
              }`}>
                {i + 1}
              </div>
              <div className="min-w-0">
                <p className="text-sm font-medium text-gray-900 truncate">{m.name || <span className="italic text-gray-400">Unnamed</span>}</p>
                <p className="text-xs text-gray-400">
                  {m.kind === 'PLACEMENT' ? 'Placement' : `Retention · ${m.retentionDays ?? 30}d`}
                </p>
              </div>
            </div>
            <div className="text-right flex-shrink-0">
              <p className="text-sm font-semibold text-gray-900">${milestoneUsdcAmounts[i]} USDC</p>
              <p className="text-xs text-gray-400">{m.paymentPercent}%</p>
            </div>
          </div>
        ))}
      </div>

      {/* Totals row */}
      <div className="flex items-center justify-between gap-3 mt-3 pt-3 border-t border-gray-100 px-1">
        <span className="text-xs font-medium text-gray-500">Total</span>
        <span className="text-sm font-bold text-gray-900">
          ${formatUsdcTotal(totalUsdc)} USDC
        </span>
      </div>
    </div>
  );
}
