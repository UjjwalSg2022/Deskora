import { createContext, useContext, useEffect } from 'react';

/** The portal shows the name of the company here instead. */
export const TitlePlace = createContext('Deskora');

export function useTitle(title: string): void {
  const place = useContext(TitlePlace);
  useEffect(() => {
    document.title = `${title} · ${place}`;
  }, [title, place]);
}
