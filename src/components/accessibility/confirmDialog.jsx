import React, { useLayoutEffect, useRef } from "react";
import PropTypes from "prop-types";

/**
 * antd's modal.confirm, made safe for keyboard and screen-reader users (Deaf-first closure,
 * reviewer's keyboard run on #78 4f2d6b7, 2026-12-17).
 *
 * antd 5.6 gives the confirm dialog an empty title, so the dialog had no name (a screen reader
 * read "dialog" and nothing else), and it puts focus on OK, which for "Delete ...?" is the
 * destructive button: one Enter deleted. Here:
 * - the dialog is an alertdialog named by its question and described by its text;
 * - focus starts on Cancel (the safe choice) unless the caller asks otherwise;
 * - when the action removed the button that asked (a deleted section, a sample taken out), focus
 *   moves to the page's main content instead of being lost to the page body.
 *
 * Use confirmDialog(modal, options) where modal is antd's modal (Modal or the useModal API).
 * Options are modal.confirm's.
 */

let seq = 0;

function ConfirmTitle({ id, descId, children }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const dialog = ref.current?.closest("[role=dialog], [role=alertdialog]");
    if (!dialog) return;
    dialog.setAttribute("role", "alertdialog");
    dialog.setAttribute("aria-modal", "true");
    dialog.setAttribute("aria-labelledby", id);
    // Looked up inside the dialog: antd attaches its portal to the page a moment later.
    if (descId && dialog.querySelector(`[id="${descId}"]`)) dialog.setAttribute("aria-describedby", descId);
  }, [id, descId]);
  return (
    <span id={id} ref={ref}>
      {children}
    </span>
  );
}

ConfirmTitle.propTypes = {
  id: PropTypes.string.isRequired,
  descId: PropTypes.string,
  children: PropTypes.node,
};

// Where focus goes when the asking button is gone: the main content (tabIndex -1 in Layout).
function fallbackTarget() {
  return document.getElementById("main-content") || document.querySelector("main");
}

// For a few seconds after the dialog closes, put focus back if it fell to the page body because
// the button that asked was removed (lists refresh from the server a moment later).
function keepFocus(trigger) {
  let checks = 0;
  const watch = () => {
    const active = document.activeElement;
    const lost = !active || active === document.body;
    if (lost && !trigger?.isConnected) {
      const target = fallbackTarget();
      if (target) {
        if (!target.hasAttribute("tabindex")) target.setAttribute("tabindex", "-1");
        target.focus();
      }
      return;
    }
    if (!lost && active !== trigger) return; // the person moved on
    if (checks++ < 30) setTimeout(watch, 100);
  };
  setTimeout(watch, 0);
}

export function confirmOptions({ title, content, autoFocusButton = "cancel", afterClose, ...rest }) {
  seq += 1;
  const id = `tm-confirm-title-${seq}`;
  const descId = content ? `tm-confirm-desc-${seq}` : undefined;
  const trigger = typeof document !== "undefined" ? document.activeElement : null;
  return {
    ...rest,
    autoFocusButton,
    title: (
      <ConfirmTitle id={id} descId={descId}>
        {title}
      </ConfirmTitle>
    ),
    content: content ? <div id={descId}>{content}</div> : content,
    afterClose: () => {
      afterClose?.();
      keepFocus(trigger);
    },
  };
}

export default function confirmDialog(modal, options) {
  return modal.confirm(confirmOptions(options));
}
