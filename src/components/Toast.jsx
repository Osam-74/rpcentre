import React, { createContext, useCallback, useContext, useState } from 'react';

const T = createContext(() => {});
export const useToast = () => useContext(T);

export function ToastProvider({ children }) {
  const [items, setItems] = useState([]);
  const show = useCallback((msg, kind = 'ok') => {
    const id = Math.random();
    setItems((x) => [...x, { id, msg, kind }]);
    setTimeout(() => setItems((x) => x.filter((i) => i.id !== id)), 3200);
  }, []);
  return (
    <T.Provider value={show}>
      {children}
      <div className="fixed bottom-4 inset-x-0 z-[10000] flex flex-col items-center gap-2 px-4 pointer-events-none">
        {items.map((i) => (
          <div key={i.id} className={`pop pointer-events-auto rounded-xl px-4 py-3 text-sm font-bold shadow-lg ${i.kind === 'err' ? 'bg-red-600 text-white' : 'bg-navy-900 text-white'}`}>
            {i.msg}
          </div>
        ))}
      </div>
    </T.Provider>
  );
}
