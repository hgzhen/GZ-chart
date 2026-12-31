import './chart/cloudSync';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { migrateLegacyLocalStorage } from './chart/cloudSync';
import './styles/gzchart.css';
import './styles/apple-theme.css';
import { App } from './App';

migrateLegacyLocalStorage();

createRoot(document.getElementById('chart')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
