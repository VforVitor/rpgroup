import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { parseEnv } from './env.ts';
import { createSupabase } from './supabase.ts';
import './styles.css';

const env = parseEnv(import.meta.env);
const supabase = createSupabase(env);

const root = document.getElementById('root');
if (!root) throw new Error('Elemento #root não encontrado');

createRoot(root).render(
  <StrictMode>
    <App supabase={supabase} apiUrl={env.apiUrl} />
  </StrictMode>,
);
