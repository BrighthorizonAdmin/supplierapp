/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        primary: {
          50: '#edf2fc',
          100: '#dbe6f9',
          200: '#b9cef2',
          300: '#89ace8',
          400: '#5284dc',
          500: '#2f6bd6',
          600: '#1b5bd0',
          700: '#174db0',
          800: '#173f8b',
          900: '#17356f',
        },
        canvas: 'var(--bv-bg)',
      },
      // Denser type scale to match the theme's 12.5–13px text (Tailwind's sm is 14px, base 16px…).
      fontSize: {
        sm: ['13px', '19px'],
        base: ['14px', '21px'],
        lg: ['16px', '24px'],
        xl: ['18px', '26px'],
        '2xl': ['21px', '28px'],
        '3xl': ['25px', '32px'],
      },
      fontFamily: {
        sans: ['Geist', 'Inter', 'system-ui', 'sans-serif'],
      },
      borderRadius: {
        '2xl': '0.875rem',
        '3xl': '1.25rem',
      },
      // Same shadows as buvvas-theme.css
      boxShadow: {
        card: '0 1px 2px rgba(0, 0, 0, 0.04)',
        'card-hover': '0 1px 2px rgba(0, 0, 0, 0.04), 0 10px 26px -14px rgba(0, 0, 0, 0.3)',
        brand: '0 1px 2px rgba(0, 0, 0, 0.12), 0 4px 10px -4px rgba(27, 91, 208, 0.55)',
        pop: '0 12px 32px -8px rgba(0, 0, 0, 0.2)',
      },
    },
  },
  plugins: [],
};
