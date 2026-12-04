/** @type {import('tailwindcss').Config} */

// -----------------------------------------------------------------------------
// Rebranding tip:
// The single `accent` color below is what drives buttons, active nav states,
// and focus rings. To change the brand color of the entire dashboard, update
// the --accent and --accent-foreground CSS variables in src/index.css.
// -----------------------------------------------------------------------------

export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      screens: {
        'mid':  '1080px',   // 2 כרטיסים בשורה
        'wide': '1440px',   // 3 כרטיסים בשורה
        'huge': '1920px',   // 4 כרטיסים בשורה
      },
      colors: {
        accent: 'rgb(var(--accent) / <alpha-value>)',
        'accent-foreground': 'rgb(var(--accent-foreground) / <alpha-value>)',
      },
      fontFamily: {
        sans: ['SiteFont', 'sans-serif'],
      },
    },
  },
  plugins: [],
};
