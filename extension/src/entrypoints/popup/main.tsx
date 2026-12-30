import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { hydrateThemeFromCache } from '../../utils/themes';
import App from './App';

hydrateThemeFromCache();

const root = document.getElementById('root');
if (root) {
  createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>
  );
}
