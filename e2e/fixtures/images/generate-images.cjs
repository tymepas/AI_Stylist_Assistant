/**
 * Regenerates the test images in this folder:
 *
 *   node e2e/fixtures/images/generate-images.cjs
 *
 * Every image is drawn from the shapes below. None is a photograph, none shows
 * a real person, and nothing is downloaded. The drawings only need to be valid,
 * decodable images of a realistic size: no test depends on what they show,
 * because no model ever looks at them.
 *
 * The files are committed, so the tests do not run this script. Encoders can
 * differ slightly between sharp versions; a regenerated file may differ by a
 * few bytes and that is fine.
 */
const path = require('node:path')
const sharp = require('sharp')

const WIDTH = 640
const HEIGHT = 800

function svg(background, shapes) {
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}">` +
      `<rect width="${WIDTH}" height="${HEIGHT}" fill="${background}"/>${shapes}</svg>`
  )
}

const IMAGES = [
  {
    // A plain figure outline standing in for "a photo of yourself".
    file: 'person.jpg',
    format: 'jpeg',
    source: svg(
      '#d9d4cc',
      '<circle cx="320" cy="210" r="90" fill="#8a8f98"/>' +
        '<rect x="170" y="330" width="300" height="420" rx="70" fill="#5c6470"/>'
    ),
  },
  {
    file: 'garment-jacket.png',
    format: 'png',
    source: svg(
      '#f2efe9',
      '<path d="M200 140 L320 110 L440 140 L520 300 L450 340 L440 700 L200 700 L190 340 L120 300 Z" fill="#1f2f56"/>' +
        '<rect x="312" y="150" width="16" height="550" fill="#f2efe9"/>'
    ),
  },
  {
    file: 'garment-shirt.webp',
    format: 'webp',
    source: svg(
      '#ece8e1',
      '<path d="M210 150 L320 190 L430 150 L540 260 L470 330 L440 300 L440 690 L200 690 L200 300 L170 330 L100 260 Z" fill="#f7f7f5" stroke="#b9bcc2" stroke-width="6"/>'
    ),
  },
  {
    file: 'garment-trousers.jpg',
    format: 'jpeg',
    source: svg(
      '#efece6',
      '<path d="M200 90 L440 90 L470 720 L350 720 L320 260 L290 720 L170 720 Z" fill="#8c8c8c"/>'
    ),
  },
]

async function main() {
  for (const image of IMAGES) {
    const target = path.join(__dirname, image.file)
    const pipeline = sharp(image.source)
    if (image.format === 'jpeg') await pipeline.jpeg({ quality: 82 }).toFile(target)
    else if (image.format === 'png') await pipeline.png({ compressionLevel: 9 }).toFile(target)
    else await pipeline.webp({ quality: 82 }).toFile(target)
    console.log(`wrote ${image.file}`)
  }
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
