import { fireEvent, screen } from "@testing-library/react";

/** Open a header or inspector menu and choose an item, through one submenu if `path` has two names. */
export function chooseFromMenu(trigger: string | RegExp, ...path: string[]): void {
  fireEvent.keyDown(screen.getByRole("button", { name: trigger }), { key: "Enter" });
  path.forEach((name, index) => {
    const item = screen.getByRole("menuitem", { name });
    if (index < path.length - 1) fireEvent.keyDown(item, { key: "ArrowRight" });
    else fireEvent.click(item);
  });
}
