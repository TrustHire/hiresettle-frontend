'use client';

import { useState, useRef, useCallback, DragEvent, ChangeEvent, MouseEvent } from 'react';
import { Upload, FileText, X, ExternalLink, Loader2, AlertCircle, AlertTriangle } from 'lucide-react';
import { uploadApi } from '@/lib/api/services';
import { cn, formatFileSize, isUnsafeProofFile } from '@/lib/utils';
import { useTranslations } from '@/lib/i18n';
import type { ProofMetadata } from '@/types';

const IPFS_GATEWAY = process.env.NEXT_PUBLIC_IPFS_GATEWAY ?? 'https://ipfs.io';

interface Props {
  onHashReady: (hash: string, metadata?: ProofMetadata) => void;
  onCancel: () => void;
  disabled?: boolean;
}

type UploadState =
  | { status: 'idle' }
  | { status: 'uploading'; progress: number; fileName: string }
  | { status: 'done'; cid: string; metadata: ProofMetadata }
  | { status: 'error'; message: string };

export function ProofSubmitForm({ onHashReady, onCancel, disabled }: Props) {
  const t = useTranslations();
  const [uploadState, setUploadState] = useState<UploadState>({ status: 'idle' });
  const [manualHash, setManualHash] = useState('');
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const upload = useCallback(async (file: File) => {
    setUploadState({ status: 'uploading', progress: 0, fileName: file.name });
    try {
      const { cid } = await uploadApi.uploadProof(file, (pct) => {
        setUploadState({ status: 'uploading', progress: pct, fileName: file.name });
      });
      setUploadState({
        status: 'done',
        cid,
        metadata: { fileName: file.name, fileSize: file.size, fileType: file.type },
      });
      setManualHash(''); // clear manual field — CID takes precedence
    } catch (err: any) {
      setUploadState({
        status: 'error',
        message: err?.response?.data?.message ?? err?.message ?? t('milestone.proofForm.uploadFailed'),
      });
    }
  }, [t]);

  const handleFiles = useCallback((files: FileList | null) => {
    if (!files?.length) return;
    upload(files[0]);
  }, [upload]);

  const onDrop = useCallback((e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragOver(false);
    handleFiles(e.dataTransfer.files);
  }, [handleFiles]);

  const onDragOver = (e: DragEvent<HTMLDivElement>) => { e.preventDefault(); setDragOver(true); };
  const onDragLeave = () => setDragOver(false);

  const resolvedHash =
    uploadState.status === 'done'
      ? `ipfs://${uploadState.cid}`
      : manualHash.trim();

  const resolvedMetadata =
    uploadState.status === 'done' ? uploadState.metadata : undefined;

  const canSubmit = !!resolvedHash && !disabled && uploadState.status !== 'uploading';

  return (
    <div className="w-full space-y-3">
      {/* Drop zone — hidden once a CID is ready */}
      {uploadState.status !== 'done' && (
        <div
          role="button"
          tabIndex={0}
          aria-label={t('milestone.proofForm.uploadLabel')}
          onClick={() => fileInputRef.current?.click()}
          onKeyDown={(e) => e.key === 'Enter' && fileInputRef.current?.click()}
          onDrop={onDrop}
          onDragOver={onDragOver}
          onDragLeave={onDragLeave}
          className={cn(
            'relative border-2 border-dashed rounded-lg p-5 text-center cursor-pointer transition-colors',
            dragOver
              ? 'border-brand-500 bg-brand-50'
              : 'border-gray-200 hover:border-brand-400 hover:bg-gray-50',
            uploadState.status === 'uploading' && 'pointer-events-none opacity-60',
          )}
        >
          <input
            ref={fileInputRef}
            type="file"
            className="sr-only"
            onChange={(e: ChangeEvent<HTMLInputElement>) => handleFiles(e.target.files)}
            accept="*/*"
          />

          {uploadState.status === 'uploading' ? (
            <UploadProgress
              progress={uploadState.progress}
              fileName={uploadState.fileName}
            />
          ) : (
            <div className="flex flex-col items-center gap-1.5 text-gray-400 select-none">
              <Upload className="w-6 h-6" />
              <p className="text-xs">
                {t('milestone.proofForm.dropPrompt')}{' '}
                <span className="text-brand-600 underline">{t('milestone.proofForm.browse')}</span>
              </p>
              <p className="text-[10px]">{t('milestone.proofForm.hint')}</p>
            </div>
          )}
        </div>
      )}

      {/* Upload error */}
      {uploadState.status === 'error' && (
        <div className="flex items-center gap-2 text-xs text-red-600 bg-red-50 rounded-md px-3 py-2">
          <AlertCircle className="w-3.5 h-3.5 flex-shrink-0" />
          {uploadState.message}
          <button
            onClick={() => setUploadState({ status: 'idle' })}
            className="ml-auto text-red-400 hover:text-red-600"
            aria-label={t('milestone.proofForm.dismissError')}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* CID preview */}
      {uploadState.status === 'done' && (
        <CidPreview
          cid={uploadState.cid}
          metadata={uploadState.metadata}
          onReset={() => setUploadState({ status: 'idle' })}
        />
      )}

      {/* Manual hash fallback */}
      {uploadState.status !== 'done' && (
        <div className="space-y-1">
          <label className="text-[10px] text-gray-400 uppercase tracking-wide">
            {t('milestone.proofForm.manualLabel')}
          </label>
          <input
            type="text"
            placeholder={t('milestone.proofForm.manualPlaceholder')}
            value={manualHash}
            onChange={(e) => setManualHash(e.target.value)}
            disabled={uploadState.status === 'uploading' || disabled}
            className="input w-full text-xs font-mono"
          />
        </div>
      )}

      {/* Action buttons */}
      <div className="flex gap-2">
        <button
          onClick={() => onHashReady(resolvedHash, resolvedMetadata)}
          disabled={!canSubmit}
          className="btn-primary text-xs flex-1"
        >
          {t('milestone.proofForm.submit')}
        </button>
        <button onClick={onCancel} className="btn-ghost text-xs">
          {t('milestone.proofForm.cancel')}
        </button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Sub-components
// ---------------------------------------------------------------------------

function UploadProgress({ progress, fileName }: { progress: number; fileName: string }) {
  return (
    <div className="flex flex-col items-center gap-2 w-full">
      <div className="flex items-center gap-2 text-xs text-gray-500">
        <Loader2 className="w-3.5 h-3.5 animate-spin" />
        <span className="truncate max-w-[180px]">{fileName}</span>
        <span className="ml-auto tabular-nums">{progress}%</span>
      </div>
      <div className="w-full bg-gray-100 rounded-full h-1.5 overflow-hidden">
        <div
          className="h-full bg-brand-500 transition-all duration-200"
          style={{ width: `${progress}%` }}
          role="progressbar"
          aria-valuenow={progress}
          aria-valuemin={0}
          aria-valuemax={100}
        />
      </div>
    </div>
  );
}

function CidPreview({
  cid, metadata, onReset,
}: {
  cid: string;
  metadata: ProofMetadata;
  onReset: () => void;
}) {
  const t = useTranslations();
  const url = `${IPFS_GATEWAY}/ipfs/${cid}`;
  const short = `${cid.slice(0, 16)}…${cid.slice(-6)}`;
  const unsafe = isUnsafeProofFile(metadata.fileName, metadata.fileType);

  const handleOpen = (e: MouseEvent<HTMLAnchorElement>) => {
    if (!unsafe) return;
    e.preventDefault();
    const ok = window.confirm(
      t('milestone.proofForm.unsafeConfirm', {
        fileName: metadata.fileName,
        fileType: metadata.fileType || t('milestone.proofForm.unknownType'),
      }),
    );
    if (ok) window.open(url, '_blank', 'noopener,noreferrer');
  };

  return (
    <div className="bg-green-50 border border-green-200 rounded-lg px-3 py-2.5 text-xs">
      <div className="flex items-start gap-2">
        <FileText className="w-4 h-4 text-green-600 flex-shrink-0 mt-0.5" />
        <div className="flex-1 min-w-0">
          <p className="font-medium text-green-800 truncate">{metadata.fileName}</p>
          <p className="text-[10px] text-gray-500">
            {formatFileSize(metadata.fileSize)} · {metadata.fileType || t('milestone.proofForm.unknownType')}
          </p>
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            onClick={handleOpen}
            className="font-mono text-brand-600 hover:underline flex items-center gap-0.5"
            title={cid}
          >
            {short}
            <ExternalLink className="w-3 h-3 flex-shrink-0" />
          </a>
        </div>
        <button
          onClick={onReset}
          className="text-green-400 hover:text-green-600"
          aria-label={t('milestone.proofForm.removeFile')}
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {unsafe && (
        <div className="mt-2 flex items-start gap-1.5 text-[10px] text-amber-700 bg-amber-50 border border-amber-200 rounded px-2 py-1.5">
          <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0" />
          <span>{t('milestone.proofForm.unsafeWarning')}</span>
        </div>
      )}
    </div>
  );
}
