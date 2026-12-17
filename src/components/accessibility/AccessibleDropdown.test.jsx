import React from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Button } from "antd";
import AccessibleDropdown from "./AccessibleDropdown";

/**
 * The course page's "More options" menu could be opened from the keyboard but not used: focus
 * stayed on the button, ArrowDown did nothing and Tab closed it (independent review, 2026-12-16).
 */
function Page({ onMove }) {
  return (
    <AccessibleDropdown
      trigger={["click"]}
      menu={{
        items: [
          { key: "rename", label: "Rename" },
          { key: "move", label: "Move", onClick: onMove },
        ],
      }}
    >
      <Button aria-label="More options">…</Button>
    </AccessibleDropdown>
  );
}

describe("AccessibleDropdown", () => {
  it("is a menu button that says whether its menu is open", async () => {
    render(<Page />);
    const button = screen.getByRole("button", { name: "More options" });
    expect(button).toHaveAttribute("aria-haspopup", "menu");
    expect(button).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(button);
    await waitFor(() => expect(button).toHaveAttribute("aria-expanded", "true"));
    const menu = await screen.findByRole("menu");
    expect(button).toHaveAttribute("aria-controls", menu.id);
  });

  it("moves focus to the first item when the menu opens", async () => {
    render(<Page />);
    fireEvent.click(screen.getByRole("button", { name: "More options" }));
    const first = await screen.findByRole("menuitem", { name: "Rename" });
    await waitFor(() => expect(document.activeElement).toBe(first));
  });

  it("puts focus back on the button before an item's action runs", async () => {
    let focusDuringAction = null;
    const onMove = vi.fn(() => {
      focusDuringAction = document.activeElement;
    });
    render(<Page onMove={onMove} />);
    const button = screen.getByRole("button", { name: "More options" });
    fireEvent.click(button);
    fireEvent.click(await screen.findByRole("menuitem", { name: "Move" }));
    expect(onMove).toHaveBeenCalled();
    expect(focusDuringAction).toBe(button); // a dialog opened here returns focus to the button
  });

  it("closes the menu when an item is clicked, with or without its own action (D-3)", async () => {
    const onMove = vi.fn();
    render(<Page onMove={onMove} />);
    const button = screen.getByRole("button", { name: "More options" });
    for (const name of ["Move", "Rename"]) {
      fireEvent.click(button);
      await waitFor(() => expect(button).toHaveAttribute("aria-expanded", "true"));
      fireEvent.click(await screen.findByRole("menuitem", { name }));
      await waitFor(() => expect(button).toHaveAttribute("aria-expanded", "false"));
      // the next press opens it again (before the fix every second press only closed it)
    }
    expect(onMove).toHaveBeenCalledTimes(1);
  });

  it("tells a page that controls the menu that it closed", async () => {
    const onOpenChange = vi.fn();
    function Controlled() {
      const [open, setOpen] = React.useState(false);
      return (
        <AccessibleDropdown
          trigger={["click"]}
          open={open}
          onOpenChange={(next, info) => { onOpenChange(next, info); setOpen(next); }}
          menu={{ items: [{ key: "rename", label: "Rename" }, { key: "move", label: "Move", onClick: () => {} }] }}
        >
          <Button aria-label="More options">…</Button>
        </AccessibleDropdown>
      );
    }
    render(<Controlled />);
    const button = screen.getByRole("button", { name: "More options" });
    fireEvent.click(button);
    fireEvent.click(await screen.findByRole("menuitem", { name: "Rename" }));
    await waitFor(() => expect(button).toHaveAttribute("aria-expanded", "false"));
    expect(onOpenChange).toHaveBeenLastCalledWith(false, { source: "menu" });
    // An item with its own action reaches the menu's onClick too: still one close per choice.
    onOpenChange.mockClear();
    fireEvent.click(button);
    fireEvent.click(await screen.findByRole("menuitem", { name: "Move" }));
    await waitFor(() => expect(button).toHaveAttribute("aria-expanded", "false"));
    expect(onOpenChange.mock.calls.filter(([next]) => next === false)).toHaveLength(1);
  });
});
