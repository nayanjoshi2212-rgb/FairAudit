import { useEffect, useRef } from 'react';
import './legacy.css';
import { mountFairAudit } from './legacy-app.js';

/**
 * This component does not render the application UI itself. The UI is the
 * user's original prototype (index.html): its CSS is imported verbatim as
 * legacy.css, and its JavaScript (every view, every data-action handler,
 * every render() call) is imported verbatim as legacy-app.js and started
 * here. React owns #app-mount only; the three divs below (#root, #toasts,
 * #modal) are exactly what the original script expects to find and write
 * into, so the app behaves identically to the HTML file it was ported from.
 *
 * mountFairAudit() attaches document-level event listeners once, so the
 * ref guard stops React 18 StrictMode's double-invoke in development from
 * registering them twice.
 */
export default function App() {
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    mountFairAudit();
  }, []);

  return (
    <>
      <div id="root"></div>
      <div id="toasts" className="toasts" aria-live="polite"></div>
      <div id="modal" className="modal-back" hidden></div>
    </>
  );
}
