import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import './index.css';
import { configured } from './lib/api.js';
import { SessionProvider } from './lib/session.jsx';
import { ToastProvider } from './components/Toast.jsx';
import PinGate from './components/PinGate.jsx';
import StaffApp from './pages/StaffApp.jsx';
import AdminApp from './pages/AdminApp.jsx';
import Setup from './pages/Setup.jsx';

function App() {
  if (!configured) return <Setup />;
  return (
    <BrowserRouter>
      <ToastProvider>
        <Routes>
          <Route path="/admin" element={
            <SessionProvider role="admin"><PinGate section="Admin"><AdminApp /></PinGate></SessionProvider>
          } />
          <Route path="*" element={
            <SessionProvider role="staff"><PinGate><StaffApp /></PinGate></SessionProvider>
          } />
        </Routes>
      </ToastProvider>
    </BrowserRouter>
  );
}

createRoot(document.getElementById('root')).render(<App />);

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}
