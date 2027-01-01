import fs from 'node:fs';import path from 'node:path';
let bad=[];
function walk(d){for(const e of fs.readdirSync(d,{withFileTypes:true})){const p=path.join(d,e.name);if(e.isDirectory())walk(p);else if(/\.(ts|tsx|css)$/.test(e.name)){const t=fs.readFileSync(p,'utf8');const m=t.match(/#[0-9a-fA-F]{3,8}\b/g);if(m)bad.push(p+': '+m.slice(0,5).join(','))}}}
for(const d of ['packages/ui/src','packages/renderer/src'])if(fs.existsSync(d))walk(d);
if(bad.length){console.error('Hex colour literals found:\n'+bad.join('\n'));process.exit(1)}
console.log('lint ok: no hex literals in ui/renderer');
