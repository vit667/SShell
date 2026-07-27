import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './globals.css';
import '@xterm/xterm/css/xterm.css';
import AppLayout from './AppLayout';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppLayout />
  </StrictMode>,
);
