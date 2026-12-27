import React, { useState } from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";
import { Button, Modal } from "antd";
import AccessibleConfirm from "./AccessibleConfirm";

function InDialog({ onConfirm, onClose, removeAfter = 0 }) {
  const [rows, setRows] = useState(["Ana"]);
  return (
    <Modal open title="Share" onCancel={onClose} footer={null}>
      <input aria-label="Name" />
      {rows.map((name) => (
        <AccessibleConfirm
          key={name}
          title={`Stop sharing with ${name}?`}
          description="They lose access."
          okText="Stop sharing"
          onConfirm={() => {
            onConfirm(name);
            if (removeAfter) setTimeout(() => setRows([]), removeAfter);
            else setRows([]);
          }}
        >
          <Button>Stop sharing</Button>
        </AccessibleConfirm>
      ))}
    </Modal>
  );
}

async function openQuestion() {
  const trigger = screen.getByRole("button", { name: "Stop sharing" });
  expect(trigger).toHaveAttribute("aria-haspopup", "dialog");
  expect(trigger).toHaveAttribute("aria-expanded", "false");
  trigger.focus();
  fireEvent.click(trigger);
  const question = await screen.findByRole("alertdialog", { name: "Stop sharing with Ana?" });
  await waitFor(() => expect(document.activeElement).toHaveTextContent("Cancel"));
  return { trigger, question };
}

