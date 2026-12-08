export default {
  content: [
    './index.html',
    './src/**/*.{js,ts,jsx,tsx}',
  ],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        // Brand/primary accent - emerald green, in the spirit of Sure (Maybe
        // Finance) and MoneyMatter's green-forward fintech palettes.
        primary: {
          50: '#ecfdf5',
          100: '#d1fae5',
          200: '#a7f3d0',
          300: '#6ee7b7',
          400: '#34d399',
          500: '#10b981',
          600: '#059669',
          700: '#047857',
          800: '#065f46',
          900: '#064e3b',
        },
      },
      borderRadius: {
        // Sure's design tokens: cards use a slightly larger radius than
        // controls (inputs/buttons/pills use the smaller one).
        card: '0.875rem', // ~14px
        control: '0.5rem', // 8px
      },
      boxShadow: {
        // Subtle "border + shadow" card treatment used by Sure's DS::Card
        // (shadow-border-xs): a hairline border plus a very soft shadow.
        card: '0 1px 2px 0 rgb(0 0 0 / 0.04), 0 1px 1px 0 rgb(0 0 0 / 0.03)',
        'card-hover': '0 4px 12px -2px rgb(0 0 0 / 0.08), 0 2px 4px -2px rgb(0 0 0 / 0.04)',
      },
    },
  },
  plugins: [],
};
