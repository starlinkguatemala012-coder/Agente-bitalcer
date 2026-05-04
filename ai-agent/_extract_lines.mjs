import fs from 'node:fs';
import readline from 'node:readline';

const filePath = 'ai-agent/agent.js';
const startLine = 1331;
const endLine = 1450;

const rl = readline.createInterface({
  input: fs.createReadStream(filePath),
  crlfDelay: Infinity
});

let lineNumber = 0;
let output = '';

for await (const line of rl) {
  lineNumber++;
  if (lineNumber >= startLine && lineNumber <= endLine) {
    output += line + '\n';
  }
  if (lineNumber > endLine) break;
}

console.log(output);
