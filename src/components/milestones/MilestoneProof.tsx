'use client';

import { AlertTriangle, ExternalLink } from 'lucide-react';
import { useTranslations } from '@/lib/i18n';
import { formatFileSize, isUnsafeProofFile } from '@/lib/utils';
import type { Milestone } from '@/types';

/** Proof hash link plus file metadata and an unsafe-file warning. */
export function MilestoneProof({ milestone }: { milestone: Milestone }) {
  const t = useTranslations();
  if (!milestone.proofHash) return null;

  const proofMetadata = milestone.proofMetadata ?? null;
  const unsafeProof   = isUnsafeProofFile(proofMetadata?.fileName, proofMetadata?.fileType);
  const proofUrl      = milestone.proofHash.startsWith('ipfs://')
    ? `https://ipfs.io/ipfs/${milestone.proofHash.replace('ipfs://', '')}`
    : milestone.proofHash;

  return (
    <div className="mb-2">
      <div className="flex items-center gap-1.5">
        <span className="text-xs text-gray-400">{t('milestone.proof.label')}</span>
        <a
          href={proofUrl}
          target="_blank"
          rel="noreferrer"
          onClick={(e) => {
            if (!unsafeProof) return;
            e.preventDefault();
            if (window.confirm(t('milestone.proof.unsafeConfirm'))) {
              window.open(proofUrl, '_blank', 'noopener,noreferrer');
            }
          }}
          className="text-xs text-brand-600 hover:underline font-mono truncate max-w-xs flex items-center gap-1"
        >
          {milestone.proofHash}
          <ExternalLink className="w-3 h-3 flex-shrink-0" />
        </a>
      </div>

      {proofMetadata && (
        <p className="text-[10px] text-gray-500 mt-0.5 truncate">
          {proofMetadata.fileName} · {formatFileSize(proofMetadata.fileSize)} · {proofMetadata.fileType || t('milestone.proof.unknownType')}
        </p>
      )}

      {unsafeProof && (
        <div className="mt-1 flex items-start gap-1.5 text-[10px] text-amber-700 bg-amber-50 border border-amber-200 rounded px-2 py-1.5">
          <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0" />
          <span>{t('milestone.proof.unsafeWarning')}</span>
        </div>
      )}
    </div>
  );
}
