/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        navy: { 950: '#070F3A', 900: '#08164F', 800: '#0B1B5E', 700: '#2B3F9E', 600: '#4A5FC1', 100: '#E8ECFF', 50: '#F4F5FA' },
        gold: { 500: '#F6B73C', 600: '#E5A526', 100: '#FFF0CC' },
        ink: '#121633',
        mute: '#5B6280',
      },
      fontFamily: {
        serif: ['Inter', 'system-ui', 'sans-serif'], // headings and amounts share the same sans
        sans: ['Inter', 'system-ui', 'sans-serif'],
      },
    },
  },
  plugins: [],
};
