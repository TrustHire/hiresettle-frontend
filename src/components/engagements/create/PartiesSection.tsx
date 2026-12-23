'use client';

import type { FederatedAddressState } from '@/lib/hooks/use-federated-address';
import type { UniquenessErrors } from '@/lib/utils/engagement-validation';
import { FederationStatus, FieldError } from './shared';

interface Props {
  companyAddress: string | null;
  recruiterAddress: string;
  arbiterAddress: string;
  onRecruiterChange: (value: string) => void;
  onArbiterChange: (value: string) => void;
  recruiterFederation: FederatedAddressState;
  arbiterFederation: FederatedAddressState;
  recruiterError: string | null;
  arbiterError: string | null;
  uniquenessErrors: UniquenessErrors;
}

/** Company (read-only), recruiter and arbiter address inputs. */
export function PartiesSection({
  companyAddress,
  recruiterAddress,
  arbiterAddress,
  onRecruiterChange,
  onArbiterChange,
  recruiterFederation,
  arbiterFederation,
  recruiterError,
  arbiterError,
  uniquenessErrors,
}: Props) {
  return (
    <div className="card p-5">
      <h2 className="text-sm font-semibold text-gray-900 mb-4">Parties</h2>
      <div className="space-y-4">
        <div>
          <label className="label">Your address (company)</label>
          <input value={companyAddress ?? ''} readOnly
            className="input bg-gray-50 text-gray-500 font-mono text-xs" />
        </div>

        <div>
          <label className="label">Recruiter Stellar address <span className="text-red-500">*</span></label>
          <input
            placeholder="G... or name*domain.com"
            value={recruiterAddress}
            onChange={(e) => onRecruiterChange(e.target.value)}
            aria-invalid={!!(recruiterError || uniquenessErrors.recruiter)}
            className={`input font-mono text-xs ${
              (recruiterError || uniquenessErrors.recruiter) ? 'border-red-400 focus:ring-red-300' : ''
            }`}
          />
          <FederationStatus state={recruiterFederation} />
          {recruiterError    && <FieldError message={recruiterError} />}
          {!recruiterError && uniquenessErrors.recruiter && <FieldError message={uniquenessErrors.recruiter} />}
        </div>

        <div>
          <label className="label">Arbiter Stellar address <span className="text-red-500">*</span></label>
          <input
            placeholder="G... or name*domain.com"
            value={arbiterAddress}
            onChange={(e) => onArbiterChange(e.target.value)}
            aria-invalid={!!(arbiterError || uniquenessErrors.arbiter)}
            className={`input font-mono text-xs ${
              (arbiterError || uniquenessErrors.arbiter) ? 'border-red-400 focus:ring-red-300' : ''
            }`}
          />
          <FederationStatus state={arbiterFederation} />
          {arbiterError    && <FieldError message={arbiterError} />}
          {!arbiterError && uniquenessErrors.arbiter && <FieldError message={uniquenessErrors.arbiter} />}
          <p className="text-xs text-gray-400 mt-1">Resolves disputes between company and recruiter.</p>
        </div>
      </div>
    </div>
  );
}
