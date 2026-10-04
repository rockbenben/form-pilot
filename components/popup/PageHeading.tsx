import React from 'react';

/**
 * The name of the page you are on, at the top of the pane.
 *
 * Chrome's settings panes all do this; ours said it only in the left nav, so
 * eight of the nine panes opened with no heading at all — a screen reader found
 * no `h1`–`h4` anywhere in the content area, and the small uppercase group
 * labels below read as the page title.
 */
export default function PageHeading({ title, hint }: { title: string; hint?: string }) {
  return (
    <header className="mb-5">
      <h2 className="text-xl font-semibold text-ink">{title}</h2>
      {hint ? <p className="mt-1 text-sm text-ink2">{hint}</p> : null}
    </header>
  );
}
