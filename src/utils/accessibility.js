/**
 * Accessibility Utilities
 * Helper functions for improving accessibility
 */
import { announce } from "../components/accessibility/announcer";

/**
 * Announce message to screen readers
 * @param {string} message - Message to announce
 * @param {string} priority - 'polite' or 'assertive'
 */
// A region added already holding its text is often not read at all, so this now writes into the
// app's two lasting live regions (components/accessibility/announcer.js).
export const announceToScreenReader = (message, priority = 'polite') => announce(message, priority);

/**
 * Trap focus within an element (for modals)
 * @param {HTMLElement} element - Element to trap focus in
 * @param {HTMLElement} previousFocus - Element to return focus to
 */
export const trapFocus = (element, previousFocus = null) => {
  const focusableElements = element.querySelectorAll(
    'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'
  );
  
  const firstElement = focusableElements[0];
  const lastElement = focusableElements[focusableElements.length - 1];
  
  const handleTabKey = (e) => {
    if (e.key !== 'Tab') return;
    
    if (e.shiftKey) {
      if (document.activeElement === firstElement) {
        lastElement.focus();
        e.preventDefault();
      }
    } else {
      if (document.activeElement === lastElement) {
        firstElement.focus();
        e.preventDefault();
      }
    }
  };
  
  element.addEventListener('keydown', handleTabKey);
  firstElement?.focus();
  
  // Return cleanup function
  return () => {
    element.removeEventListener('keydown', handleTabKey);
    previousFocus?.focus();
  };
};

/**
 * Skip to main content
 */
export const skipToContent = () => {
  const mainContent = document.getElementById('main-content') || 
                      document.querySelector('main') ||
                      document.querySelector('[role="main"]');
  
  if (mainContent) {
    mainContent.setAttribute('tabindex', '-1');
    mainContent.focus();
    mainContent.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
};

/**
 * Check if user prefers reduced motion
 */
export const prefersReducedMotion = () => {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
};

/**
 * Check if user prefers high contrast
 */
export const prefersHighContrast = () => {
  return window.matchMedia('(prefers-contrast: high)').matches;
};

/**
 * Check if user prefers dark mode
 */
export const prefersDarkMode = () => {
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
};

/**
 * Handle keyboard events for buttons/clickable elements
 * @param {Function} handler - Click handler
 * @param {KeyboardEvent} event - Keyboard event
 */
export const handleKeyboardClick = (handler, event) => {
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();
    handler(event);
  }
};

/**
 * Get accessible name for an element
 * @param {HTMLElement} element - Element to get name for
 */
export const getAccessibleName = (element) => {
  // Try aria-label first
  if (element.getAttribute('aria-label')) {
    return element.getAttribute('aria-label');
  }
  
  // Try aria-labelledby
  const labelledBy = element.getAttribute('aria-labelledby');
  if (labelledBy) {
    const labelElement = document.getElementById(labelledBy);
    if (labelElement) {
      return labelElement.textContent;
    }
  }
  
  // Try associated label
  if (element.id) {
    const label = document.querySelector(`label[for="${element.id}"]`);
    if (label) {
      return label.textContent;
    }
  }
  
  // Try text content
  if (element.textContent) {
    return element.textContent.trim();
  }
  
  // Try alt text for images
  if (element.tagName === 'IMG' && element.alt) {
    return element.alt;
  }
  
  return '';
};

// One contrast calculation for the app (also used by src/theme/theme.contrast.test.js).
export { getContrastRatio, meetsContrastStandard } from "./contrastChecker";

