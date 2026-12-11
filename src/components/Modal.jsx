import { useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';

const backdrop = {
  hidden: { opacity: 0 },
  show:   { opacity: 1, transition: { duration: 0.18 } },
  exit:   { opacity: 0, transition: { duration: 0.16, delay: 0.05 } },
};

const panel = {
  hidden: { opacity: 0, scale: 0.93, y: 16 },
  show:   { opacity: 1, scale: 1,    y: 0,  transition: { type: 'spring', stiffness: 380, damping: 28 } },
  exit:   { opacity: 0, scale: 0.95, y: 10, transition: { duration: 0.15, ease: 'easeIn' } },
};

export default function Modal({ open, onClose, children, maxWidth = 420, style = {}, overlayStyle, closeOnBackdrop = false }) {
  useEffect(() => {
    if (!open) return;
    const handler = e => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="modal-backdrop"
          variants={backdrop}
          initial="hidden"
          animate="show"
          exit="exit"
          onClick={closeOnBackdrop ? onClose : undefined}
          className="modal-overlay"
          style={overlayStyle}
        >
          <motion.div
            key="modal-panel"
            variants={panel}
            initial="hidden"
            animate="show"
            exit="exit"
            onClick={e => e.stopPropagation()}
            className="modal-box"
            style={{ maxWidth, ...style }}
          >
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
