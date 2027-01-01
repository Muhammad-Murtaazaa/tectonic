import {defineConfig} from 'vitest/config';
import path from 'node:path';
const pkgs=['schemas','db','core','modules','ui','renderer','model-gateway','agents','eval'];
export default defineConfig({resolve:{alias:Object.fromEntries(pkgs.map(p=>[`@tectonic/${p}`,path.resolve(__dirname,`packages/${p}/src/index.ts`)]))},test:{include:['packages/**/*.test.ts','apps/**/*.test.ts','tests/**/*.test.ts'],testTimeout:60000,hookTimeout:60000}});
