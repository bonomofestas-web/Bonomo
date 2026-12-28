import { useEffect, useState } from 'react';

/** Valor que só muda depois que a pessoa para de digitar: evita uma consulta ao banco por tecla. */
export const useDebouncedValue = <T,>(value: T, ms = 300): T => {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    if (value === settled) return;
    // campo limpo volta na hora
    const timer = window.setTimeout(() => setSettled(value), value === '' ? 0 : ms);
    return () => window.clearTimeout(timer);
  }, [value, settled, ms]);
  return settled;
};
