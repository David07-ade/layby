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
        "2xl": ["1.95rem", { lineHeight: "1.1" }],
        "3xl": ["2.44rem", { lineHeight: "1.05" }],
        "4xl": ["3.05rem", { lineHeight: "1" }],
        "5xl": ["3.8rem", { lineHeight: "0.98" }],
      },
      borderRadius: { sm: "6px", md: "12px", lg: "20px", xl: "28px" },
      boxShadow: {
        lift: "0 1px 0 rgb(var(--line) / .6), 0 12px 32px -18px rgb(var(--shadow) / .55)",
      },
      maxWidth: { page: "1160px" },
    },
  },
  plugins: [],
};
