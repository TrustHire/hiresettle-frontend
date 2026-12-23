'use client';

import type { CreateEngagementValues } from '@/lib/hooks/use-create-engagement-form';
import { FieldError } from './shared';

interface Props {
  engagementId: string;
  values: Pick<CreateEngagementValues, 'jobTitle' | 'salaryRange' | 'location' | 'jobDescription' | 'totalUsdc'>;
  onChange: <K extends keyof CreateEngagementValues>(key: K, value: CreateEngagementValues[K]) => void;
  amountErr: string | null;
}

/** Job title, salary, location, description and the total fee amount. */
export function JobDetailsSection({ engagementId, values, onChange, amountErr }: Props) {
  return (
    <div className="card p-5">
      <h2 className="text-sm font-semibold text-gray-900 mb-4">Job details</h2>
      <div className="space-y-4">
        <div>
          <label className="label">Engagement ID</label>
          <input value={engagementId} readOnly
            className="input bg-gray-50 text-gray-500 font-mono text-xs" />
          <p className="text-xs text-gray-400 mt-1">Auto-generated — unique on-chain identifier</p>
        </div>

        <div>
          <label className="label">Job title <span className="text-red-500">*</span></label>
          <input placeholder="e.g. Senior Software Engineer" value={values.jobTitle}
            onChange={(e) => onChange('jobTitle', e.target.value)}
            required className="input" />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label">Salary range</label>
            <input placeholder="$120k – $160k" value={values.salaryRange}
              onChange={(e) => onChange('salaryRange', e.target.value)}
              className="input" />
          </div>
          <div>
            <label className="label">Location</label>
            <input placeholder="Remote / New York" value={values.location}
              onChange={(e) => onChange('location', e.target.value)}
              className="input" />
          </div>
        </div>

        <div>
          <label className="label">Description (optional)</label>
          <textarea placeholder="Role summary…" value={values.jobDescription}
            onChange={(e) => onChange('jobDescription', e.target.value)}
            rows={3} className="input resize-none" />
        </div>

        <div>
          <label className="label">Total recruiter fee (USDC) <span className="text-red-500">*</span></label>
          <input
            type="number"
            min="0"
            step="any"
            placeholder="e.g. 10000"
            value={values.totalUsdc}
            onChange={(e) => onChange('totalUsdc', e.target.value)}
            aria-invalid={amountErr !== null}
            className={`input ${amountErr ? 'border-red-400 focus:ring-red-300' : ''}`}
          />
          {amountErr && <FieldError message={amountErr} />}
        </div>
      </div>
    </div>
  );
}
