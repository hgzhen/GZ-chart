import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/dmcharts.css';
import { App } from './App';

createRoot(document.getElementById('chart')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
