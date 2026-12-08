/** @type {import('tailwindcss').Config} */
const v = (name) => `rgb(var(--${name}) / <alpha-value>)`;

export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  darkMode: ["class"],
  theme: {
    extend: {
      colors: {
        bg: v("bg"),
        surface: v("surface"),
        raised: v("raised"),
        ink: v("ink"),
        soft: v("soft"),
        line: v("line"),
        mint: v("mint"),
        sea: v("sea"),
        onsea: v("onsea"),
        brick: v("brick"),
        honey: v("honey"),
      },
      fontFamily: {
        display: ['"Familjen Grotesk"', '"Segoe UI"', "system-ui", "sans-serif"],
        body: ['"Atkinson Hyperlegible"', '"Segoe UI"', "system-ui", "sans-serif"],
      },
      fontSize: {
        // ~1.25 scale from 16px
        xs: ["0.8125rem", { lineHeight: "1.35" }],
        sm: ["0.875rem", { lineHeight: "1.45" }],
        base: ["1rem", { lineHeight: "1.55" }],
        lg: ["1.25rem", { lineHeight: "1.35" }],
        xl: ["1.5625rem", { lineHeight: "1.2" }],
        // display sizes keep enough leading that ascenders and descenders never meet a clipping edge
        "2xl": ["1.95rem", { lineHeight: "1.18" }],
        "3xl": ["2.44rem", { lineHeight: "1.14" }],
        "4xl": ["3.05rem", { lineHeight: "1.1" }],
        "5xl": ["3.8rem", { lineHeight: "1.08" }],
        "6xl": ["4.75rem", { lineHeight: "1.06" }],
      },
      borderRadius: { sm: "6px", md: "12px", lg: "20px", xl: "28px" },
      boxShadow: {
        // even all round: no offset, so corners never darken unevenly
        lift: "0 0 0 1px rgb(var(--line) / .02), 0 0 2px rgb(var(--shadow) / .06), 0 0 28px -8px rgb(var(--shadow) / .16)",
        float: "0 0 0 1px rgb(var(--line) / .03), 0 0 3px rgb(var(--shadow) / .08), 0 0 44px -10px rgb(var(--shadow) / .26)",
      },
      maxWidth: { page: "1440px", prose: "68ch" },
    },
  },
  plugins: [],
};
