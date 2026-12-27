import io
import json
import struct
import sys
from pathlib import Path

from PIL import Image


def align4(data):
    return data + b"\0" * ((-len(data)) % 4)


def optimize(path, max_size=1024):
    path = Path(path)
    original = path.read_bytes()
    if original[:4] != b"glTF":
        raise ValueError(f"Not a GLB file: {path}")

    offset = 12
    chunks = []
    document = None
    binary = None
    while offset < len(original):
        length, chunk_type = struct.unpack_from("<II", original, offset)
        offset += 8
        chunk = original[offset : offset + length]
        offset += length
        chunks.append([chunk_type, chunk])
        if chunk_type == 0x4E4F534A:
            document = json.loads(chunk.rstrip(b" \0"))
        elif chunk_type == 0x004E4942:
            binary = chunk
    if document is None or binary is None:
        raise ValueError("GLB must contain JSON and BIN chunks")

    replacements = {}
    for image in document.get("images", []):
        view_index = image.get("bufferView")
        if view_index is None or image.get("mimeType") not in {
            "image/jpeg",
            "image/png",
        }:
            continue
        view = document["bufferViews"][view_index]
        image_data = binary[view.get("byteOffset", 0) :][: view["byteLength"]]
        with Image.open(io.BytesIO(image_data)) as source:
            width, height = source.size
            if max(width, height) <= max_size:
                continue
            source.thumbnail((max_size, max_size), Image.Resampling.LANCZOS)
            output = io.BytesIO()
            if image["mimeType"] == "image/jpeg":
                source.convert("RGB").save(
                    output, format="JPEG", quality=87, optimize=True, progressive=True
                )
            else:
                source.save(output, format="PNG", optimize=True)
            replacements[view_index] = output.getvalue()
            print(
                f"{image.get('name', 'embedded texture')}: "
                f"{width}x{height} -> {source.width}x{source.height}"
            )

    if not replacements:
        print(f"{path}: no textures above {max_size}px; normalizing GLB chunk padding")

    replaced_ranges = []
    for index in replacements:
        view = document["bufferViews"][index]
        start = view.get("byteOffset", 0)
        replaced_ranges.append((start, start + view["byteLength"], index))
    replaced_ranges.sort()

    rebuilt = bytearray()
    cursor = 0
    new_offsets = {}
    for start, end, index in replaced_ranges:
        rebuilt.extend(binary[cursor:start])
        new_offsets[index] = len(rebuilt)
        rebuilt.extend(align4(replacements[index]))
        cursor = end
    rebuilt.extend(binary[cursor:])

    for index, view in enumerate(document.get("bufferViews", [])):
        if index in new_offsets:
            view["byteOffset"] = new_offsets[index]
            view["byteLength"] = len(replacements[index])
            continue
        original_offset = view.get("byteOffset", 0)
        shift = 0
        for start, end, replaced_index in replaced_ranges:
            if original_offset >= end:
                shift += len(align4(replacements[replaced_index])) - (end - start)
        if shift:
            view["byteOffset"] = original_offset + shift
    document["buffers"][0]["byteLength"] = len(rebuilt)

    encoded_json = json.dumps(
        document, separators=(",", ":"), ensure_ascii=False
    ).encode("utf-8")
    encoded_json += b" " * ((-len(encoded_json)) % 4)
    new_chunks = []
    for chunk_type, chunk in chunks:
        if chunk_type == 0x4E4F534A:
            chunk = encoded_json
        elif chunk_type == 0x004E4942:
            chunk = bytes(rebuilt)
        new_chunks.append(struct.pack("<II", len(chunk), chunk_type) + chunk)
    total_size = 12 + sum(map(len, new_chunks))
    path.write_bytes(b"glTF" + struct.pack("<II", 2, total_size) + b"".join(new_chunks))
    print(f"{path}: {len(original):,} -> {total_size:,} bytes")


if __name__ == "__main__":
    optimize(sys.argv[1], int(sys.argv[2]) if len(sys.argv) > 2 else 1024)
