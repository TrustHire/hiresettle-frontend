'use client';

import { AlertCircle, Loader2, ShieldCheck } from 'lucide-react';
import type { FederatedAddressState } from '@/lib/hooks/use-federated-address';

/** Shows the federation lookup progress / resolved G… address under an address input. */
export function FederationStatus({ state }: { state: FederatedAddressState }) {
  if (!state.isFederated) return null;
  if (state.resolving) {
    return (
      <p className="mt-1 flex items-center gap-1 text-xs text-gray-400">
        <Loader2 className="w-3 h-3 animate-spin flex-shrink-0" />
        Resolving federation address…
      </p>
    );
  }
  if (!state.resolved) return null;
  return (
    <p className="mt-1 flex items-start gap-1 text-xs text-green-700">
      <ShieldCheck className="w-3 h-3 mt-0.5 flex-shrink-0" />
      <span>
        Resolves to <span className="font-mono break-all">{state.resolved}</span>
      </span>
    </p>
  );
}

/** Review-step address: shows the federation name alongside the resolved key. */
export function ReviewAddress({ input, resolved }: { input: string; resolved: string }) {
  const typed = input.trim();
  return (
    <span className="font-mono text-xs break-all">
      {resolved}
      {typed !== resolved && (
        <span className="block font-sans text-gray-400">{typed}</span>
      )}
    </span>
  );
}

export function FieldError({ message }: { message: string }) {
  return (
    <p role="alert" className="mt-1 flex items-center gap-1 text-xs text-red-600">
      <AlertCircle className="w-3 h-3 flex-shrink-0" />
      {message}
    </p>
  );
}

export function ReviewRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4">
      <dt className="text-xs text-gray-400 flex-shrink-0 w-32">{label}</dt>
      <dd className="text-xs text-gray-900 text-right min-w-0">{value}</dd>
    </div>
  );
}

/** Red error box shown above the form / review step after a failed action. */
export function SubmitErrorBox({ message }: { message: string }) {
  return (
    <div className="mb-5 p-4 rounded-xl bg-red-50 border border-red-100 flex gap-3">
      <AlertCircle className="w-4 h-4 text-red-500 flex-shrink-0 mt-0.5" />
      <p className="text-sm text-red-700">{message}</p>
    </div>
  );
}
