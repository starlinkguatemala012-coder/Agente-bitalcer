import fs from 'node:fs';
const content = fs.readFileSync('ai-agent/agent.js', 'utf8');
const lines = content.split('\n');
const extracted = lines.slice(1330, 1450).join('\n');
console.log(extracted);
