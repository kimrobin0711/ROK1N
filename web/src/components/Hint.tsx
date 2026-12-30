/** Kompakter Hinweis: Info-Symbol, Text als Tooltip (statt Erklärtext in der normalen Ansicht) */
export function Hint({ text }: { text: string }) {
  return <span className="hint-i" tabIndex={0} role="note" aria-label={text} title={text}>i</span>;
}
