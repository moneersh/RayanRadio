/**
 * Puppeteer configuration for dynamic rendering
 */
export default {
  cacheDirectory: "./node_modules/.cache/puppeteer",
  executablePath: process.env.PUPPETEER_EXECUTABLE_PATH || undefined,
  skipDownload: false,
};
