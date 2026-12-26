#!/usr/bin/env python3
"""
Parses a numbered Hindi word list (e.g. `1. namaste (नमस्ते) – hello`)
into data/words_level_1.json ... words_level_10.json (120 words per level)
and updates HindiWordSlot in alexa/interactionModel.json.
"""
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_DIR = os.path.join(ROOT, "data")
MODEL_PATH = os.path.join(ROOT, "alexa", "interactionModel.json")

LINE_RE = re.compile(r"^\s*(\d+)\.\s+(.+?)\s+\((.+?)\)\s+[–-]\s+(.+?)\s*$")


def make_phonetics(translit: str, devanagari: str):
    variants = {translit.lower(), devanagari}
    t = translit.lower()
    variants.add(t.replace("aa", "a"))
    variants.add(t.replace("ee", "i"))
    variants.add(t.replace("oo", "u"))
    return sorted(v for v in variants if v)


def parse_file(path: str):
    words = []
    with open(path, "r", encoding="utf-8") as f:
        for line in f:
            m = LINE_RE.match(line)
            if not m:
                continue
            num = int(m.group(1))
            translit = m.group(2).strip()
            devanagari = m.group(3).strip()
            meaning = m.group(4).strip()
            word_id = re.sub(r"[^a-z0-9]+", "_", translit.lower()).strip("_")
            words.append({
                "num": num,
                "id": word_id,
                "level": (num - 1) // 120 + 1,
                "transliteration": translit,
                "devanagari": devanagari,
                "meaning": meaning,
                "accepted_phonetics": make_phonetics(translit, devanagari),
                "hint": f"Starts with {translit[:2]}...",
            })
    return words


def main():
    if len(sys.argv) < 2:
        print("Usage: python3 scripts/import_words.py <path_to_word_list.md>")
        sys.exit(1)

    words = parse_file(sys.argv[1])
    print(f"Parsed {len(words)} words.")

    for level in range(1, 11):
        chunk = words[(level - 1) * 120 : level * 120]
        if not chunk:
            break
        out_path = os.path.join(DATA_DIR, f"words_level_{level}.json")
        with open(out_path, "w", encoding="utf-8") as f:
            json.dump(chunk, f, ensure_ascii=False, indent=2)
        print(f"Wrote {len(chunk)} words -> {out_path}")

    # Update HindiWordSlot in interactionModel.json with all 1,200 words
    with open(MODEL_PATH, "r", encoding="utf-8") as f:
        model = json.load(f)

    slot_values = []
    for w in words:
        syns = [p for p in w["accepted_phonetics"] if p != w["transliteration"].lower() and p.isascii()]
        slot_values.append({
            "name": {
                "value": w["transliteration"],
                **({"synonyms": syns} if syns else {}),
            }
        })

    for t in model["interactionModel"]["languageModel"]["types"]:
        if t["name"] == "HindiWordSlot":
            t["values"] = slot_values

    with open(MODEL_PATH, "w", encoding="utf-8") as f:
        json.dump(model, f, ensure_ascii=False, indent=2)
    print(f"Updated HindiWordSlot with {len(slot_values)} values in {MODEL_PATH}")


if __name__ == "__main__":
    main()
