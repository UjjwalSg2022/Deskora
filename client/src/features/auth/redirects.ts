import { useLocation, type Location } from 'react-router';

export const HOME = '/app';

/** The page to return to after login. It travels in the history entry, not in the address,
 * so a link from outside can never choose where someone lands. */
export function useReturnTo(): Partial<Location> | string {
  const { state } = useLocation() as { state: { from?: Partial<Location> } | null };
  return state?.from ?? HOME;
}

/** One-time links carry their token after #, which browsers never send to a server. */
export function useLinkToken(): string {
  return new URLSearchParams(useLocation().hash.slice(1)).get('token') ?? '';
}
