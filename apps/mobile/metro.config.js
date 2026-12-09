// Expo SDK 52+ configures Metro for pnpm workspaces automatically (watchFolders, node_modules paths).
const { getDefaultConfig } = require("expo/metro-config");

module.exports = getDefaultConfig(__dirname);