describe("AccessibleConfirm", () => {
  it("opens as an alertdialog named by its title, with focus on Cancel", async () => {
    render(<InDialog onConfirm={vi.fn()} onClose={vi.fn()} />);
    const { trigger, question } = await openQuestion();
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    expect(question).toHaveAccessibleDescription("They lose access.");
  });

  it("keeps Tab on its two buttons", async () => {
    render(<InDialog onConfirm={vi.fn()} onClose={vi.fn()} />);
    const { question } = await openQuestion();
    const cancel = document.activeElement;
    const ok = [...question.querySelectorAll("button")].find((b) => b.textContent.includes("Stop sharing"));
    ok.focus();
    fireEvent.keyDown(ok, { key: "Tab" });
    expect(document.activeElement).toBe(cancel);
    fireEvent.keyDown(cancel, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(ok);
  });

  it("Escape closes only the question and returns focus to its button", async () => {
    const onClose = vi.fn();
    render(<InDialog onConfirm={vi.fn()} onClose={onClose} />);
    const { trigger, question } = await openQuestion();
    // E-1: Escape only once focus is settled inside the question (the dialog's opening motion
    // no longer moves it, see the test below).
    await waitFor(() => expect(question.contains(document.activeElement)).toBe(true));
    fireEvent.keyDown(document.activeElement, { key: "Escape" });
    await waitFor(() => expect(trigger).toHaveAttribute("aria-expanded", "false"));
    await waitFor(() => expect(document.activeElement).toBe(trigger));
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog", { name: "Share" })).toBeInTheDocument();
  });

  it("confirming runs the action; when the button is gone, focus stays in the dialog", async () => {
    const onConfirm = vi.fn();
    render(<InDialog onConfirm={onConfirm} onClose={vi.fn()} />);
    const { question } = await openQuestion();
    const ok = [...question.querySelectorAll("button")].find((b) => b.textContent.includes("Stop sharing"));
    await act(async () => fireEvent.click(ok));
    expect(onConfirm).toHaveBeenCalledWith("Ana");
    const dialog = screen.getByRole("dialog", { name: "Share" });
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
  });

  it("when a refreshed list removes the button a moment later, focus still lands in the dialog", async () => {
    render(<InDialog onConfirm={vi.fn()} onClose={vi.fn()} removeAfter={300} />);
    const { question, trigger } = await openQuestion();
    const ok = [...question.querySelectorAll("button")].find((b) => b.textContent.includes("Stop sharing"));
    await act(async () => fireEvent.click(ok));
    await waitFor(() => expect(document.activeElement).toBe(trigger));
    await waitFor(() => expect(trigger.isConnected).toBe(false));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "Name" })));
  });

  it("shows loading while a returned promise settles", async () => {
    let resolve;
    const onConfirm = () => new Promise((r) => { resolve = r; });
    render(
      <AccessibleConfirm title="Delete?" okText="Delete" onConfirm={onConfirm}>
        <Button>Delete</Button>
      </AccessibleConfirm>
    );
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    const question = await screen.findByRole("alertdialog", { name: "Delete?" });
    const ok = [...question.querySelectorAll("button")].find((b) => b.textContent.includes("Delete"));
    await act(async () => fireEvent.click(ok));
    expect(ok.className).toMatch(/ant-btn-loading/);
    await act(async () => resolve());
    await waitFor(() => expect(screen.getAllByRole("button", { name: "Delete" })[0]).toHaveAttribute("aria-expanded", "false"));
  });

  // On a page (no dialog around it): R66-W2.
  function OnPage({ after = true, fail = false }) {
    const [left, setLeft] = useState(2);
    const place = React.useRef(null);
    return (
      <div>
        <button type="button">First on the page</button>
        <p tabIndex={-1} ref={place}>What happened</p>
        <AccessibleConfirm
          title="Delete them?"
          okText="Yes, delete"
          disabled={left === 0}
          focusAfter={after ? () => place.current : undefined}
          onConfirm={async () => {
            if (!fail) setLeft(0);
          }}
        >
          <Button disabled={left === 0}>Delete selected</Button>
        </AccessibleConfirm>
      </div>
    );
  }
  const confirmOnPage = async () => {
    const trigger = screen.getByRole("button", { name: "Delete selected" });
    trigger.focus();
    fireEvent.click(trigger);
    const question = await screen.findByRole("alertdialog", { name: "Delete them?" });
    await waitFor(() => expect(document.activeElement).toHaveTextContent("Cancel"));
    const ok = [...question.querySelectorAll("button")].find((b) => b.textContent.includes("Yes, delete"));
    await act(async () => fireEvent.click(ok));
    return trigger;
  };

  it("on a page, when the action switches its button off, focus goes to the place the caller names", async () => {
    render(<OnPage />);
    await confirmOnPage();
    expect(screen.getByRole("button", { name: "Delete selected" })).toBeDisabled();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByText("What happened")));
  });

  it("on a page, when the button is still there after the action, focus returns to it and not to that place", async () => {
    render(<OnPage fail />);
    const trigger = await confirmOnPage();
    await waitFor(() => expect(document.activeElement).toBe(trigger));
    await act(async () => new Promise((r) => setTimeout(r, 350)));
    expect(document.activeElement).toBe(trigger);
  });

  it("on a page without a named place, nothing else is given focus (as before)", async () => {
    render(<OnPage after={false} />);
    await confirmOnPage();
    await act(async () => new Promise((r) => setTimeout(r, 350)));
    expect(document.activeElement).toBe(document.body);
  });

  it("disabled renders only the button", () => {
    render(
      <AccessibleConfirm title="Remove?" disabled>
        <Button>Remove</Button>
      </AccessibleConfirm>
    );
    const button = screen.getByRole("button", { name: "Remove" });
    expect(button).not.toHaveAttribute("aria-haspopup");
    fireEvent.click(button);
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });
});

describe("asked while its dialog is still opening (E-1)", () => {
  const sleep = (ms) => act(() => new Promise((resolve) => setTimeout(resolve, ms)));

  it("keeps focus on the question, and a real Escape closes only the question", async () => {
    const onClose = vi.fn();
    render(<InDialog onConfirm={vi.fn()} onClose={onClose} />);
    // No wait for the dialog to settle: the question opens during its opening motion, which is
    // when the dialog used to pull focus back to itself (reviewer's diagnostic, escape-diag.log).
    const { trigger, question } = await openQuestion();
    await sleep(250);
    expect(question.contains(document.activeElement)).toBe(true);
    expect(document.activeElement).toHaveTextContent("Cancel");
    // A keyboard Escape carries keyCode 27, which the dialog itself also listens for.
    fireEvent.keyDown(document.activeElement, { key: "Escape", keyCode: 27 });
    await waitFor(() => expect(trigger).toHaveAttribute("aria-expanded", "false"));
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog", { name: "Share" })).toBeInTheDocument();
  });
});
