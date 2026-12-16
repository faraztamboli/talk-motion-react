/**
 * Dialogs in real workflows (WP2 closure, review finding P2-6): the live screens' own dialog
 * components, not a test page. Teacher (make a course or section), model (create a model),
 * creator (new folder for videos), conversation (share the join code, read-only) and student
 * (ask to join a classroom, read-only).
 *
 * Dialogs that hold typed information keep it: first focus in the first field, a click outside
 * does nothing once something was typed, and Escape or the X asks before discarding. Read-only
 * dialogs still close on Escape straight away.
 */
import React from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NameModal } from "../../features/teach/CoursesPage";
import ModelFormModal from "../../features/models/ModelFormModal";
import NewFolder from "../ui/NewFolder";
import ShareCodeModal from "../../features/conversation/components/ShareCodeModal";
import RequestClassroomAccess from "../ui/RequestClassroomAccess";

vi.mock("../../hooks/useClassrooms", () => ({
  default: () => ({ requestClassroomAccessAsStudent: vi.fn(), requestClassroomAccessAsTeacher: vi.fn() }),
}));

const escape = (el) => fireEvent.keyDown(el, { key: "Escape", keyCode: 27 });
function clickOutside(baseElement) {
  const wraps = baseElement.querySelectorAll(".ant-modal-wrap");
  const wrap = wraps[wraps.length - 1];
  fireEvent.mouseDown(wrap);
  fireEvent.mouseUp(wrap);
  fireEvent.click(wrap);
}
const dialogBox = () => document.querySelector(".ant-modal-wrap:not([style*='display: none']) .ant-modal");

describe("teacher: Make a course", () => {
  const renderMake = (onClose = vi.fn()) =>
    render(<NameModal open title="Make a course" okText="Make it" onSubmit={vi.fn()} onClose={onClose} />);

  it("starts in the Name field, so typing goes into it", async () => {
    renderMake();
    const name = await screen.findByLabelText("Name");
    await waitFor(() => expect(document.activeElement).toBe(name));
  });

  it("keeps the typed name on a click outside and asks before Escape discards it", async () => {
    const onClose = vi.fn();
    const { baseElement } = renderMake(onClose);
    const name = await screen.findByLabelText("Name");
    fireEvent.change(name, { target: { value: "Signs for the kitchen" } });
    clickOutside(baseElement);
    expect(onClose).not.toHaveBeenCalled();
    escape(dialogBox());
    expect(await screen.findByText("Discard what you entered?")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Keep editing" }));
    expect(onClose).not.toHaveBeenCalled();
    expect(name).toHaveValue("Signs for the kitchen");
    escape(dialogBox());
    fireEvent.click(await screen.findByRole("button", { name: "Discard" }));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it("closes on Escape straight away when nothing was typed", async () => {
    const onClose = vi.fn();
    renderMake(onClose);
    await screen.findByLabelText("Name");
    escape(dialogBox());
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe("model: Create a model", () => {
  it("asks before the X discards a typed model name", async () => {
    const onCancel = vi.fn();
    render(<ModelFormModal open onCancel={onCancel} onSubmit={vi.fn()} />);
    await screen.findByText("Create a model");
    const field = document.querySelector(".ant-modal input[type=text], .ant-modal input:not([type])");
    await waitFor(() => expect(document.activeElement).toBe(field));
    fireEvent.change(field, { target: { value: "Kitchen signs" } });
    fireEvent.click(document.querySelector(".ant-modal-close"));
    expect(await screen.findByText("Discard what you entered?")).toBeTruthy();
    expect(onCancel).not.toHaveBeenCalled();
  });
});

describe("creator: new folder for videos", () => {
  it("keeps a typed folder name when the person taps outside the dialog", async () => {
    const { baseElement } = render(<NewFolder saveFolder={vi.fn()} setLoading={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Create new course" }));
    await waitFor(() => expect(dialogBox()).not.toBeNull());
    const field = dialogBox().querySelector("input:not([type=file]):not([type=radio])");
    fireEvent.change(field, { target: { value: "Week 1" } });
    clickOutside(baseElement);
    expect(dialogBox()).not.toBeNull();
    expect(field).toHaveValue("Week 1");
  });
});

describe("read-only dialogs keep predictable Escape", () => {
  it("conversation: the join-code dialog closes on Escape", async () => {
    const onClose = vi.fn();
    render(<ShareCodeModal open onClose={onClose} code="ABC123" expiresAt={null} />);
    await screen.findByText("ABC123");
    escape(dialogBox());
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("student: the ask-to-join dialog closes on Escape", async () => {
    render(<RequestClassroomAccess classroomId={7} role="student" />);
    fireEvent.click(screen.getByRole("button", { name: "Request access as student" }));
    await waitFor(() => expect(dialogBox()).not.toBeNull());
    escape(dialogBox());
    await waitFor(() => expect(dialogBox()).toBeNull());
  });
});
