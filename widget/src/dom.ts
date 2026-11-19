/**
 * Tiny DOM builder. Children that are strings become text nodes (Node.append never parses
 * HTML), so dynamic content can't turn into markup. There is deliberately no way to set
 * innerHTML through this helper.
 */
export type Child = Node | string | null | undefined | false;

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs?: Record<string, string> | null,
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (attrs) for (const k in attrs) el.setAttribute(k, attrs[k]);
  for (const c of children) if (c) el.append(c);
  return el;
}
