// Renders src/ui/assets/logo.svg to a 512x512 icon.png (run: npx electron tools/make-icon.cjs)
const { app, BrowserWindow } = require('electron');
const fs = require('fs'), path = require('path');
app.whenReady().then(async () => {
  const svg = fs.readFileSync(path.join(__dirname, '../src/ui/assets/logo.svg'), 'utf8');
  const win = new BrowserWindow({ width: 512, height: 512, show: false, frame: false, transparent: true, useContentSize: true });
  const html = `<html><body style="margin:0;background:#121417;display:flex;align-items:center;justify-content:center;width:512px;height:512px;border-radius:96px;overflow:hidden">
    <img style="width:400px;height:400px" src="data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}"></body></html>`;
  await win.loadURL('data:text/html;base64,' + Buffer.from(html).toString('base64'));
  await new Promise((r) => setTimeout(r, 300));
  const img = await win.webContents.capturePage({ x: 0, y: 0, width: 512, height: 512 });
  fs.writeFileSync(path.join(__dirname, '../src/ui/assets/icon.png'), img.resize({ width: 512, height: 512 }).toPNG());
  app.quit();
});
