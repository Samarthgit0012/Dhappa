// GitHub Pages serves the web build from /<repo>/, so the base path is set at build time.
// The iPhone upload job numbers each build, because the App Store refuses repeats.
module.exports = ({ config }) => ({
  ...config,
  ios: { ...config.ios, buildNumber: process.env.BUILD_NUMBER || '1' },
  experiments: { ...config.experiments, baseUrl: process.env.WEB_BASE_PATH || '' },
});
