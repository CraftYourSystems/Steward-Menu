import type { ButtonHTMLAttributes } from 'react';

/**
 * `primary` (Coral, one per screen area), `payment` (Cocoa, payment actions
 * only), `secondary` (outlined), `soft` (repeated actions such as "+ Add") and
 * `link` (the least important actions, underlined text).
 * Colour never transitions, only the press scale: a mid-transition colour once
 * failed axe contrast.
 */
type ButtonVariant = 'primary' | 'payment' | 'secondary' | 'soft' | 'link';
type ButtonSize = 'md' | 'sm';

/** The disabled fill is the page colour, so a button without a border needs an edge to stay visible. */
const DISABLED_FILL = 'disabled:bg-disabled';
const DISABLED_EDGE = `${DISABLED_FILL} disabled:inset-ring disabled:inset-ring-border-control`;

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary: `bg-action text-action-contrast not-disabled:hover:bg-action-hover ${DISABLED_EDGE}`,
  payment: `bg-payment text-payment-contrast not-disabled:hover:bg-payment-hover ${DISABLED_EDGE}`,
  secondary: `border-[1.5px] border-border-control bg-surface text-text not-disabled:hover:bg-accent-subtle ${DISABLED_FILL}`,
  soft: `border-[1.5px] border-border-control bg-accent-subtle text-brand not-disabled:hover:bg-accent ${DISABLED_FILL}`,
  link: 'text-link underline underline-offset-4 not-disabled:hover:text-brand',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  md: 'min-h-12 rounded-2xl px-6 text-base font-bold tracking-[0.01em]',
  sm: 'min-h-11 rounded-xl px-4 text-sm font-bold tracking-[0.01em]',
};

/** Classes of a button, for links that look like one (navigation stays a link). */
export function buttonClasses(variant: ButtonVariant = 'primary', size: ButtonSize = 'md'): string {
  return `inline-flex items-center justify-center gap-2 transition-transform motion-safe:active:scale-[0.98] disabled:cursor-not-allowed ${SIZE_CLASSES[size]} ${VARIANT_CLASSES[variant]}`;
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** The label says what is under way, so it stays easy to read while disabled. */
  pending?: boolean;
};

export function Button({
  variant = 'primary',
  size = 'md',
  pending = false,
  className = '',
  type = 'button',
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={`${buttonClasses(variant, size)} ${pending ? 'disabled:text-text-muted' : 'disabled:text-disabled-text'} ${className}`}
      {...props}
    />
  );
}
