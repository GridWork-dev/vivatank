"""Write a clean GLB and move generated node measurements to a test fixture."""

import argparse
import json
from pathlib import Path
import struct
import subprocess


def clean_png(data):
    # Keep the image data and any palette or transparency it needs.
    chunks = [data[:8]]
    offset = 8
    while offset < len(data):
        length, kind = struct.unpack_from(">I4s", data, offset)
        end = offset + 12 + length
        if kind in (b"IHDR", b"PLTE", b"tRNS", b"IDAT", b"IEND"):
            chunks.append(data[offset:end])
        offset = end
    return b"".join(chunks)


def prepare_model(source, output, fixture):
    data = source.read_bytes()
    magic, version, _ = struct.unpack_from("<4sII", data)
    if (magic, version) != (b"glTF", 2):
        raise ValueError("Expected a glTF 2 binary file")
    json_length = struct.unpack_from("<I", data, 12)[0]
    scene = json.loads(data[20 : 20 + json_length])
    binary = data[28 + json_length :]
    image_types = {image["bufferView"]: image["mimeType"] for image in scene.get("images", [])}

    measurements = {}
    for node in scene["nodes"]:
        fields = node.pop("extras", {})
        selected = {key: fields[key] for key in ("heightCm", "volumeL", "lengthCm", "headDir") if key in fields}
        if selected:
            measurements[node["name"]] = selected
    if fixture:
        fixture.write_text(json.dumps(measurements, indent=2, sort_keys=True) + "\n")
    chunks = bytearray()
    for index, view in enumerate(scene["bufferViews"]):
        offset = view.get("byteOffset", 0)
        payload = binary[offset : offset + view["byteLength"]]
        image_type = image_types.get(index)
        if image_type == "image/png":
            payload = clean_png(payload)
        if image_type == "image/jpeg":
            payload = subprocess.run(
                ["jpegtran", "-copy", "none"], input=payload, capture_output=True, check=True
            ).stdout
        view["byteOffset"] = len(chunks)
        view["byteLength"] = len(payload)
        chunks.extend(payload)
        chunks.extend(b"\0" * (-len(chunks) % 4))

    scene["buffers"][0]["byteLength"] = len(chunks)
    document = json.dumps(scene, separators=(",", ":")).encode()
    document += b" " * (-len(document) % 4)
    with output.open("wb") as file:
        file.write(struct.pack("<4sIII4s", b"glTF", 2, 28 + len(document) + len(chunks), len(document), b"JSON"))
        file.write(document)
        file.write(struct.pack("<I4s", len(chunks), b"BIN\0"))
        file.write(chunks)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--fixture", type=Path)
    args = parser.parse_args()
    prepare_model(args.source, args.output, args.fixture)
