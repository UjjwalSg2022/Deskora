import type { PortalInfo } from '@deskora/shared';
import { createContext, useContext } from 'react';

export interface Portal extends PortalInfo {
  /** The address of a page of this portal. */
  to: (path?: string) => string;
}

export const PortalContext = createContext<Portal | null>(null);

/** For pages below PortalLayout. */
export function usePortal(): Portal {
  const portal = useContext(PortalContext);
  if (!portal) throw new Error('usePortal() needs a page below PortalLayout');
  return portal;
}
