import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.dirname(fileURLToPath(import.meta.url));
/** @type {import('next').NextConfig} */
export default {transpilePackages:['@tectonic/schemas','@tectonic/db','@tectonic/core','@tectonic/modules','@tectonic/ui','@tectonic/renderer','@tectonic/model-gateway','@tectonic/agents','@tectonic/eval'],outputFileTracingRoot:path.join(root,'../..'),experimental:{serverActions:{bodySizeLimit:'5mb'}},webpack:(c)=>{c.resolve.alias={...c.resolve.alias};return c}};
