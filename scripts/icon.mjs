// Draws assets/icon.ico, icon.png and wizard.png (the tall picture on the
// installer's last page) from the two SVGs beside them. All are committed, so only a change to the drawing needs this:
//
//   npm run icon
//
// The small sizes have a drawing of their own: fewer, thicker lines.

import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { app, BrowserWindow } from 'electron'

const assets = join(import.meta.dirname, '..', 'assets')
const SMALL = [16, 20, 24, 32]
const LARGE = [40, 48, 64, 128, 256]

const draw = async (page, svg, size, { width = size, height = size, at = [0, 0] } = {}) => {
  const { png, pixels } = await page.executeJavaScript(`(async () => {
    const image = new Image()
    image.src = ${JSON.stringify(`data:image/svg+xml;base64,${readFileSync(join(assets, svg)).toString('base64')}`)}
    await image.decode()
    const canvas = Object.assign(document.createElement('canvas'), { width: ${width}, height: ${height} })
    const context = canvas.getContext('2d')
    context.drawImage(image, ${at}, ${size}, ${size})
    return { png: canvas.toDataURL('image/png').split(',')[1], pixels: [...context.getImageData(0, 0, ${width}, ${height}).data] }
  })()`)

  return { size, png: Buffer.from(png, 'base64'), pixels }
}

// An icon's bitmap: a header with twice the height, the rows from the bottom
// as BGRA, then a mask that is left empty since the alpha says it all.
const bitmap = ({ size, pixels }) => {
  const header = Buffer.alloc(40)
  const rows = Buffer.alloc(size * size * 4)

  header.writeUInt32LE(40, 0)
  header.writeInt32LE(size, 4)
  header.writeInt32LE(size * 2, 8)
  header.writeUInt16LE(1, 12)
  header.writeUInt16LE(32, 14)

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const [r, g, b, a] = pixels.slice((y * size + x) * 4, (y * size + x) * 4 + 4)

      rows.set([b, g, r, a], ((size - 1 - y) * size + x) * 4)
    }
  }

  return Buffer.concat([header, rows, Buffer.alloc(Math.ceil(size / 32) * 4 * size)])
}

const icon = images => {
  const files = images.map(image => (image.size === 256 ? image.png : bitmap(image)))
  const head = Buffer.alloc(6 + 16 * images.length)
  let at = head.length

  head.writeUInt16LE(1, 2)
  head.writeUInt16LE(images.length, 4)
  images.forEach(({ size }, index) => {
    const entry = 6 + 16 * index

    head.writeUInt8(size % 256, entry)
    head.writeUInt8(size % 256, entry + 1)
    head.writeUInt16LE(1, entry + 4)
    head.writeUInt16LE(32, entry + 6)
    head.writeUInt32LE(files[index].length, entry + 8)
    head.writeUInt32LE(at, entry + 12)
    at += files[index].length
  })

  return Buffer.concat([head, ...files])
}

void app.whenReady().then(async () => {
  const window = new BrowserWindow({ show: false })
  const images = []

  await window.loadURL('about:blank')

  for (const size of [...SMALL, ...LARGE]) {
    images.push(await draw(window.webContents, SMALL.includes(size) ? 'icon-small.svg' : 'icon.svg', size))
  }

  writeFileSync(join(assets, 'icon.ico'), icon(images))
  writeFileSync(join(assets, 'icon.png'), images.at(-1).png)
  writeFileSync(join(assets, 'wizard.png'), (await draw(window.webContents, 'icon.svg', 240, { width: 328, height: 628, at: [44, 194] })).png)
  // A preview of every size, for whoever changes the drawing.
  if (process.env.ICON_PREVIEW) {
    const shown = images.map(({ png, size }) => `<img src="data:image/png;base64,${png.toString('base64')}" width="${size}">`).join(' ')
    const preview = new BrowserWindow({ show: false, width: 900, height: 340, webPreferences: { offscreen: true } })

    await preview.loadURL(`data:text/html,<body style="margin:0"><div style="background:%23202020;padding:16px">${encodeURIComponent(shown)}</div><div style="background:%23eee;padding:16px;zoom:4">${encodeURIComponent(images.slice(0, 4).map(({ png, size }) => `<img style="image-rendering:pixelated" src="data:image/png;base64,${png.toString('base64')}" width="${size}">`).join(' '))}</div>`)
    await new Promise(resolve => setTimeout(resolve, 500))
    writeFileSync(process.env.ICON_PREVIEW, (await preview.webContents.capturePage()).toPNG())
  }

  app.exit(0)
})
