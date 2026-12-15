import React from "react";
import PropTypes from "prop-types";
import { Modal } from "antd";

/**
 * A dialog (Deaf-first WP2, shared accessible components).
 *
 * antd's Modal already does the hard parts: role="dialog" named by its title, focus moved into
 * the dialog and kept there while it is open, Escape to close, and focus returned to the control
 * that opened it. This wrapper only fixes the defaults every dialog here should have:
 * - one close handler for Escape, the X and Cancel (onClose), unless onCancel is given;
 * - closing on a click outside is off, so a stray tap does not lose what was typed;
 * - the contents are removed when closed, so a screen reader cannot reach a hidden dialog.
 *
 * The earlier version added its own focus trap on the first `.ant-modal-content` in the page
 * (the wrong dialog when two are open) and a hidden duplicate title with a fixed id.
 */
export default function AccessibleModal({ open, onClose, onCancel, onOk, title, children, ...props }) {
  return (
    <Modal
      maskClosable={false}
      destroyOnClose
      {...props}
      open={open}
      title={title}
      onCancel={onCancel || onClose}
      onOk={onOk}
    >
      {children}
    </Modal>
  );
}

AccessibleModal.propTypes = {
  open: PropTypes.bool,
  onClose: PropTypes.func,
  onCancel: PropTypes.func,
  onOk: PropTypes.func,
  title: PropTypes.node,
  children: PropTypes.node,
};
