import React, { useRef, useState } from 'react';
import { IMPORT_ACCEPT } from '@/lib/import/import-file';
import { UploadIcon } from '@/lib/ui/icons';

interface DropImportZoneProps {
  loading: boolean;
  title: string;
  subtitle?: string;
  error?: string;
  variant?: 'inline' | 'compact' | 'dialog';
  onFile: (file: File) => void;
}

export default function DropImportZone({
  loading,
  title,
  subtitle,
  error,
  variant = 'compact',
  onFile,
}: DropImportZoneProps) {
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const btnClasses =
    variant === 'inline'
      ? `fp-focus w-full rounded-xl border-2 border-dashed py-6 px-5 flex flex-col sm:flex-row items-center justify-center gap-3 text-center sm:text-start transition-colors ${
          dragging ? 'border-primary bg-tint text-link' : 'border-primary/35 bg-tint/60 hover:border-primary hover:bg-tint'
        }`
      : `fp-focus w-full rounded-xl border-2 border-dashed ${variant === 'dialog' ? 'py-8' : 'py-6'} px-4 flex flex-col items-center justify-center gap-2 text-center transition-colors ${
          dragging ? 'border-primary bg-tint text-link' : 'border-line bg-sunken/70 hover:border-primary hover:bg-tint/50'
        } ${loading ? 'opacity-60 cursor-wait' : 'cursor-pointer'}`;

  return (
    <div>
      <div
        onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          const file = e.dataTransfer.files?.[0];
          if (file && !loading) onFile(file);
        }}
      >
        <button type="button" disabled={loading} onClick={() => inputRef.current?.click()} className={btnClasses}>
          <span className={`${variant === 'inline' ? 'w-10 h-10 bg-canvas shadow-xs shrink-0' : 'w-9 h-9 bg-tint'} rounded-full text-link inline-flex items-center justify-center`}>
            <UploadIcon size={18} />
          </span>
          {variant === 'inline' ? (
            <span className="min-w-0">
              <span className="block text-sm font-semibold text-ink">{title}</span>
              {subtitle && <span className="block text-xs text-ink2 mt-0.5">{subtitle}</span>}
            </span>
          ) : (
            <>
              <span className="text-xs font-semibold text-ink">{title}</span>
              {subtitle && <span className="text-[11px] text-ink3">{subtitle}</span>}
            </>
          )}
        </button>
      </div>
      <input
        ref={inputRef}
        type="file"
        accept={IMPORT_ACCEPT}
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file && !loading) onFile(file);
        }}
      />
      {error && (
        <p className="mt-2 text-xs text-danger bg-danger-bg border border-danger-line rounded-xl px-3 py-2 break-words" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
