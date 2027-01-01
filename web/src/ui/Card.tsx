import { motion } from 'motion/react';
import type { ReactNode } from 'react';
import { GlassCard } from '@/components/liquid-glass';
import { MILK } from './Glass.tsx';
import { CloseIcon } from './stickers.tsx';

/** What to read while the map fills the page. Like a row in the list, only larger: picture left, words right. */
export function Card({ label, picture, title, note, onClose, children }: {
  label: string; picture: ReactNode; title: string; note?: string; onClose?: () => void; children: ReactNode;
}) {
  return (
    <motion.div
      className="detail"
      initial={{ opacity: 0, y: 80, scale: 0.86 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 60, scale: 0.9, transition: { duration: 0.18 } }}
      transition={{ type: 'spring', stiffness: 300, damping: 24 }}
    >
      <GlassCard live surface="liquid" {...MILK} className="card" role="region" aria-label={label}>
        <header>
          {picture}
          <div>
            <h1 className="title" aria-live="polite">{title}</h1>
            {note && <p className="label">{note}</p>}
          </div>
        </header>
        {children}
      </GlassCard>
      {onClose && (
        <button type="button" className="close" aria-label="Close" onClick={onClose}>
          <CloseIcon />
        </button>
      )}
    </motion.div>
  );
}
