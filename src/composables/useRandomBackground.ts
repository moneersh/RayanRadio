import { ref } from 'vue'
import { getAssetPath } from '../utils/assets'

// List of background images available
const backgroundImages = [
  'backgroundMic.webp',
  'mixer.webp', 
  'mixer2.webp',
  'onair.webp',
  'wvud-radio-equipement.webp'
]

export function useRandomBackground() {
  // Keep the prerender and first client paint identical.
  const currentBackground = ref(getAssetPath('images/background/backgroundMic.webp'))
  
  const getRandomBackground = () => {
    const randomIndex = Math.floor(Math.random() * backgroundImages.length)
    return getAssetPath(`images/background/${backgroundImages[randomIndex]}`)
  }
  
  const setRandomBackground = () => {
    currentBackground.value = getRandomBackground()
  }
  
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
