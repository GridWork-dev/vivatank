import {
  DataTexture,
  EquirectangularReflectionMapping,
  FloatType,
  ImageLoader,
  LinearFilter,
  LinearSRGBColorSpace,
  RGBAFormat,
} from 'three/webgpu'

const STUDIO_URL = `${import.meta.env.BASE_URL}assets/studio-light.png`
const PEAK_RADIANCE = 5

/** Restore the clamped linear lighting values from the square-root encoded PNG. */
export async function loadStudioTexture(): Promise<DataTexture> {
  const image = await new ImageLoader().loadAsync(STUDIO_URL)
  const { width, height } = image
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Cannot decode the studio lighting texture')
  context.drawImage(image, 0, 0)
  const encoded = context.getImageData(0, 0, width, height).data
  const data = new Float32Array(encoded.length)
  for (let i = 0; i < data.length; i += 4) {
    data[i] = PEAK_RADIANCE * (encoded[i]! / 255) ** 2
    data[i + 1] = PEAK_RADIANCE * (encoded[i + 1]! / 255) ** 2
    data[i + 2] = PEAK_RADIANCE * (encoded[i + 2]! / 255) ** 2
    data[i + 3] = 1
  }
  const texture = new DataTexture(data, width, height, RGBAFormat, FloatType)
  texture.colorSpace = LinearSRGBColorSpace
  texture.mapping = EquirectangularReflectionMapping
  texture.minFilter = LinearFilter
  texture.magFilter = LinearFilter
  texture.flipY = true
  texture.needsUpdate = true
  return texture
}
