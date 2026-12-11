// GitHub Pages serves the web build from /<repo>/, so the base path is set at build time.
module.exports = ({ config }) => ({
  ...config,
  experiments: { ...config.experiments, baseUrl: process.env.WEB_BASE_PATH || '' },
});
