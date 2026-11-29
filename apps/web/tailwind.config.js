/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        bg: "#0B1220",
        panel: "#111A2E",
        line: "#1E2A44",
        ink: "#E6EDF7",
        muted: "#8FA0BF",
        accent: "#3B82F6",
        alert: "#EF4444",
        amber: "#F59E0B",
        ok: "#22C55E",
      },
      fontFamily: {
        sans: [
          "Inter",
          "Noto Sans Devanagari",
          "Noto Sans Tamil",
          "Noto Sans Malayalam",
          "system-ui",
          "sans-serif",
        ],
      },
    },
  },
  plugins: [],
};
