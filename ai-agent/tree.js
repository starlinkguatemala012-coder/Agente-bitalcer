const fs = require('fs');
const path = require('path');

function listDir(dir, prefix) {
  let items;
  try {
    items = fs.readdirSync(dir);
  } catch (e) {
    return;
  }
  items.forEach((item, i) => {
    const full = path.join(dir, item);
    let stat;
    try {
      stat = fs.statSync(full);
    } catch (e) {
      return;
    }
    const isLast = i === items.length - 1;
    const connector = isLast ? '└── ' : '├── ';
    console.log(prefix + connector + item + (stat.isDirectory() ? '/' : ''));
    if (stat.isDirectory() && !item.startsWith('node_modules') && !item.startsWith('.')) {
      const ext = isLast ? '    ' : '│   ';
      listDir(full, prefix + ext);
    }
  });
}

listDir('.', '');
