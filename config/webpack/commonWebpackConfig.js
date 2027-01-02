// The source code including full typescript support is available at:
// https://github.com/shakacode/react_on_rails_tutorial_with_ssr_and_hmr_fast_refresh/blob/master/config/webpack/commonWebpackConfig.js

// Common configuration applying to client and server configuration
const path = require('path');
const { generateWebpackConfig, merge } = require('shakapacker');

const commonOptions = {
  resolve: {
    // Add .res.js extension for ReScript-compiled modules (modern ReScript convention)
    extensions: ['.css', '.ts', '.tsx', '.res.js'],
    modules: [path.resolve(__dirname, '../../client/app'), 'node_modules'],
    // Shim for third-party packages (notably rescript-react-on-rails) that import
    // 'react-on-rails' directly and can't be source-rewritten to react-on-rails-pro.
    // Without this, Pro and core coexist in the bundle and trigger the runtime error
    // "Cannot mix react-on-rails (core) with react-on-rails-pro".
    // First-party code imports 'react-on-rails-pro' directly, so this alias is only
    // needed for the third-party exact-specifier case — hence the `$` suffix (no
    // sub-path rewrites, since Pro's package exports differ from core's).
    alias: {
      'react-on-rails$': 'react-on-rails-pro',
    },
  },
};

// Sass resource loader config - globally imports app variables
const sassLoaderConfig = {
  loader: 'sass-resources-loader',
  options: {
    resources: './client/app/assets/styles/app-variables.scss',
  },
};

const ignoreWarningsConfig = {
  // React 19 uses react-dom/client but not all deps have migrated yet
  ignoreWarnings: [/Module not found: Error: Can't resolve 'react-dom\/client'/],
};

const getLoaderName = (loader) => (typeof loader === 'string' ? loader : loader?.loader);

const isRegExp = (value) => Object.prototype.toString.call(value) === '[object RegExp]';

const isScssRule = (rule) =>
  Boolean(
    rule &&
      Array.isArray(rule.use) &&
      ((isRegExp(rule.test) && '.scss'.match(rule.test)) ||
        (typeof rule.test === 'string' && rule.test.length > 0 && '.scss'.endsWith(rule.test))),
  );

const updateCssLoader = (loader) => {
  const loaderName = getLoaderName(loader);
  if (
    typeof loader !== 'object' ||
    loader === null ||
    typeof loaderName !== 'string' ||
    !loaderName.includes('css-loader') ||
    !loader.options?.modules
  ) {
    return loader;
  }

  let existingModules = {};
  if (typeof loader.options.modules === 'object' && !Array.isArray(loader.options.modules)) {
    existingModules = loader.options.modules;
  } else if (typeof loader.options.modules === 'string') {
    existingModules = { mode: loader.options.modules };
  }

  return {
    ...loader,
    options: {
      ...loader.options,
      modules: {
        ...existingModules,
        namedExport: false,
        exportLocalsConvention: 'camelCase',
      },
    },
  };
};

// Use modern API for better performance and to support sass-resources-loader
// (uses the Sass JavaScript API instead of the legacy Node API)
const updateSassLoader = (loader) => {
  const loaderName = getLoaderName(loader);
  if (typeof loaderName !== 'string' || !loaderName.includes('sass-loader')) {
    return loader;
  }

  if (typeof loader === 'string') {
    return {
      loader,
      options: { api: 'modern' },
    };
  }

  return {
    ...loader,
    options: {
      ...loader.options,
      api: 'modern',
    },
  };
};

const updateRule = (rule, isScss) => {
  if (!Array.isArray(rule?.use)) {
    return rule;
  }

  let changed = isScss;
  const updatedUse = rule.use.map((loader) => {
    let nextLoader = updateCssLoader(loader);
    if (isScss) {
      nextLoader = updateSassLoader(nextLoader);
    }
    if (nextLoader !== loader) {
      changed = true;
    }
    return nextLoader;
  });

  if (!changed) {
    return rule;
  }

  return {
    ...rule,
    use: isScss
      ? [...updatedUse, { ...sassLoaderConfig, options: { ...sassLoaderConfig.options } }]
      : updatedUse,
  };
};

/**
 * Generates the common webpack/rspack configuration used by both client and server bundles.
 *
 * Updates CSS and Sass loader options immutably via object and array spreads so shared
 * objects returned by Shakapacker are never mutated in place.
 *
 * Key customizations:
 * - CSS Modules: Configured for default exports (namedExport: false) for backward compatibility
 * - Sass: Configured with modern API and global variable imports
 * - ReScript: Added .res.js to resolve extensions (modern ReScript v11+ convention)
 *
 * @returns {Object} Webpack/Rspack configuration object (auto-detected based on shakapacker.yml)
 */
const commonWebpackConfig = () => {
  const baseWebpackConfig = generateWebpackConfig();
  const hasRulesArray = Array.isArray(baseWebpackConfig.module?.rules);
  const baseRules = hasRulesArray ? baseWebpackConfig.module.rules : [];

  const scssConfigIndex = baseRules.findIndex(isScssRule);

  if (scssConfigIndex === -1) {
    console.warn('No SCSS rule with use array found in webpack config');
    // Not throwing error since config might work without SCSS
  }

  // Fix CSS Modules to use default exports for backward compatibility
  // Shakapacker 9 changed default to namedExport: true, breaking existing imports like:
  // import css from './file.module.scss'
  // This ensures css is an object with properties, not undefined
  const updatedRules = baseRules.map((rule, index) => updateRule(rule, index === scssConfigIndex));
  const updatedBaseConfig = hasRulesArray
    ? {
        ...baseWebpackConfig,
        module: {
          ...baseWebpackConfig.module,
          rules: updatedRules,
        },
      }
    : baseWebpackConfig;

  return merge({}, updatedBaseConfig, commonOptions, ignoreWarningsConfig);
};

module.exports = commonWebpackConfig;
