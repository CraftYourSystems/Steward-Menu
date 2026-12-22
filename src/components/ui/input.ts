/** Classes of a text field. The caller adds its height, and links the error text to the field. */
export function inputClasses(invalid = false): string {
  const edge = invalid
    ? 'border-danger'
    : 'border-border-control not-disabled:hover:border-brand focus:border-brand';
  return `w-full rounded-xl border-[1.5px] bg-surface px-4 text-base text-text disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-text ${edge}`;
}
