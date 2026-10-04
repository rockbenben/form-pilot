import React from 'react';

interface Props {
  /** Changing this remounts the boundary, so switching section clears an error. */
  resetKey: string;
  fallbackTitle: string;
  fallbackHint: string;
  t: (key: string) => string;
  /** The pane is broken, not the record — a backup is still reachable. */
  onExport?: () => void;
  children: React.ReactNode;
}

interface State {
  error: Error | null;
  copied: boolean;
}

/**
 * Keeps one failing section from taking the whole Dashboard with it.
 *
 * Without this, a single bad record in storage — a `drafts` value that is an
 * array where the store expects a Record, anything written by an older build
 * or a half-completed write — threw during render and React unmounted the
 * entire tree. The user got a black page: no header, no sidebar, no way to
 * navigate to a section that still worked, and nothing on screen saying what
 * had happened. Their profile was intact the whole time and they had no way to
 * reach it.
 *
 * The error is scoped to the content area, so the sidebar survives and the
 * next section the user picks remounts a fresh boundary.
 */
export default class SectionErrorBoundary extends React.Component<Props, State> {
  state: State = { error: null, copied: false };

  static getDerivedStateFromError(error: Error): State {
    return { error, copied: false };
  }

  componentDidUpdate(prev: Props) {
    if (prev.resetKey !== this.props.resetKey && this.state.error) {
      this.setState({ error: null });
    }
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('Section crashed:', error, info.componentStack);
  }

  private copyDiagnosis = async () => {
    const { error } = this.state;
    if (!error) return;
    try {
      await navigator.clipboard.writeText(`${error.message}\n${error.stack ?? ''}`);
      this.setState({ copied: true });
    } catch {
      // A clipboard that refuses is not worth an error state of its own: the
      // details below are selectable text either way.
    }
  };

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const { t } = this.props;
    return (
      <div className="rounded-lg border border-danger-line bg-danger-bg px-4 py-3">
        <p className="text-sm font-medium text-danger">{this.props.fallbackTitle}</p>
        <p className="mt-1 text-xs text-danger leading-relaxed">{this.props.fallbackHint}</p>
        {/* The raw exception used to sit in the same paragraph, aimed at whoever
            would debug it. Here it is one click away from useful and folded out
            of the way of everyone else. */}
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={this.copyDiagnosis}
            className="fp-focus rounded-full border border-line bg-canvas px-3 py-1 text-xs text-ink hover:bg-fill transition-colors"
          >
            {this.state.copied ? t('section.error.copied') : t('section.error.copy')}
          </button>
          {this.props.onExport && (
            <button
              type="button"
              onClick={this.props.onExport}
              className="fp-focus rounded-full border border-line bg-canvas px-3 py-1 text-xs text-ink hover:bg-fill transition-colors"
            >
              {t('status.export')}
            </button>
          )}
        </div>
        <details className="mt-2">
          <summary className="cursor-pointer text-[11px] text-danger">{t('section.error.details')}</summary>
          <pre className="mt-1 overflow-x-auto text-[11px] text-danger whitespace-pre-wrap">
            {error.message}
          </pre>
        </details>
      </div>
    );
  }
}
