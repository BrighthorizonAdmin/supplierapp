import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import { restoreSession } from './store/session.js';
import './styles/index.css';

// Is there a valid session cookie? (GET /api/auth/me). The router shows a loading screen until this answers.
restoreSession();

createRoot(document.getElementById('app')).render(
  <StrictMode>
    <App />
  </StrictMode>
);
