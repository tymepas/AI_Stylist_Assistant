import path from 'node:path'

/**
 * Files the tests upload.
 *
 * The valid images are small drawings committed in e2e/fixtures/images (see
 * generate-images.cjs there). They are not photographs and show no real person.
 *
 * The invalid files are built in memory, so nothing large or misleading is
 * committed: each is the smallest input that reaches one specific check in
 * lib/images/prepareImageForUpload.ts.
 */
const IMAGES = path.join(__dirname, '..', 'fixtures', 'images')

export const PERSON_PHOTO = path.join(IMAGES, 'person.jpg')

/** Three different garment images, one of each accepted format. */
export const GARMENT_PHOTOS = [
  path.join(IMAGES, 'garment-jacket.png'),
  path.join(IMAGES, 'garment-shirt.webp'),
  path.join(IMAGES, 'garment-trousers.jpg'),
] as const

export const TEXT_FILE = path.join(IMAGES, 'not-an-image.txt')

export interface InMemoryFile {
  name: string
  mimeType: string
  buffer: Buffer
}

/** Text with an image name and an image type: only the leading bytes show it is not an image. */
export const TEXT_NAMED_AS_PNG: InMemoryFile = {
  name: 'looks-like-a-photo.png',
  mimeType: 'image/png',
  buffer: Buffer.from('This file has an image name and an image type, but it is plain text.'),
}

/** A real GIF header: a genuine image, in a format the app does not accept. */
export const GIF_IMAGE: InMemoryFile = {
  name: 'animation.gif',
  mimeType: 'image/gif',
  buffer: Buffer.from('GIF89a\x01\x00\x01\x00\x00\x00\x00;', 'latin1'),
}

/** The container signature of an iPhone HEIC photo. */
export const HEIC_IMAGE: InMemoryFile = {
  name: 'IMG_0001.HEIC',
  mimeType: 'image/heic',
  buffer: Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypheic', 'latin1'), Buffer.alloc(12)]),
}

/** Starts like a JPEG, then stops: the format is accepted but the image cannot be decoded. */
export const DAMAGED_JPEG: InMemoryFile = {
  name: 'damaged.jpg',
  mimeType: 'image/jpeg',
  buffer: Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 0x11)]),
}

export const EMPTY_FILE: InMemoryFile = { name: 'empty.jpg', mimeType: 'image/jpeg', buffer: Buffer.alloc(0) }

/** One megabyte over the 25 MB limit for a source photo. The size is checked before the content is read. */
export function oversizedPhoto(): InMemoryFile {
  return { name: 'huge-photo.jpg', mimeType: 'image/jpeg', buffer: Buffer.alloc(26 * 1024 * 1024) }
}
