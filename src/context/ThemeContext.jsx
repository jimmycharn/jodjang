import { createContext, useContext, useState, useEffect } from 'react';

const ThemeContext = createContext();

const FONT_SIZE_MAP = {
  sm: '14px',
  md: '16px',
  lg: '18px',
  xl: '20px'
};

export const ThemeProvider = ({ children }) => {
  const [theme, setTheme] = useState(() => localStorage.getItem('money_tracker_theme') || 'dark');
  const [fontScale, setFontScale] = useState(() => localStorage.getItem('money_tracker_font_scale') || 'md');

  useEffect(() => {
    localStorage.setItem('money_tracker_theme', theme);
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  useEffect(() => {
    localStorage.setItem('money_tracker_font_scale', fontScale);
    document.documentElement.style.fontSize = FONT_SIZE_MAP[fontScale] || '16px';
  }, [fontScale]);

  const toggleTheme = () => {
    setTheme(prev => prev === 'dark' ? 'light' : 'dark');
  };

  const themeStyles = `
    :root {
      --bg-primary: ${theme === 'dark' ? '#0a0a0a' : '#F5F7FA'};
      --bg-secondary: ${theme === 'dark' ? 'rgba(255, 255, 255, 0.05)' : '#FFFFFF'};
      --text-primary: ${theme === 'dark' ? '#FFFFFF' : '#1E293B'};
      --text-secondary: ${theme === 'dark' ? '#9CA3AF' : '#64748B'};
      --accent-color: ${theme === 'dark' ? '#F2D272' : '#B88F35'};
      --gold-gradient: linear-gradient(135deg, #C2993D 0%, #DFBE6F 24%, #FFF4C8 48%, #DFBE6F 72%, #AE842B 100%);
      --glass-bg: ${theme === 'dark' ? 'rgba(20, 20, 20, 0.7)' : 'rgba(255, 255, 255, 0.8)'};
      --glass-border: ${theme === 'dark' ? 'rgba(255, 255, 255, 0.1)' : 'rgba(0, 0, 0, 0.05)'};
      --card-shadow: ${theme === 'dark' ? '0 8px 32px 0 rgba(0, 0, 0, 0.37)' : '0 4px 20px rgba(0, 0, 0, 0.05)'};
    }
    body {
      background-color: var(--bg-primary);
      color: var(--text-primary);
    }
    .glass-dark {
      background: var(--glass-bg) !important;
      backdrop-filter: blur(12px) !important;
      -webkit-backdrop-filter: blur(12px) !important;
      border: 1px solid var(--glass-border) !important;
      box-shadow: var(--card-shadow) !important;
    }
    .gold-text {
      color: var(--accent-color) !important;
      text-shadow: ${theme === 'dark' ? '0 0 12px rgba(242, 210, 114, 0.35)' : 'none'};
    }
    .gold-bg {
      background: var(--gold-gradient) !important;
      box-shadow: inset 0 1px 0 rgba(255, 252, 232, 0.72), inset 0 -1px 0 rgba(138, 102, 24, 0.25), 0 6px 16px -4px rgba(174, 132, 43, 0.42);
    }
    .text-gray-500, .text-gray-600, .text-gray-400 { color: var(--text-secondary) !important; }
    .text-white, .text-gray-300 { color: var(--text-primary) !important; }
    .bg-\\[\\#1a1a1a\\] { background-color: var(--bg-secondary) !important; }
    .border-\\[\\#0a0a0a\\] { border-color: var(--bg-primary) !important; }
    .bg-\\[\\#0a0a0a\\] { background-color: var(--bg-primary) !important; }
    .bg-white\\/5 { background-color: var(--bg-secondary) !important; }
    .border-white\\/10 { border-color: var(--glass-border) !important; }
  `;

  return (
    <ThemeContext.Provider value={{ theme, toggleTheme, fontScale, setFontScale }}>
      <style>{themeStyles}</style>
      {children}
    </ThemeContext.Provider>
  );
};

export const useTheme = () => useContext(ThemeContext);

export default ThemeContext;
