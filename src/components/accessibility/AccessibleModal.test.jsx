import React from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import AccessibleModal from "./AccessibleModal";

describe("AccessibleModal", () => {
  it("is a dialog named once by its title", async () => {
    render(
      <AccessibleModal open title="Rename video" onClose={() => {}}>
        <input aria-label="New name" />
      </AccessibleModal>
    );
    const dialog = await screen.findByRole("dialog", { name: "Rename video" });
    expect(dialog).toBeTruthy();
    expect(screen.getAllByText("Rename video")).toHaveLength(1);
  });

  // Two open dialogs get different title ids in the browser (React's useId through rc-dialog);
  // under NODE_ENV=test rc-util returns the fixed id "test-id", so that cannot be tested here.

  it("closes with Escape through onClose", async () => {
    const onClose = vi.fn();
    render(<AccessibleModal open title="Rename video" onClose={onClose} />);
    const dialog = await screen.findByRole("dialog", { name: "Rename video" });
    fireEvent.keyDown(dialog, { key: "Escape", keyCode: 27 });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("does not close on a click outside, so typed text is not lost", async () => {
    const onClose = vi.fn();
    const { baseElement } = render(<AccessibleModal open title="Rename video" onClose={onClose} />);
    await screen.findByRole("dialog", { name: "Rename video" });
    fireEvent.mouseDown(baseElement.querySelector(".ant-modal-wrap"));
    fireEvent.click(baseElement.querySelector(".ant-modal-wrap"));
    expect(onClose).not.toHaveBeenCalled();
  });
});
