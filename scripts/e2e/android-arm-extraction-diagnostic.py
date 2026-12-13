"""Build a disposable ARM-only APK to test Native Bridge's library extraction."""
import struct
import sys
import zipfile

source, destination = sys.argv[1:]
unpack = struct.unpack_from

def extract_native_libraries(manifest: bytes) -> bytes:
    xml = bytearray(manifest)
    kind, size, total = unpack("<HHI", xml)
    assert kind == 3 and total == len(xml)
    resource_ids = None
    matches = 0
    pos = size
    while pos < len(xml):
        kind, header, length = unpack("<HHI", xml, pos)
        assert length >= header > 0
        if kind == 0x180:
            resource_ids = unpack(f"<{(length-header)//4}I", xml, pos+header)
        if kind == 0x102:
            assert resource_ids
            base = pos + header
            offset, attr_size, count = unpack("<HHH", xml, base+8)
            for i in range(count):
                attr = base + offset + i*attr_size
                name = unpack("<I", xml, attr+4)[0]
                if name >= len(resource_ids) or resource_ids[name] != 0x010104ea:
                    continue
                value_len, reserved, value_type, value = unpack("<HBBI", xml, attr+12)
                assert (value_len, reserved, value_type, value) == (8, 0, 0x12, 0)
                struct.pack_into("<I", xml, attr+16, 0xffffffff)
                matches += 1
        pos += length
    assert matches == 1, matches
    return bytes(xml)

with zipfile.ZipFile(source) as original, zipfile.ZipFile(destination, "w") as test:
    for info in original.infolist():
        name = info.filename
        if name.startswith(("lib/x86/", "lib/x86_64/")):
            continue
        if name.startswith("META-INF/") and name.upper().endswith((".SF", ".RSA", ".DSA", ".EC", "MANIFEST.MF")):
            continue
        data = original.read(info)
        if name == "AndroidManifest.xml":
            data = extract_native_libraries(data)
        compression = zipfile.ZIP_DEFLATED if name.startswith("lib/") else info.compress_type
        test.writestr(info, data, compress_type=compression)
