import React, { useState, useRef, useCallback, useEffect } from 'react';
import { BoltIcon, SaveIcon, CloseIcon } from '@/lib/ui/icons';

interface FloatingToolbarProps {
  /** Called when user drags toolbar to a new position (delta from initial). */
  onPositionChange: (pos: { x: number; y: number }) => void;
  onFill: () => void;
  filling: boolean;
  fillResult: { filled: number; total: number } | null;
  onToggleResult: () => void;
  onToggleSaveMenu: () => void;
  saveMenuOpen: boolean;
  onToggleCloseMenu: () => void;
  closeMenuOpen: boolean;
  t: (key: string) => string;
}

export default function FloatingToolbar({
  onPositionChange,
  onFill,
  filling,
  fillResult,
  onToggleResult,
  onToggleSaveMenu,
  saveMenuOpen,
  onToggleCloseMenu,
  closeMenuOpen,
  t,
}: FloatingToolbarProps) {
  const [dragging, setDragging] = useState(false);
  // Track the last known screen position for delta calculations during drag
  const lastPos = useRef<{ x: number; y: number } | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const handleMouseDown = useCallback((e: React.MouseEvent) => {
    // Only drag on the container itself, not buttons
    if ((e.target as HTMLElement).closest('button')) return;
    setDragging(true);
    lastPos.current = { x: e.clientX, y: e.clientY };
    e.preventDefault();
  }, []);

  useEffect(() => {
    if (!dragging) return;

    const handleMouseMove = (e: MouseEvent) => {
      if (!lastPos.current) return;
      const dx = e.clientX - lastPos.current.x;
      const dy = lastPos.current.y - e.clientY; // inverted because bottom-anchored
      lastPos.current = { x: e.clientX, y: e.clientY };
      onPositionChange({ x: dx, y: dy });
    };

    const handleMouseUp = () => {
      setDragging(false);
      lastPos.current = null;
    };

    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);
    return () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
    };
  }, [dragging, onPositionChange]);

  const ratio = fillResult && fillResult.total > 0 ? fillResult.filled / fillResult.total : 0;

  return (
    <div
      ref={containerRef}
      className="fp-toolbar"
      data-dragging={dragging}
      onMouseDown={handleMouseDown}
    >
      <button
        className="fp-btn fp-btn-primary"
        onClick={(e) => {
          e.stopPropagation();
          if (!filling) onFill();
        }}
        disabled={filling}
        aria-busy={filling}
        title={t('toolbar.fill')}
      >
        <BoltIcon size={15} />
        {/* Both readings occupy the same grid cell, so the button is as wide as
            the wider of the two and swapping them mid-fill never moves the
            toolbar. The label used to become a bare 「…」 that no dictionary
            contained. */}
        <span style={{ display: 'grid', textAlign: 'start' }}>
          <span style={{ gridArea: '1 / 1', visibility: filling ? 'hidden' : 'visible' }}>{t('toolbar.fill')}</span>
          <span style={{ gridArea: '1 / 1', visibility: filling ? 'visible' : 'hidden' }}>{t('popup.filling')}</span>
        </span>
      </button>

      {/* The tally is a reading, not a verdict: it used to wear a warning
          triangle whenever anything was missing, so a normal 8/11 read as an
          error. The bar is the same green/amber/blue language as the popup's. */}
      <button
        className="fp-chip fp-chip-clickable"
        onClick={(e) => {
          e.stopPropagation();
          if (fillResult) onToggleResult();
        }}
        disabled={!fillResult}
        title={fillResult ? t('toolbar.result') : t('popup.filling')}
      >
        {fillResult ? (
          <>
            <span
              aria-hidden
              style={{
                display: 'inline-flex', width: 22, height: 8, borderRadius: 999,
                background: 'var(--fp-empty)', overflow: 'hidden', flex: 'none',
              }}
            >
              <span style={{ display: 'block', width: `${Math.round(ratio * 100)}%`, background: 'var(--fp-filled)' }} />
            </span>
            {fillResult.filled}/{fillResult.total}
          </>
        ) : (
          <span aria-hidden style={{ opacity: .5 }}>—</span>
        )}
      </button>

      <button
        className="fp-icon-btn"
        style={saveMenuOpen ? { background: 'var(--fp-fill)', color: 'var(--fp-ink)' } : undefined}
        aria-haspopup="menu"
        aria-expanded={saveMenuOpen}
        onMouseDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          onToggleSaveMenu();
        }}
        title={t('toolbar.save')}
      >
        <SaveIcon size={16} />
      </button>
      <button
        className="fp-icon-btn"
        style={closeMenuOpen ? { background: 'var(--fp-fill)', color: 'var(--fp-ink)' } : undefined}
        aria-haspopup="menu"
        aria-expanded={closeMenuOpen}
        onMouseDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          onToggleCloseMenu();
        }}
        title={t('toolbar.close')}
      >
        <CloseIcon size={16} />
      </button>
    </div>
  );
}
