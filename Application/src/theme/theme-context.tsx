import React, { createContext, useContext, ReactNode, useMemo } from 'react';
import { tokens, type ThemeTokens } from './tokens';

interface ThemeContextValue {
  tokens: ThemeTokens;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

interface ThemeProviderProps {
  children: ReactNode;
}

export function ThemeProvider({ children }: ThemeProviderProps) {
  const value = useMemo(() => ({ tokens }), []);

  return (
    <ThemeContext.Provider value={value}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  const context = useContext(ThemeContext);
  if (!context) {
    // Fallback to static tokens if used outside provider during initial boot
    return { tokens };
  }
  return context;
}

