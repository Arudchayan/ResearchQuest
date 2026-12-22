/** Matches a result span by its whole text, however highlighting splits it. */
export const fullText = (text: string) => (_: string, element: Element | null) =>
  element?.tagName === "SPAN" && element.textContent === text;
