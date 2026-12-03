import { useEffect, useState } from 'react';
import { readPreference, writePreference } from '../preferences';

export default function usePersistentState(name, initial) {
  const [value, setValue] = useState(() => {
    const saved = readPreference(name);
    if (saved === null) return initial;
    try { return JSON.parse(saved); } catch (_) { return initial; }
  });
  useEffect(() => { writePreference(name, JSON.stringify(value)); }, [name, value]);
  return [value, setValue];
}
