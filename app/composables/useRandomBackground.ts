import { ref, onMounted } from 'vue'
import { getAssetPath } from '../utils/assets'

// List of background images available
const backgroundImages = [
  'backgroundMic.svg',
  'mixer.svg', 
  'mixer.svg',
  'backgroundMic.svg',
  'mixer.svg'
]

export function useRandomBackground() {
  // Set a default fallback background color/gradient for SSR
  const currentBackground = ref('linear-gradient(135deg, #667eea 0%, #764ba2 100%)')
  
  const getRandomBackground = () => {
    const randomIndex = Math.floor(Math.random() * backgroundImages.length)
    return getAssetPath(`images/background/${backgroundImages[randomIndex]}`)
  }
  
  const setRandomBackground = () => {
    // Only set image background on client side to avoid SSR issues
    if (process.client) {
      currentBackground.value = `url('${getRandomBackground()}')`
    }
  }
  
  // Set initial random background on mount (client-side only)
  onMounted(() => {
    setRandomBackground()
  })
  
  return {
    currentBackground,
    setRandomBackground,
    getRandomBackground,
    backgroundImages
  }
}

// Global utility function for getting random background
export const getRandomBackgroundImage = () => {
  const randomIndex = Math.floor(Math.random() * backgroundImages.length)
  return getAssetPath(`images/background/${backgroundImages[randomIndex]}`)
}