#!/usr/bin/env python3
# 把「教学记录」合并进 MantleDB 云端知识库（v2 结构：按库合并）
# 用法：
#   python3 推送教学到云端.py 教学记录.json          # 合并并上传
#   python3 推送教学到云端.py 教学记录.json --dry    # 只看合并结果，不上传
import json, re, sys, os, datetime
import urllib.request

BASE = "https://mantledb.sh/v2"
NS = "gamebot772"
KEY_FILE = "MantleDB-密钥-勿外传.txt"
TAUGHT_W = 4          # 教学来的词权重，比情绪词(3)更高，保证优先命中


def find_key():
    here = os.path.dirname(os.path.abspath(__file__))
    p = os.path.join(here, KEY_FILE)
    if os.path.exists(p):
        m = re.search(r"\b[0-9a-f]{64}\b", open(p, encoding="utf-8").read())
        if m:
            return m.group(0)
    raise SystemExit("找不到密钥文件：" + KEY_FILE)


def api(path, method="GET", data=None, key=None):
    body = json.dumps(data).encode() if data is not None else None
    req = urllib.request.Request(BASE + path, data=body, method=method)
    req.add_header("Content-Type", "application/json")
    req.add_header("User-Agent", "Mozilla/5.0 (chatbot-sync)")   # 默认 python UA 会被 403
    if key:
        req.add_header("X-Mantle-Key", key)
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read().decode())


def merge(kb, incoming):
    libs = kb.setdefault("libraries", [])
    index = {}                                   # 词 -> 库
    for lib in libs:
        for w in lib.get("words", []):
            if isinstance(w, str):
                index[w.strip().lower()] = lib
            elif isinstance(w, dict) and w.get("w"):
                index[w["w"].strip().lower()] = lib

    added, merged = 0, 0
    by_id = {lib.get("id"): lib for lib in libs}

    for item in incoming:
        kws = [k.strip() for k in item.get("keywords", []) if k.strip()]
        reps = [r for r in item.get("replies", []) if r]
        if not kws or not reps:
            continue

        # 优先用页面上选好的库
        hit = by_id.get(item.get("libId")) if item.get("libId") else None

        # 没选库或库已不存在，退回按关键词找同库
        if hit is None:
            hit = next((index[k.lower()] for k in kws if k.lower() in index), None)

        if hit:                                  # 已有库：回答补进去
            for r in reps:
                if r not in hit["replies"]:
                    hit["replies"].append(r)
                    merged += 1
            for k in kws:
                if k.lower() not in index:
                    hit.setdefault("words", []).append({"w": k, "kind": "taught", "wt": TAUGHT_W})
                    index[k.lower()] = hit
        else:                                    # 新库
            lib = {
                "id": "t" + datetime.datetime.now().strftime("%m%d%H%M%S") + str(added),
                "name": item.get("libName") or "自定义库", "kind": "taught", "prio": 0,
                "words": [{"w": k, "kind": "taught", "wt": TAUGHT_W} for k in kws],
                "replies": reps,
            }
            libs.append(lib)
            by_id[lib["id"]] = lib
            for k in kws:
                index[k.lower()] = lib
            added += 1

    kb["updated"] = datetime.date.today().isoformat()
    return kb, added, merged


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    if not args:
        raise SystemExit("用法：python3 推送教学到云端.py 教学记录.json [--dry]")
    dry = "--dry" in sys.argv
    payload = json.load(open(args[0], encoding="utf-8"))
    incoming = payload.get("intents") if isinstance(payload, dict) else payload
    if not incoming:
        raise SystemExit("这个文件里没有 intents 内容")

    kb = api("/%s/knowledge" % NS)
    if not isinstance(kb.get("libraries"), list):
        raise SystemExit("云端不是 v2 结构，先跑一次初始化上传")

    kb, added, merged = merge(kb, incoming)
    print("合并结果：新增库 %d 个，补充回答 %d 条，云端现有 %d 个库"
          % (added, merged, len(kb["libraries"])))

    if dry:
        print("[dry] 不上传。新加/改动的库：")
        print(json.dumps(kb["libraries"][-max(added + 1, 1):], ensure_ascii=False, indent=2))
        return

    key = find_key()
    print("上传：", api("/%s/knowledge" % NS, "POST", kb, key))


if __name__ == "__main__":
    main()
