import { useEffect, useState } from 'react';

/** Mini-Hash-Router: funktioniert offline und auf GitHub Pages ohne Server-Konfiguration. */
export function useRoute(): string[] {
  const get = () => location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  const [route, setRoute] = useState(get);
  useEffect(() => {
    const on = () => {
      setRoute(get());
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return route;
}

export function go(path: string, replace = false) {
  const h = '#/' + path.replace(/^\//, '');
  if (replace) location.replace(h);
  else location.hash = h;
}
