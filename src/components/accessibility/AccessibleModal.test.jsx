import React, { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Select } from "antd";
import AccessibleModal, { firstField } from "./AccessibleModal";

const escape = (el) => fireEvent.keyDown(el, { key: "Escape", keyCode: 27 });
const clickOutside = (baseElement) => {
  const wrap = baseElement.querySelector(".ant-modal-wrap");
  fireEvent.mouseDown(wrap);
  fireEvent.mouseUp(wrap);
  fireEvent.click(wrap);
};

/** A page with a button that opens a dialog holding one field, like "Make a course". */
function Page({ onClose = () => {}, dirty }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Make a course
      </button>
      <AccessibleModal
        open={open}
        title="New course"
        dirty={dirty}
        onClose={() => {
          onClose();
          setOpen(false);
        }}
      >
        <p>Courses hold lessons.</p>
        <input aria-label="Course name" />
      </AccessibleModal>
    </>
  );
}

async function openPage(props) {
  const utils = render(<Page {...props} />);
  const opener = screen.getByRole("button", { name: "Make a course" });
  opener.focus();
  fireEvent.click(opener);
  const dialog = await screen.findByRole("dialog", { name: "New course" });
  return { ...utils, opener, dialog };
}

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

  // The discard question is found by its text below: under NODE_ENV=test rc-util gives every dialog title the id "test-id".
  // Two open dialogs get different title ids in the browser (React's useId through rc-dialog);
  // under NODE_ENV=test rc-util returns the fixed id "test-id", so that cannot be tested here.

  it("starts in the first field, not on the dialog box", async () => {
    await openPage();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText("Course name")));
  });

  it("prefers a field marked autoFocus or data-autofocus", () => {
    const root = document.createElement("div");
    root.innerHTML = `<input aria-label="a"><textarea data-autofocus aria-label="b"></textarea>`;
    expect(firstField(root).getAttribute("aria-label")).toBe("b");
    root.innerHTML = `<button>Go</button><input type="hidden"><input readonly aria-label="ro"><select aria-label="s"></select>`;
    expect(firstField(root).getAttribute("aria-label")).toBe("s");
  });

  it("closes with Escape straight away when nothing was typed (read-only dialogs)", async () => {
    const onClose = vi.fn();
    render(<AccessibleModal open title="Rename video" onClose={onClose} />);
    const dialog = await screen.findByRole("dialog", { name: "Rename video" });
    escape(dialog);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("closes on a click outside when nothing was typed", async () => {
    const onClose = vi.fn();
    const { baseElement } = await openPage({ onClose });
    clickOutside(baseElement);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("keeps typed text on a click outside", async () => {
    const onClose = vi.fn();
    const { baseElement } = await openPage({ onClose });
    fireEvent.change(screen.getByLabelText("Course name"), { target: { value: "Signs at work" } });
    clickOutside(baseElement);
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Course name")).toHaveValue("Signs at work");
  });

  it("asks before Escape discards typed text; Keep editing returns to the field with the text", async () => {
    const onClose = vi.fn();
    const { dialog } = await openPage({ onClose });
    const field = screen.getByLabelText("Course name");
    field.focus();
    fireEvent.change(field, { target: { value: "Signs at work" } });
    escape(dialog);
    expect(onClose).not.toHaveBeenCalled();
    const question = await screen.findByText("Discard what you entered?");
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Keep editing" })));
    fireEvent.click(screen.getByRole("button", { name: "Keep editing" }));
    await waitFor(() => expect(question.closest(".ant-modal-wrap")).toHaveStyle({ display: "none" }));
    expect(onClose).not.toHaveBeenCalled();
    expect(field).toHaveValue("Signs at work");
    // Focus is back in the field, so the next key typed lands there. jsdom does not reproduce
    // antd moving focus to the dialog box, so this also passes on the old component; the browser
    // check (deaf-first-evidence/closure/scripts/dialoglive.mjs) is the evidence for the fix.
    await waitFor(() => expect(document.activeElement).toBe(field));
  });

  it("closes after the person chooses Discard, and focus goes back to the opener", async () => {
    const onClose = vi.fn();
    const { dialog, opener } = await openPage({ onClose });
    fireEvent.change(screen.getByLabelText("Course name"), { target: { value: "x" } });
    fireEvent.click(dialog.querySelector(".ant-modal-close"));
    await screen.findByText("Discard what you entered?");
    fireEvent.click(screen.getByRole("button", { name: "Discard" }));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(document.activeElement).toBe(opener));
  });

  it("follows the screen's own dirty flag when it gives one", async () => {
    const onClose = vi.fn();
    const { dialog } = await openPage({ onClose, dirty: true });
    escape(dialog);
    expect(onClose).not.toHaveBeenCalled();
    expect(await screen.findByText("Discard what you entered?")).toBeTruthy();
  });

  it("forgets typing once closed, so the next opening closes normally", async () => {
    const onClose = vi.fn();
    const { dialog } = await openPage({ onClose });
    fireEvent.change(screen.getByLabelText("Course name"), { target: { value: "x" } });
    escape(dialog);
    fireEvent.click(await screen.findByRole("button", { name: "Discard" }));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    act(() => fireEvent.click(screen.getByRole("button", { name: "Make a course" })));
    const again = await screen.findByRole("dialog", { name: "New course" });
    escape(again);
    expect(onClose).toHaveBeenCalledTimes(2);
  });
  it("counts a choice made in a select as unsaved (Move dialog, independent review)", async () => {
    const onClose = vi.fn();
    function MovePage() {
      const [value, setValue] = useState(null);
      return (
        <AccessibleModal open title="Move it" onCancel={onClose}>
          <Select
            aria-label="Where to"
            virtual={false}
            value={value}
            onChange={setValue}
            options={[{ value: 1, label: "Week 1" }, { value: 2, label: "Week 2" }]}
          />
        </AccessibleModal>
      );
    }
    render(<MovePage />);
    const dialog = await screen.findByRole("dialog", { name: "Move it" });
    fireEvent.mouseDown(dialog.querySelector(".ant-select-selector"));
    fireEvent.click(await screen.findByText("Week 2", { selector: ".ant-select-item-option-content" }));
    escape(dialog);
    expect(onClose).not.toHaveBeenCalled();
    expect(await screen.findByText("Discard what you entered?")).toBeTruthy();
  });
});
