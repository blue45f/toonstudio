const { createRequire } = require("node:module");

const pluginReactRequire = createRequire(require.resolve("@vitejs/plugin-react"));
const reactCompilerBabelPluginPath = pluginReactRequire.resolve("babel-plugin-react-compiler");

module.exports = function webReactCompilerBabelPreset(_api, options = {}) {
  return {
    plugins: [[reactCompilerBabelPluginPath, options]],
  };
};
