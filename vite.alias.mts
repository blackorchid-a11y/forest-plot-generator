import { resolve } from 'node:path';

export const alias = {
  '@core': resolve('src/core'),
  '@charts': resolve('src/charts'),
  '@ui': resolve('src/renderer/ui'),
  '@app': resolve('src/renderer')
};
