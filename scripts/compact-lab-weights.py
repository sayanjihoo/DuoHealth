"""Reuse Qwen2's tied embeddings after quantization for the demo CPU budget."""

import argparse

from gguf import GGUFReader, GGUFWriter


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source")
    parser.add_argument("target")
    args = parser.parse_args()

    reader = GGUFReader(args.source)
    architecture = reader.get_field("general.architecture").contents()
    tensors = {tensor.name: tensor for tensor in reader.tensors}
    embedding = tensors.get("token_embd.weight")
    output = tensors.get("output.weight")
    if (architecture != "qwen2" or embedding is None or output is None
            or tuple(embedding.shape) != tuple(output.shape)):
        raise ValueError("Expected the pinned Qwen2.5 model with tied embedding dimensions")

    writer = GGUFWriter(args.target, architecture)
    for key, field in reader.fields.items():
        if key.startswith("GGUF.") or key in {"general.architecture", "general.alignment"}:
            continue
        subtype = field.types[1] if len(field.types) > 1 else None
        writer.add_key_value(key, field.contents(), field.types[0], subtype)
    if reader.alignment != 32:
        writer.add_custom_alignment(reader.alignment)
    for tensor in reader.tensors:
        if tensor.name != "output.weight":
            writer.add_tensor(tensor.name, tensor.data, raw_dtype=tensor.tensor_type)

    writer.write_header_to_file()
    writer.write_kv_data_to_file()
    writer.write_tensors_to_file()
    writer.close()


if __name__ == "__main__":
    main()
