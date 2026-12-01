import React, { useEffect, useRef } from 'react';
import { SaveIcon, UploadIcon, BookmarkIcon } from '@/lib/ui/icons';
import { useMenuKeys } from '@/lib/ui/menu-keys';

interface SaveMenuProps {
  t: (key: string) => string;
  hasActiveResume: boolean;
  onSaveDraft: () => void;
  onWriteBack: () => void;
  onSaveMemory: () => void;
  onClose: () => void;
}

export default function SaveMenu({
  t, hasActiveResume, onSaveDraft, onWriteBack, onSaveMemory, onClose,
}: SaveMenuProps) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      const path = typeof e.composedPath === 'function' ? e.composedPath() : [e.target];
      if (ref.current && path.includes(ref.current)) return;
      onClose();
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [onClose]);

  useMenuKeys(ref, onClose);

  return (
    <div ref={ref} className="fp-menu" role="menu" style={{ top: '100%', insetInlineStart: 0, marginTop: 8 }}>
      <button role="menuitem" className="fp-menu-item" onClick={(e) => { e.stopPropagation(); onSaveDraft(); }}>
        <span style={{ color: 'var(--fp-primary)', display: 'inline-flex', flex: 'none' }}><SaveIcon size={16} /></span>
        <span className="fp-menu-item-body">
          <span className="fp-menu-item-title">{t('capture.menu.draft')}</span>
          <span className="fp-menu-item-desc">{t('capture.menu.draft.desc')}</span>
        </span>
      </button>
      <button
        role="menuitem"
        className="fp-menu-item"
        disabled={!hasActiveResume}
        title={!hasActiveResume ? t('capture.toast.noActiveResume') : undefined}
        onClick={(e) => { e.stopPropagation(); if (hasActiveResume) onWriteBack(); }}
      >
        <span style={{ color: 'var(--fp-primary)', display: 'inline-flex', flex: 'none' }}><UploadIcon size={16} /></span>
        <span className="fp-menu-item-body">
          <span className="fp-menu-item-title">{t('capture.menu.writeback')}</span>
          <span className="fp-menu-item-desc">{t('capture.menu.writeback.desc')}</span>
        </span>
      </button>
      <button role="menuitem" className="fp-menu-item" onClick={(e) => { e.stopPropagation(); onSaveMemory(); }}>
        <span style={{ color: 'var(--fp-primary)', display: 'inline-flex', flex: 'none' }}><BookmarkIcon size={16} /></span>
        <span className="fp-menu-item-body">
          <span className="fp-menu-item-title">{t('capture.menu.memory')}</span>
          <span className="fp-menu-item-desc">{t('capture.menu.memory.desc')}</span>
        </span>
      </button>
    </div>
  );
}
