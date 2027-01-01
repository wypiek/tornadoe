import { motion } from 'motion/react';
import type { ReactNode } from 'react';
import { GlassCard } from '@/components/liquid-glass';
import { CloseIcon } from './stickers.tsx';

/** The one pane of glass that holds reading matter, for when the map fills the page. */
export function Card({ label, onClose, children }: { label: string; onClose?: () => void; children: ReactNode }) {
  return (
    <motion.div
      className="detail"
      initial={{ opacity: 0, y: 80, scale: 0.86 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 60, scale: 0.9, transition: { duration: 0.18 } }}
      transition={{ type: 'spring', stiffness: 300, damping: 24 }}
    >
      <GlassCard live surface="frosted" className="card" role="region" aria-label={label}>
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
