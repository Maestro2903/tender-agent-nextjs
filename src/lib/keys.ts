/** Whether a key press belongs to a field someone is typing in. */
export const typing = (target: EventTarget | null) => {
  const el = target as HTMLElement | null;
  return !!el?.tagName && (/^(input|textarea|select)$/i.test(el.tagName) || el.isContentEditable);
};
