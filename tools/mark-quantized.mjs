import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS, KHRMeshQuantization } from '@gltf-transform/extensions'

// glTF Transform 4.5 omits this declaration when only normals use extended types.
const path = process.argv[2]
if (!path) throw new Error('Pass the quantized fauna GLB')

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
const model = await io.read(path)
model.createExtension(KHRMeshQuantization).setRequired(true)
await io.write(path, model)
