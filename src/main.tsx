import './chart/cloudSync';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { migrateLegacyLocalStorage } from './chart/cloudSync';
import { fetchMarketProviders } from './chart/marketProvider';
import './styles/gzchart.css';
import './styles/apple-theme.css';
import { App } from './App';

migrateLegacyLocalStorage();
void fetchMarketProviders();

createRoot(document.getElementById('chart')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
