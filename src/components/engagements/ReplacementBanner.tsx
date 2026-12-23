'use client';

import { useState } from 'react';
import { AlertTriangle, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { requestReplacement } from '@/lib/stellar/contract';
import { useAuthStore } from '@/lib/hooks/use-auth-store';
import { toReadableError } from '@/lib/utils/toast-error';
import { useTranslations } from '@/lib/i18n';
import type { Engagement } from '@/types';

interface Props {
  engagement: Engagement;
  userRole: string;
  onUpdate: () => void;
}

const NETWORK = process.env.NEXT_PUBLIC_STELLAR_NETWORK ?? 'testnet';
const explorerUrl = (txHash: string) =>
  NETWORK === 'mainnet'
    ? `https://stellar.expert/explorer/public/tx/${txHash}`
    : `https://stellar.expert/explorer/testnet/tx/${txHash}`;

export function ReplacementBanner({ engagement, userRole, onUpdate }: Props) {
  const t = useTranslations();
  const { address } = useAuthStore();
  const [loading, setLoading] = useState(false);

  const handleRequestReplacement = async () => {
    if (!address || loading) return;
    setLoading(true);
    try {
      const txHash = await requestReplacement({ callerAddress: address, engagementId: engagement.id });
      onUpdate();
      toast.success(t('engagement.replacement.toastTitle'), {
        description: t('engagement.replacement.toastBody'),
        action: {
          label: t('engagement.replacement.viewOnExplorer'),
          onClick: () => window.open(explorerUrl(txHash), '_blank'),
        },
      });
    } catch (err: any) {
      toast.error(toReadableError(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mb-5 p-4 rounded-xl bg-amber-50 border border-amber-100 flex items-start gap-3">
      <AlertTriangle className="w-4 h-4 text-amber-500 flex-shrink-0 mt-0.5" />
      <div className="flex-1">
        <p className="text-sm font-medium text-amber-800 mb-1">
          {t('engagement.replacement.title')}
        </p>
        <p className="text-xs text-amber-700 leading-relaxed">
          {t('engagement.replacement.body')}{' '}
          {userRole === 'recruiter'
            ? t('engagement.replacement.recruiterHint')
            : t('engagement.replacement.waitingHint')}
        </p>
        {userRole === 'company' && engagement.status === 'Active' && (
          <button
            onClick={handleRequestReplacement}
            disabled={loading}
            className="btn-secondary text-xs mt-3"
          >
            {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <AlertTriangle className="w-3.5 h-3.5" />}
            {t('engagement.replacement.request')}
          </button>
        )}
      </div>
    </div>
  );
}
