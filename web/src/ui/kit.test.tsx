import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { vi } from "vitest";
import { Drawer, MenuButton } from "./kit";

const at = (left: number, top: number, width: number, height: number) =>
  ({ left, top, width, height, right: left + width, bottom: top + height }) as DOMRect;

test("a menu stops above the sticky Compare bar: opened upwards when the bar leaves too little room below", async () => {
  // jsdom's window is 1024 x 768; the bar takes its bottom 160 px, as when it wraps to three lines
  const rects: Record<string, DOMRect> = { "compare-bar": at(0, 608, 1024, 160), menu: at(600, 500, 140, 34), "menu-pop": at(580, 540, 160, 200) };
  const rect = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect")
    .mockImplementation(function (this: HTMLElement) { return rects[this.className.split(" ")[0]] ?? at(0, 0, 0, 0); });
  render(<><MenuButton label="Mapping"><p>names</p></MenuButton><div className="compare-bar">Compare</div></>);
  await userEvent.click(screen.getByRole("button", { name: "Mapping" }));
  const pop = screen.getByText("names").parentElement!;
  expect([pop.style.top, pop.style.bottom]).toEqual(["auto", "calc(100% + 6px)"]);
  rect.mockRestore();
});

test("a menu closes when focus leaves it by Tab, and when the window changes size", async () => {
  render(<><MenuButton label="Mapping"><button type="button">inside</button></MenuButton><button type="button">after</button></>);
  await userEvent.click(screen.getByRole("button", { name: "Mapping" }));
  await userEvent.click(screen.getByRole("button", { name: "inside" }));
  await userEvent.tab();
  expect(screen.queryByRole("button", { name: "inside" })).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: "Mapping" }));
  window.dispatchEvent(new Event("resize"));
  await waitFor(() => expect(screen.queryByRole("button", { name: "inside" })).toBeNull());
});

test("a drawer opened inside a card is drawn on the page's .app, and focus goes back to its opener on close", async () => {
  function Card() {
    const [open, setOpen] = useState(false);
    return <div className="card"><button type="button" onClick={() => setOpen(true)}>Preview</button>
      {open && <Drawer title="Preview of A" onClose={() => setOpen(false)}><p>rows</p></Drawer>}</div>;
  }
  render(<div className="app"><main className="page"><Card /></main></div>);
  await userEvent.click(screen.getByRole("button", { name: "Preview" }));
  const drawer = screen.getByRole("dialog", { name: "Preview of A" });
  expect(drawer.parentElement).toBe(document.querySelector(".app"));     // not inside the card
  await userEvent.click(screen.getByRole("button", { name: "Close" }));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Preview" }));
  cleanup();
});
