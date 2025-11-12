export default {
  content: [
    "./components/**/*.{js,vue,ts}",
    "./layouts/**/*.vue",
    "./pages/**/*.vue",
    "./plugins/**/*.{js,ts}",
    "./app/**/*.{js,vue,ts}",
    "./nuxt.config.{js,ts}",
    "./app.vue",
  ],
  theme: {
    extend: {
      colors: {
        "rayan-dark": "#1a1a2e",
        "rayan-purple": "#16213e",
        "rayan-orange": "#e94560",
        "islamic-green": "#2d5a27",
        "islamic-gold": "#d4af37",
        "islamic-blue": "#1e3a8a",
        "shaka-purple": "#7256ff",
        "shaka-purple-light": "#8b5cf6",
      },
      fontFamily: {
        arabic: [
          "Cairo",
          "Noto Sans Arabic",
          "Amiri",
          "Tajawal",
          "Arial",
          "sans-serif",
        ],
        english: ["Inter", "Roboto", "Segoe UI", "Arial", "sans-serif"],
      },
      animation: {
        float: "float 6s ease-in-out infinite",
        "pulse-glow": "pulse-glow 2s ease-in-out infinite",
      },
      backdropBlur: {
        xl: "20px",
      },
    },
  },
  plugins: [],
};
