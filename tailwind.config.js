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
        // Frequently used but previously undefined utility colors
        "rayan-light": "#f8fafc", // light background / text contrast
        "rayan-gray": "#6b7280", // neutral gray for secondary text & UI
        "Druze-green": "#2d5a27",
        "Druze-gold": "#d4af37",
        "Druze-blue": "#1e3a8a",
        "shaka-purple": "#7256ff",
        "shaka-purple-light": "#8b5cf6",
        // Brand accent extracted from logo (tweak as actual logo colors evolve)
        "logo-primary": "#e94560",
        "logo-secondary": "#16213e",
        // Standard brand palette (hex + accessible reference names)
        "brand-green": "#00804A",
        "brand-red": "#D2162D",
        "brand-yellow": "#FFD706",
        "brand-blue": "#0038B8",
        "brand-white": "#FFFFFF",
        // Aliases for semantic usage (keep backwards compatibility)
        success: "#00804A",
        danger: "#D2162D",
        warning: "#FFD706",
        info: "#0038B8",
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
      backgroundImage: {
        // Use with class `bg-logo-mark` for decorative logo accents
        "logo-mark": "url('/images/logo.svg')",
      },
      boxShadow: {
        "logo-glow":
          "0 0 0 2px rgba(233,69,96,0.4), 0 0 12px -2px rgba(233,69,96,0.6)",
      },
      spacing: {
        // Consistent logo block sizing utilities: w-logo / h-logo via class w-logo h-logo
        logo: "4.5rem",
      },
      borderRadius: {
        logo: "1.25rem",
      },
    },
  },
  plugins: [],
};
