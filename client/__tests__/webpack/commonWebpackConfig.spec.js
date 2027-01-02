/* eslint-disable global-require */
const { merge } = require('webpack-merge');

const deepFreeze = (value) => {
  if (value && typeof value === 'object' && !(value instanceof RegExp)) {
    Object.freeze(value);
    Object.values(value).forEach((entry) => {
      deepFreeze(entry);
    });
  }
  return value;
};

const findLoader = (rule, loaderName) => {
  if (!Array.isArray(rule?.use)) return undefined;
  return rule.use.find((loader) => {
    const name = typeof loader === 'string' ? loader : loader?.loader;
    return typeof name === 'string' && name.includes(loaderName);
  });
};

describe('commonWebpackConfig', () => {
  describe('immutable loader updates (mocked Shakapacker)', () => {
    beforeEach(() => {
      jest.resetModules();
    });

    afterEach(() => {
      jest.dontMock('shakapacker');
      jest.restoreAllMocks();
    });

    const loadWithMockBase = (baseConfigFactory) => {
      jest.doMock('shakapacker', () => ({
        generateWebpackConfig: baseConfigFactory,
        merge,
      }));
      return require('../../../config/webpack/commonWebpackConfig');
    };

    it('updates CSS and Sass loader options without mutating mutable or frozen shared base configs', () => {
      const makeSharedBaseConfig = () => {
        const sharedCssModules = {
          auto: true,
          namedExport: true,
          exportLocalsConvention: 'camelCaseOnly',
        };
        const sharedSassOptions = {
          sourceMap: true,
          sassOptions: { quietDeps: true },
        };
        const baseConfig = {
          entry: { app: './client/app/packs/client-bundle.js' },
          module: {
            rules: [
              { oneOf: [{ resourceQuery: /raw/, type: 'asset/source' }] },
              {
                test: /\.(css)$/i,
                use: [
                  'style-loader',
                  {
                    loader: 'css-loader',
                    options: {
                      sourceMap: true,
                      modules: sharedCssModules,
                    },
                  },
                ],
              },
              {
                test: /\.(scss|sass)$/i,
                use: [
                  'style-loader',
                  {
                    loader: 'css-loader',
                    options: {
                      sourceMap: true,
                      modules: {
                        auto: true,
                        namedExport: true,
                        exportLocalsConvention: 'camelCaseOnly',
                      },
                    },
                  },
                  {
                    loader: 'sass-loader',
                    options: sharedSassOptions,
                  },
                ],
              },
              {
                test: /\.(js|jsx)$/,
                use: () => [{ loader: 'swc-loader' }],
              },
            ],
          },
        };
        return { baseConfig, sharedCssModules, sharedSassOptions };
      };

      const verifyConfig = (freeze) => {
        jest.resetModules();
        const { baseConfig, sharedCssModules, sharedSassOptions } = makeSharedBaseConfig();
        if (freeze) {
          deepFreeze(baseConfig);
        }

        const commonWebpackConfig = loadWithMockBase(() => baseConfig);
        const result1 = commonWebpackConfig();
        const result2 = commonWebpackConfig();

        const cssRule1 = result1.module.rules.find((r) => r.test?.toString() === '/\\.(css)$/i');
        const scssRule1 = result1.module.rules.find((r) => r.test?.toString() === '/\\.(scss|sass)$/i');
        const cssRule2 = result2.module.rules.find((r) => r.test?.toString() === '/\\.(css)$/i');

        const cssLoader1 = findLoader(cssRule1, 'css-loader');
        const scssCssLoader1 = findLoader(scssRule1, 'css-loader');
        const sassLoader1 = findLoader(scssRule1, 'sass-loader');
        const sassResourcesLoader1 = findLoader(scssRule1, 'sass-resources-loader');

        expect(cssLoader1.options.modules).toEqual({
          auto: true,
          namedExport: false,
          exportLocalsConvention: 'camelCase',
        });
        expect(scssCssLoader1.options.modules).toEqual({
          auto: true,
          namedExport: false,
          exportLocalsConvention: 'camelCase',
        });
        expect(sassLoader1.options).toEqual({
          sourceMap: true,
          sassOptions: { quietDeps: true },
          api: 'modern',
        });
        expect(sassResourcesLoader1).toEqual({
          loader: 'sass-resources-loader',
          options: { resources: './client/app/assets/styles/app-variables.scss' },
        });

        // Returned objects do not alias shared base references
        expect(cssLoader1.options.modules).not.toBe(sharedCssModules);
        expect(sassLoader1.options).not.toBe(sharedSassOptions);
        expect(scssRule1.use).not.toBe(baseConfig.module.rules[2].use);

        // Shared base objects remain completely unchanged
        expect(sharedCssModules).toEqual({
          auto: true,
          namedExport: true,
          exportLocalsConvention: 'camelCaseOnly',
        });
        expect(sharedSassOptions).toEqual({
          sourceMap: true,
          sassOptions: { quietDeps: true },
        });
        expect(baseConfig.module.rules[2].use).toHaveLength(3);

        // Mutating one generated config does not affect subsequent configs
        cssLoader1.options.modules.exportOnlyLocals = true;
        const cssLoader2 = findLoader(cssRule2, 'css-loader');
        expect(cssLoader2.options.modules.exportOnlyLocals).toBeUndefined();
      };

      verifyConfig(false);
      verifyConfig(true);
    });

    it('handles string sass-loader and sass-loader without options immutably', () => {
      const stringBase = deepFreeze({
        module: {
          rules: [{ test: /\.scss$/i, use: ['style-loader', 'sass-loader'] }],
        },
      });
      const commonWithString = loadWithMockBase(() => stringBase);
      const stringResult = commonWithString();
      const stringSassLoader = findLoader(stringResult.module.rules[0], 'sass-loader');

      expect(stringSassLoader).toEqual({
        loader: 'sass-loader',
        options: { api: 'modern' },
      });
      expect(stringBase.module.rules[0].use).toEqual(['style-loader', 'sass-loader']);

      jest.resetModules();

      const noOptionsBase = deepFreeze({
        module: {
          rules: [{ test: /\.scss$/i, use: [{ loader: 'sass-loader' }] }],
        },
      });
      const commonWithoutOptions = loadWithMockBase(() => noOptionsBase);
      const noOptionsResult = commonWithoutOptions();
      const noOptionsSassLoader = findLoader(noOptionsResult.module.rules[0], 'sass-loader');

      expect(noOptionsSassLoader).toEqual({
        loader: 'sass-loader',
        options: { api: 'modern' },
      });
      expect(noOptionsBase.module.rules[0].use[0]).toEqual({ loader: 'sass-loader' });
    });

    it('handles boolean and string css-loader modules and leaves non-module css-loaders untouched', () => {
      const base = deepFreeze({
        module: {
          rules: [
            {
              test: /\.css$/i,
              use: [
                { loader: 'css-loader', options: { modules: true } },
                { loader: 'css-loader', options: { modules: 'local' } },
                { loader: 'css-loader', options: { modules: false } },
              ],
            },
            {
              test: /\.scss$/i,
              use: ['sass-loader'],
            },
          ],
        },
      });

      const commonWebpackConfig = loadWithMockBase(() => base);
      const result = commonWebpackConfig();
      const cssUse = result.module.rules[0].use;

      expect(cssUse[0].options.modules).toEqual({
        namedExport: false,
        exportLocalsConvention: 'camelCase',
      });
      expect(cssUse[1].options.modules).toEqual({
        mode: 'local',
        namedExport: false,
        exportLocalsConvention: 'camelCase',
      });
      expect(cssUse[2].options.modules).toBe(false);
    });

    it('warns and still returns merged config when no SCSS rule with array use exists', () => {
      const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
      const base = deepFreeze({
        module: {
          rules: [
            { use: ['style-loader'] },
            { test: /\.css$/i, use: [{ loader: 'css-loader', options: { modules: { auto: true } } }] },
          ],
        },
      });

      const commonWebpackConfig = loadWithMockBase(() => base);
      const result = commonWebpackConfig();

      expect(warnSpy).toHaveBeenCalledWith('No SCSS rule with use array found in webpack config');
      expect(result.module.rules[0].use).toEqual(['style-loader']);
      expect(result.module.rules[1].use[0].options.modules).toEqual({
        auto: true,
        namedExport: false,
        exportLocalsConvention: 'camelCase',
      });
    });
  });

  describe('real Shakapacker integration smoke test', () => {
    beforeEach(() => {
      jest.resetModules();
    });

    it('produces expected CSS/Sass rules and keeps client, server, and RSC CSS module configs isolated', () => {
      const commonWebpackConfig = require('../../../config/webpack/commonWebpackConfig');
      const clientWebpackConfig = require('../../../config/webpack/clientWebpackConfig');
      const { default: serverWebpackConfig } = require('../../../config/webpack/serverWebpackConfig');
      const rscWebpackConfig = require('../../../config/webpack/rscWebpackConfig');

      const commonConfig = commonWebpackConfig();
      const cssRule = commonConfig.module.rules.find((r) => r.test && '.css'.match(r.test));
      const scssRule = commonConfig.module.rules.find((r) => r.test && '.scss'.match(r.test));

      expect(findLoader(cssRule, 'css-loader').options.modules).toMatchObject({
        auto: true,
        namedExport: false,
        exportLocalsConvention: 'camelCase',
      });
      expect(findLoader(scssRule, 'css-loader').options.modules).toMatchObject({
        auto: true,
        namedExport: false,
        exportLocalsConvention: 'camelCase',
      });
      expect(findLoader(scssRule, 'sass-loader').options).toMatchObject({
        api: 'modern',
      });
      expect(findLoader(scssRule, 'sass-resources-loader')).toEqual({
        loader: 'sass-resources-loader',
        options: { resources: './client/app/assets/styles/app-variables.scss' },
      });

      const clientConfig = clientWebpackConfig();
      const serverConfig = serverWebpackConfig();
      const rscConfig = rscWebpackConfig();

      const clientCssRule = clientConfig.module.rules.find((r) => r.test && '.css'.match(r.test));
      const serverCssRule = serverConfig.module.rules.find((r) => r.test && '.css'.match(r.test));
      const rscCssRule = rscConfig.module.rules.find((r) => r.test && '.css'.match(r.test));

      expect(findLoader(serverCssRule, 'css-loader').options.modules.exportOnlyLocals).toBe(true);
      expect(findLoader(rscCssRule, 'css-loader').options.modules.exportOnlyLocals).toBe(true);
      expect(findLoader(clientCssRule, 'css-loader').options.modules.exportOnlyLocals).toBeUndefined();
    });
  });
});
