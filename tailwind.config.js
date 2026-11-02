/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    './src/**/*.vue',
    './src/*.vue',
    './src/App.vue'
  ],
  theme: {
    extend: {
      colors: {
        rayan: {
          blue: '#25397C',
          royal: '#1A4D9F',
          orange: '#F57E20',
          'orange-deep': '#F06225',
          dark: '#25397C',
          light: '#F5F7FC',
          gray: '#DEE5F3',
        },
      },
    },
    fontFamily: {      
      'sans': ['Poppins', 'sans-serif']
    }
  },
  plugins: [
    require("daisyui"), 
  ],
  daisyui: {
    themes: [
      {
        rayanfm: {
          "primary": "#25397C",
          "primary-focus": "#1A4D9F",
          "primary-content": "#FFFFFF",
          "secondary": "#1A4D9F",
          "secondary-content": "#FFFFFF",
          "accent": "#F57E20",
          "accent-focus": "#F06225",
          "accent-content": "#25397C",
          "neutral": "#25397C",
          "neutral-content": "#FFFFFF",
          "base-100": "#F5F7FC",
          "base-200": "#DEE5F3",
          "base-300": "#C6D2E9",
          "base-content": "#25397C",
          "info": "#1A4D9F",
          "success": "#10b981",        // green
          "warning": "#F57E20",
          "error": "#ef4444",          // red
        },
      },
    ],
  }
}

