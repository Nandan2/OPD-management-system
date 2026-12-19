/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        navy: {
          50: '#f2f6fb',
          100: '#e2ebf6',
          200: '#c5d8ed',
          300: '#9bbde0',
          400: '#6a9ccf',
          500: '#487dba',
          600: '#36629d',
          700: '#2d4e80',
          800: '#1c355d',
          900: '#0f2342',
          950: '#08172d',
        },
        paper: '#f3f6fa',
        line: '#e2e8f0',
        signal: '#0d9488',
      },
      fontFamily: {
        sans: ['"Public Sans"', '"Noto Sans Devanagari"', 'ui-sans-serif', 'system-ui', 'Segoe UI', 'sans-serif'],
        display: ['"Familjen Grotesk"', '"Public Sans"', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        mono: ['"Spline Sans Mono"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      borderRadius: {
        control: '0.5rem',
        panel: '0.875rem',
        hero: '1.375rem',
      },
      spacing: {
        '4.5': '1.125rem',
        '18': '4.5rem',
      },
      boxShadow: {
        float: '0 18px 44px -18px rgba(8, 23, 45, 0.28), 0 2px 6px rgba(8, 23, 45, 0.06)',
        header: '0 6px 18px -12px rgba(8, 23, 45, 0.22)',
        tooltip: '0 10px 28px -12px rgba(8, 23, 45, 0.24), 0 1px 2px rgba(8, 23, 45, 0.06)',
        insetTop: 'inset 0 1px 0 rgba(255, 255, 255, 0.08)',
      },
      keyframes: {
        'tag-drop': {
          '0%': { opacity: '0', transform: 'translateY(-18px) rotate(-1.6deg)' },
          '68%': { opacity: '1', transform: 'translateY(3px) rotate(0.5deg)' },
          '100%': { opacity: '1', transform: 'translateY(0) rotate(0deg)' },
        },
        'ecg-draw': {
          '0%': { strokeDashoffset: '1400' },
          '100%': { strokeDashoffset: '0' },
        },
        'draw-line': {
          '0%': { strokeDashoffset: '1200' },
          '100%': { strokeDashoffset: '0' },
        },
        'modal-in': {
          '0%': { opacity: '0', transform: 'translateY(7px) scale(0.98)' },
          '100%': { opacity: '1', transform: 'translateY(0) scale(1)' },
        },
        'toast-in': {
          '0%': { opacity: '0', transform: 'translateX(18px)' },
          '100%': { opacity: '1', transform: 'translateX(0)' },
        },
        'toast-timer': {
          '0%': { transform: 'scaleX(1)' },
          '100%': { transform: 'scaleX(0)' },
        },
        shimmer: {
          '0%': { backgroundPosition: '-600px 0' },
          '100%': { backgroundPosition: '600px 0' },
        },
        'pulse-soft': {
          '0%, 100%': { opacity: '1', transform: 'scale(1)' },
          '50%': { opacity: '0.45', transform: 'scale(0.82)' },
        },
      },
      animation: {
        'tag-drop': 'tag-drop 0.45s cubic-bezier(0.2, 0.75, 0.25, 1) both',
        'ecg-draw': 'ecg-draw 1.7s cubic-bezier(0.3, 0.7, 0.2, 1) 0.15s both',
        'modal-in': 'modal-in 0.16s cubic-bezier(0.2, 0.7, 0.2, 1) both',
        'toast-in': 'toast-in 0.22s cubic-bezier(0.2, 0.7, 0.2, 1) both',
        'toast-timer': 'toast-timer 5.2s linear forwards',
        shimmer: 'shimmer 1.8s linear infinite',
        'pulse-soft': 'pulse-soft 2.2s ease-in-out infinite',
      },
    },
  },
  plugins: [],
};
