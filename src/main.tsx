import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/space-grotesk';
import '@fontsource-variable/jetbrains-mono';
import './styles/tokens.css';
import './styles/base.css';
import './styles/surfaces.css';
import './styles/songSelect.css';
import './styles/songStage.css';
import './styles/songWheel.css';
import './styles/hud.css';
import './styles/modals.css';
import './styles/results.css';
import './styles/outro.css';
import './styles/settings.css';
import './styles/editsHub.css';
import './styles/editCinema.css';
import './styles/sanctum.css';
import './styles/hologram.css';
import { App } from './App';

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <App />
    </StrictMode>
  );
}
