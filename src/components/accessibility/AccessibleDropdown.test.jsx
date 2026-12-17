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
});
