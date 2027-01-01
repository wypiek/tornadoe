import type { ComponentPropsWithoutRef, ElementType, ReactNode } from 'react';
import { GlassLayer } from '@/components/liquid-glass';

/** How clear the floating controls are. Shared with the tab bar, so they read as one material. */
export const CLEAR = { tint: 0.3, blur: 1.5 } as const;

/** The glass under anything there is to read: milky enough to look the same over sea, land and sky. */
export const MILK = { tint: 0.96, blur: 12 } as const;

/** A control of clear glass that keeps reading what moves behind it. */
export function Glass<T extends ElementType = 'div'>({
  as, className = '', children, ...rest
}: { as?: T; className?: string; children: ReactNode } & Omit<ComponentPropsWithoutRef<T>, 'as' | 'className' | 'children'>) {
  const Host: ElementType = as ?? 'div';
  return (
    <Host data-glass-host="" className={`glass ${className}`} {...rest}>
      <GlassLayer live surface="liquid" {...CLEAR} />
      {children}
    </Host>
  );
}
