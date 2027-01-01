/** In place of react-dom/client in src/main.tsx, so that the site can be taken off the page again. */
import * as dom from 'react-dom/client';

export function createRoot(on: Element) {
  const root = dom.createRoot(on);
  site.stop = () => root.unmount();
  return root;
}
