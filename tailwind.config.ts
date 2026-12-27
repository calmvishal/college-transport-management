import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        // Official SAITM / St. Andrews Maroon institutional palette
        brand: {
          50: "#fdf2f4",
          100: "#f9e0e4",
          200: "#f2c2cb",
          300: "#e596a5",
          400: "#c45468",
          500: "#7f1d2d",
          600: "#691523",
          700: "#52101b",
          800: "#3d0b14",
          900: "#2b070e",
        },
        // Warm parchment / gold accent drawn from the institutional crest
        accent: {
          50: "#fbf7ee",
          100: "#f4e9cf",
          200: "#e8d29d",
          500: "#b58938",
          600: "#96702b",
          700: "#785720",
        },
      },
    },
  },
  plugins: [],
};

export default config;
