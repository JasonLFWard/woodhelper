import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import wasmUrl from 'manifold-3d/manifold.wasm?url';
import { initSolids } from '../geometry/solid';
import { App } from './App';
import { startPersistence, useStore } from './store';
import './styles.css';

void initSolids(wasmUrl).then(startPersistence, (error) =>
  useStore.setState({ ready: true, notice: `The 3D cutting code did not load. Reload the page. ${error}` }),
);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
