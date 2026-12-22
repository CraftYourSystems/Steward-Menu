import type { ComponentProps } from 'react';

type AlertTone = 'success' | 'warning' | 'danger';

const TONE_CLASSES: Record<AlertTone, string> = {
  success: 'border-success',
  warning: 'border-warning',
  danger: 'border-danger',
};

/**
 * A notice on a white surface. The edge shows the tone, so the text must say
 * what happened. The caller sets `role`: only it knows how urgent the news is.
 */
export function Alert({
  tone,
  className = '',
  ...props
}: ComponentProps<'div'> & { tone: AlertTone }) {
  return (
    <div
      className={`rounded-2xl border border-l-4 bg-surface px-4 py-3 text-sm text-text ${TONE_CLASSES[tone]} ${className}`}
      {...props}
    />
  );
}
