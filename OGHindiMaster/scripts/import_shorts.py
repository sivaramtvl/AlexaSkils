#!/usr/bin/env python3
"""
Parses a Level markdown file (15 Shorts, each with 10 Mini-Adventure Lines
and 4 Final Questions) into data/shorts/l{level}_s{nn}.json.
"""
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_DIR = os.path.join(ROOT, "data")
SHORTS_DIR = os.path.join(DATA_DIR, "shorts")

SHORT_RE = re.compile(r"^###\s+Short\s+(\d+):\s+(.+?)\s*$")
SCENE_RE = re.compile(r'^\d+\.\s+"(.+?)"\s*$')
RECALL_RE = re.compile(r'^\d+\.\s+"(.+?)"\s+\*\(Answer:\s+\*\*(.+?)\*\*\)\*\s*$')
BOLD_RE = re.compile(r"\*\*(.+?)\*\*")


def load_word_map():
    word_map = {}
    for fname in os.listdir(DATA_DIR):
        if fname.startswith("words_level_") and fname.endswith(".json"):
            with open(os.path.join(DATA_DIR, fname), "r", encoding="utf-8") as f:
                for w in json.load(f):
                    word_map[w["transliteration"].lower()] = w
    return word_map


def parse_shorts(md_path: str, level: int, word_map: dict):
    shorts = []
    current = None
    section = None

    with open(md_path, "r", encoding="utf-8") as f:
        for raw_line in f:
            line = raw_line.strip()
            m_short = SHORT_RE.match(line)
            if m_short:
                if current:
                    shorts.append(current)
                s_num = int(m_short.group(1))
                current = {
                    "short_id": f"l{level}_s{s_num:02d}",
                    "mode": "magic_doors",
                    "level": level,
                    "title": m_short.group(2).strip(),
                    "scenes": [],
                    "recall_lock": [],
                }
                section = None
                continue

            if not current:
                continue

            if "10 Mini-Adventure Lines" in line:
                section = "scenes"
                continue
            if "4 Final Questions" in line:
                section = "recall"
                continue

            if section == "scenes":
                m_scene = SCENE_RE.match(line)
                if m_scene:
                    text = m_scene.group(1)
                    is_review = "*(review)*" in text
                    m_bold = BOLD_RE.search(text)
                    translit = m_bold.group(1).strip() if m_bold else ""
                    word = word_map.get(translit.lower())
                    word_id = word["id"] if word else re.sub(r"[^a-z0-9]+", "_", translit.lower()).strip("_")

                    if word and m_bold:
                        ssml_word = f"<lang xml:lang='hi-IN'>{word['devanagari']}</lang>. <break time='300ms'/>"
                        prompt_ssml = (text[:m_bold.start()] + ssml_word + text[m_bold.end():]).replace("*(review)*", "").replace("*", "")
                    else:
                        prompt_ssml = text.replace("*(review)*", "").replace("*", "")

                    idx = len(current["scenes"]) + 1
                    current["scenes"].append({
                        "scene_index": idx,
                        "word_id": word_id,
                        "is_review": is_review,
                        "prompt_ssml": prompt_ssml,
                        "success_ssml": "Awesome! Onward!",
                        "next_scene": idx + 1 if idx < 10 else "recall_1",
                    })

            elif section == "recall":
                m_rec = RECALL_RE.match(line)
                if m_rec:
                    q_text = m_rec.group(1).replace("**", "")
                    ans = m_rec.group(2).strip()
                    word = word_map.get(ans.lower())
                    word_id = word["id"] if word else re.sub(r"[^a-z0-9]+", "_", ans.lower()).strip("_")
                    idx = len(current["recall_lock"]) + 1
                    hint = word["hint"] if word and "hint" in word else f"Starts with {ans[:2]}..."
                    dev = word["devanagari"] if word else ans

                    current["recall_lock"].append({
                        "question_index": idx,
                        "word_id": word_id,
                        "prompt_ssml": f"Recall Lock {idx}! {q_text}",
                        "hint_ssml": f"Your parrot whispers a clue: {hint}",
                        "choice_hint_ssml": f"Try saying {ans}!",
                        "reveal_ssml": f"It is <lang xml:lang='hi-IN'>{dev}</lang>, {ans}! Let's keep going!",
                        "success_ssml": "Shabash! Lock open!",
                    })

    if current:
        shorts.append(current)
    return shorts


def main():
    if len(sys.argv) < 3:
        print("Usage: python3 scripts/import_shorts.py <level_num> <path_to_shorts.md>")
        sys.exit(1)

    level = int(sys.argv[1])
    md_path = sys.argv[2]
    os.makedirs(SHORTS_DIR, exist_ok=True)
    word_map = load_word_map()
    shorts = parse_shorts(md_path, level, word_map)

    for s in shorts:
        out_path = os.path.join(SHORTS_DIR, f"{s['short_id']}.json")
        with open(out_path, "w", encoding="utf-8") as f:
            json.dump(s, f, ensure_ascii=False, indent=2)
    print(f"Generated {len(shorts)} Shorts in {SHORTS_DIR}")


if __name__ == "__main__":
    main()
