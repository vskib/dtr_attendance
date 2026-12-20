import { writeFile } from 'node:fs/promises'
import QRCode from 'qrcode'

/** The token on the test card: 22 characters, like a real one. */
export const CARD_TOKEN = 'TEST-card-token_000001'
export const CARD_VIDEO = 'e2e/card.y4m'
export const OTHER_QR_VIDEO = 'e2e/other-qr.y4m'

const WIDTH = 640
const HEIGHT = 480
const QR_SIZE = 260 // fits the scanned square, and leaves a wide white border
const FRAMES = 5

/** Writes a short Y4M video for Chromium's fake camera: the QR, dark on white, in the middle of a 640x480 picture. */
export async function writeQrVideo(text: string, path: string): Promise<void> {
  const { modules } = QRCode.create(text, { errorCorrectionLevel: 'M' })
  const scale = Math.floor(QR_SIZE / modules.size)
  const left = Math.floor((WIDTH - modules.size * scale) / 2)
  const top = Math.floor((HEIGHT - modules.size * scale) / 2)

  const luma = Buffer.alloc(WIDTH * HEIGHT, 235) // white
  for (let y = 0; y < modules.size * scale; y++) {
    for (let x = 0; x < modules.size * scale; x++) {
      if (modules.get(Math.floor(y / scale), Math.floor(x / scale))) luma[(top + y) * WIDTH + left + x] = 16 // black
    }
  }
  const chroma = Buffer.alloc((WIDTH * HEIGHT) / 2, 128) // no color
  const frame = Buffer.concat([Buffer.from('FRAME\n'), luma, chroma])
  await writeFile(path, Buffer.concat([Buffer.from(`YUV4MPEG2 W${WIDTH} H${HEIGHT} F10:1 Ip A1:1 C420jpeg\n`), ...Array<Buffer>(FRAMES).fill(frame)]))
}

/** Playwright's globalSetup. */
export default async function writeTestVideos(): Promise<void> {
  await writeQrVideo(CARD_TOKEN, CARD_VIDEO)
  await writeQrVideo('https://example.com', OTHER_QR_VIDEO)
}
