/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        navy: { 950: '#0A1240', 900: '#0D1B6E', 800: '#1A2FA8', 700: '#2A4FCF', 600: '#3D6BDF', 100: '#E8ECFF', 50: '#F2F4F9' },
        gold: { 500: '#E0A800', 600: '#C99700', 100: '#FFF4CC' },
        ink: '#0A0F1F',
        mute: '#5A5F7A',
      },
      fontFamily: {
        serif: ['Plus Jakarta Sans', 'Inter', 'system-ui', 'sans-serif'], // headings and amounts share the modern sans
        sans: ['Plus Jakarta Sans', 'Inter', 'system-ui', 'sans-serif'],
      },
    },
  },
  plugins: [],
};
