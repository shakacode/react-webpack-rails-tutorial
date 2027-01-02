/* eslint-disable global-require */
const { merge } = require('webpack-merge');

const deepFreeze = (value) => {
  if (value && typeof value === 'object' && !(value instanceof RegExp)) {
    Object.freeze(value);
    Object.values(value).forEach(deepFreeze);
  }
  return value;
};

const findLoader = (rule, loaderName) =>
  Array.isArray(rule?.use)
    ? rule.use.find((l) => (typeof l === 'string' ? l : l?.loader)?.includes(loaderName))
    : undefined;

const makeSharedBase = () => {
  const cssModules = { auto: true, namedExport: true, exportLocalsConvention: 'camelCaseOnly' };
  const sassOptions = { sourceMap: true, sassOptions: { quietDeps: true } };
  const base = {
    entry: { app: './client/app/packs/client-bundle.js' },
    module: {
      rules: [
        { oneOf: [{ resourceQuery: /raw/, type: 'asset/source' }] },
        {
          test: /\.(css)$/i,
          use: ['style-loader', { loader: 'css-loader', options: { sourceMap: true, modules: cssModules } }],
        },
        {
          test: /\.(scss|sass)$/i,
          use: [
            'style-loader',
            { loader: 'css-loader', options: { sourceMap: true, modules: { ...cssModules } } },
            { loader: 'sass-loader', options: sassOptions },
          ],
        },
        { test: /\.(js|jsx)$/, use: () => [{ loader: 'swc-loader' }] },
      ],
    },
  };
  return { base, cssModules, sassOptions };
};

describe('commonWebpackConfig', () => {
  describe('immutable loader updates', () => {
    beforeEach(() => jest.resetModules());
    afterEach(() => {
      jest.dontMock('shakapacker');
      jest.restoreAllMocks();
    });

    const loadWithBase = (factory) => {
      jest.doMock('shakapacker', () => ({ generateWebpackConfig: factory, merge }));
      return require('../../../config/webpack/commonWebpackConfig');
    };

    test.each([false, true])('does not mutate shared base config when frozen=%s', (freeze) => {
      const { base, cssModules, sassOptions } = makeSharedBase();
      if (freeze) deepFreeze(base);

      const commonWebpackConfig = loadWithBase(() => base);
      const result1 = commonWebpackConfig();
      const result2 = commonWebpackConfig();

      const cssLoader1 = findLoader(result1.module.rules[1], 'css-loader');
      const scssRule1 = result1.module.rules[2];
      const scssRule2 = result2.module.rules[2];
      const sassLoader1 = findLoader(scssRule1, 'sass-loader');
      const resources1 = scssRule1.use.filter((l) => l?.loader === 'sass-resources-loader');
      const resources2 = scssRule2.use.filter((l) => l?.loader === 'sass-resources-loader');

      expect(cssLoader1.options.modules).toEqual({
        auto: true,
        namedExport: false,
        exportLocalsConvention: 'camelCase',
      });
      expect(findLoader(scssRule1, 'css-loader').options.modules).toEqual({
        auto: true,
        namedExport: false,
        exportLocalsConvention: 'camelCase',
      });
      expect(sassLoader1.options).toEqual({
        sourceMap: true,
        sassOptions: { quietDeps: true },
        api: 'modern',
      });
      expect(resources1).toEqual([
        {
          loader: 'sass-resources-loader',
          options: { resources: './client/app/assets/styles/app-variables.scss' },
        },
      ]);
      expect(resources2).toHaveLength(1);
      expect(scssRule1.use[scssRule1.use.length - 1]).toBe(resources1[0]);
      expect(resources1[0].options).not.toBe(resources2[0].options);

      // Shared base objects and references remain untouched
      expect(cssLoader1.options.modules).not.toBe(cssModules);
      expect(sassLoader1.options).not.toBe(sassOptions);
      expect(scssRule1.use).not.toBe(base.module.rules[2].use);
      expect(cssModules).toEqual({
        auto: true,
        namedExport: true,
        exportLocalsConvention: 'camelCaseOnly',
      });
      expect(sassOptions).toEqual({ sourceMap: true, sassOptions: { quietDeps: true } });
      expect(base.module.rules[2].use).toHaveLength(3);

      // Mutating one result does not leak into another
      cssLoader1.options.modules.exportOnlyLocals = true;
      expect(
        findLoader(result2.module.rules[1], 'css-loader').options.modules.exportOnlyLocals,
      ).toBeUndefined();
    });

    it('handles string and optionless sass-loader entries immutably', () => {
      const stringBase = deepFreeze({
        module: { rules: [{ test: /\.scss$/i, use: ['style-loader', 'sass-loader'] }] },
      });
      const stringResult = loadWithBase(() => stringBase)();
      expect(findLoader(stringResult.module.rules[0], 'sass-loader')).toEqual({
        loader: 'sass-loader',
        options: { api: 'modern' },
      });
      expect(stringBase.module.rules[0].use).toEqual(['style-loader', 'sass-loader']);

      jest.resetModules();

      const noOptionsBase = deepFreeze({
        module: { rules: [{ test: /\.scss$/i, use: [{ loader: 'sass-loader' }] }] },
      });
      const noOptionsResult = loadWithBase(() => noOptionsBase)();
      expect(findLoader(noOptionsResult.module.rules[0], 'sass-loader')).toEqual({
        loader: 'sass-loader',
        options: { api: 'modern' },
      });
      expect(noOptionsBase.module.rules[0].use[0]).toEqual({ loader: 'sass-loader' });
    });

    it('warns when no SCSS rule exists and preserves non-module css-loader', () => {
      const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
      const base = deepFreeze({
        module: {
          rules: [
            { use: ['style-loader'] },
            {
              test: /\.css$/i,
              use: [
                { loader: 'css-loader', options: { modules: { auto: true } } },
                { loader: 'css-loader', options: { modules: false } },
              ],
            },
          ],
        },
      });

      const result = loadWithBase(() => base)();
      expect(warnSpy).toHaveBeenCalledWith('No SCSS rule with use array found in webpack config');
      expect(result.module.rules[0].use).toEqual(['style-loader']);
      expect(result.module.rules[1].use[0].options.modules).toEqual({
        auto: true,
        namedExport: false,
        exportLocalsConvention: 'camelCase',
      });
      expect(result.module.rules[1].use[1].options.modules).toBe(false);
    });
  });

  describe('real Shakapacker smoke test', () => {
    beforeEach(() => jest.resetModules());

    it('configures CSS/Sass rules and keeps client, server, and RSC CSS modules isolated', () => {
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
      expect(findLoader(scssRule, 'sass-loader').options).toMatchObject({ api: 'modern' });
      expect(findLoader(scssRule, 'sass-resources-loader')).toEqual({
        loader: 'sass-resources-loader',
        options: { resources: './client/app/assets/styles/app-variables.scss' },
      });

      const clientCss = clientWebpackConfig().module.rules.find((r) => r.test && '.css'.match(r.test));
      const serverCss = serverWebpackConfig().module.rules.find((r) => r.test && '.css'.match(r.test));
      const rscCss = rscWebpackConfig().module.rules.find((r) => r.test && '.css'.match(r.test));

      expect(findLoader(serverCss, 'css-loader').options.modules.exportOnlyLocals).toBe(true);
      expect(findLoader(rscCss, 'css-loader').options.modules.exportOnlyLocals).toBe(true);
      expect(findLoader(clientCss, 'css-loader').options.modules.exportOnlyLocals).toBeUndefined();
    });
  });
});
