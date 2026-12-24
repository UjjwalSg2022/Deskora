import type { Permission, UserProfile, WorkspaceSummary } from '@deskora/shared';
import { createContext, useContext } from 'react';

export interface OpenWorkspace {
  workspace: WorkspaceSummary;
  workspaces: WorkspaceSummary[];
  user: UserProfile;
  /** For showing controls, never for security. The API checks every request itself. */
  can: (permission: Permission) => boolean;
  /** Builds an address inside this workspace, such as `to('tickets')`. */
  to: (path: string) => string;
}

export const WorkspaceContext = createContext<OpenWorkspace | null>(null);

/** For pages below WorkspaceGate. */
export function useWorkspace(): OpenWorkspace {
  const open = useContext(WorkspaceContext);
  if (!open) throw new Error('useWorkspace() needs a page below WorkspaceGate');
  return open;
}
