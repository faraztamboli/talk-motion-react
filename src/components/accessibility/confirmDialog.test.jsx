import React, { useState } from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { Button, Modal } from "antd";
import confirmDialog from "./confirmDialog";

// A list whose rows each ask before being deleted, like a course's sections.
function Rows({ onDelete, plain = false }) {
  const [modal, holder] = Modal.useModal();
  const [rows, setRows] = useState(["Week 1"]);
  const ask = (name) => {
    const options = {
      title: `Delete the section “${name}” and everything in it?`,
      content: "The videos themselves are not deleted.",
      okText: "Delete",
      okButtonProps: { danger: true },
      cancelText: "Cancel",
      onOk: () => {
        onDelete(name);
        setRows((r) => r.filter((x) => x !== name));
      },
    };
    if (plain) modal.confirm(options);
    else confirmDialog(modal, options);
  };
  return (
    <main id="main-content" tabIndex={-1}>
      {holder}
      {rows.map((name) => (
        <Button key={name} onClick={() => ask(name)}>
          {`Delete ${name}`}
        </Button>
      ))}
    </main>
  );
}

async function open() {
  const trigger = screen.getByRole("button", { name: "Delete Week 1" });
  trigger.focus();
  fireEvent.click(trigger);
  const dialog = await screen.findByRole("alertdialog", { name: "Delete the section “Week 1” and everything in it?" });
  return { trigger, dialog };
}

describe("confirmDialog (destructive questions)", () => {
  it("names the question, describes it and starts on Cancel, not the destructive button", async () => {
    render(<Rows onDelete={() => {}} />);
    const { dialog } = await open();
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(dialog).toHaveAccessibleDescription("The videos themselves are not deleted.");
    await waitFor(() => expect(document.activeElement).toHaveTextContent("Cancel"));
  });

  it("antd's own confirm had no name and started on Delete (the defect this fixes)", async () => {
    render(<Rows onDelete={() => {}} plain />);
    fireEvent.click(screen.getByRole("button", { name: "Delete Week 1" }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog).not.toHaveAttribute("aria-labelledby");
    await waitFor(() => expect(document.activeElement).toHaveTextContent("Delete"));
  });

  it("Cancel deletes nothing and gives focus back to the button that asked", async () => {
    const onDelete = vi.fn();
    render(<Rows onDelete={onDelete} />);
    const { trigger } = await open();
    await waitFor(() => expect(document.activeElement).toHaveTextContent("Cancel"));
    fireEvent.click(document.activeElement);
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(onDelete).not.toHaveBeenCalled();
    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });

  it("after a delete removes the button that asked, focus goes to the main content, not the page body", async () => {
    const onDelete = vi.fn();
    render(<Rows onDelete={onDelete} />);
    await open();
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(onDelete).toHaveBeenCalledWith("Week 1");
    await waitFor(() => expect(screen.queryByRole("button", { name: "Delete Week 1" })).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(document.getElementById("main-content")), { timeout: 3000 });
  });
});
