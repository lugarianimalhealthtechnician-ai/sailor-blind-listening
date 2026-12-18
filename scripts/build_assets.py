#!/usr/bin/env python3
"""
值班水手英语会话盲听速通工具 - 资源构建脚本
功能：
1. 读取 值班水手英语场景题库_邪修版.json（90 题 + Opus 5.5 邪修口诀 + 保底技）
2. 规范化 TTS 朗读文本（航向 3 位数字强制逐位读、斜杠变体自然口语化、GYRO/PSC/HuangHe 纠偏、E10 补全对话）
3. 使用 edge-tts 批量合成 5 个精选自然音色（Ryan / Guy / Liam / Jenny / Sonia）的全部去重短句 MP3 + 试听样本
4. 使用 ffmpeg 将默认（或自定义）音色组合拼接成 6 段「锁屏磨耳朵」连续合集 MP3（对话 → 问句 → 静音3秒抢答 → 轻提示音 → 标准答案）
5. 生成纯静态前端所需的 data.js（兼容本地 file:// 双击打开与 GitHub Pages）

用法：
  uv run --with "edge-tts>=7.4.2" python scripts/build_assets.py
  # 仅用自定义音色快速重新拼接锁屏合集 MP3（复用已生成的切片，约 5 秒）：
  python scripts/build_assets.py --playlists-only --s1 ryan --s2 sonia --q guy
"""

from __future__ import annotations

import argparse
import asyncio
import hashlib
import json
import math
import os
import re
import shutil
import struct
import subprocess
import sys
import tempfile
import wave
from pathlib import Path
from typing import Dict, List, Optional, Tuple

from translations import Q_TRANS, S1_TRANS, S2_TRANS

BASE_DIR = Path(__file__).resolve().parent.parent
WORKSPACE_DIR = BASE_DIR.parent
SOURCE_JSON = WORKSPACE_DIR / "值班水手英语场景题库_邪修版.json"
IMAGES_DIR = BASE_DIR / "images"
AUDIO_DIR = BASE_DIR / "audio"
CLIPS_DIR = AUDIO_DIR / "clips"
SAMPLES_DIR = AUDIO_DIR / "samples"
CUES_DIR = AUDIO_DIR / "cues"
PLAYLISTS_DIR = AUDIO_DIR / "playlists"
DATA_JS_PATH = BASE_DIR / "data.js"

# 与原单词表保持一致的 5 个精选自然声音（三男两女）
VOICES = [
    {
        "slug": "ryan",
        "id": "en-GB-RyanNeural",
        "name": "Ryan",
        "gender": "男声",
        "accent": "英式英语",
        "locale": "en-GB",
        "label": "Ryan · 男声 · 英式英语",
        "desc": "沉稳干练，像甲板/驾驶台驾驶员",
    },
    {
        "slug": "guy",
        "id": "en-US-GuyNeural",
        "name": "Guy",
        "gender": "男声",
        "accent": "美式英语",
        "locale": "en-US",
        "label": "Guy · 男声 · 美式英语",
        "desc": "清晰自然，适合复诵与日常对话",
    },
    {
        "slug": "liam",
        "id": "en-CA-LiamNeural",
        "name": "Liam",
        "gender": "男声",
        "accent": "加拿大英语",
        "locale": "en-CA",
        "label": "Liam · 男声 · 加拿大英语",
        "desc": "温和标准，北美清晰男声",
    },
    {
        "slug": "jenny",
        "id": "en-US-JennyNeural",
        "name": "Jenny",
        "gender": "女声",
        "accent": "美式英语",
        "locale": "en-US",
        "label": "Jenny · 女声 · 美式英语",
        "desc": "明快利落，一听即触发问句条件反射",
    },
    {
        "slug": "sonia",
        "id": "en-GB-SoniaNeural",
        "name": "Sonia",
        "gender": "女声",
        "accent": "英式英语",
        "locale": "en-GB",
        "label": "Sonia · 女声 · 英式英语",
        "desc": "标准清晰，英式自然女声",
    },
]

VOICE_BY_SLUG = {v["slug"]: v for v in VOICES}

VOICE_PRESETS = [
    {
        "id": "exam_std",
        "name": "标准考场（推荐）",
        "desc": "S1 英男 Ryan · S2 美男 Guy · 考官美女 Jenny",
        "s1": "ryan",
        "s2": "guy",
        "q": "jenny",
    },
    {
        "id": "max_diff",
        "name": "男女强辨识",
        "desc": "S1 英男 Ryan · S2 英女 Sonia · 考官美男 Guy",
        "s1": "ryan",
        "s2": "sonia",
        "q": "guy",
    },
    {
        "id": "north_amer",
        "name": "全北美清晰",
        "desc": "S1 加男 Liam · S2 美男 Guy · 考官美女 Jenny",
        "s1": "liam",
        "s2": "guy",
        "q": "jenny",
    },
    {
        "id": "uk_us_mix",
        "name": "美加英混搭",
        "desc": "S1 美男 Guy · S2 加男 Liam · 考官英女 Sonia",
        "s1": "guy",
        "s2": "liam",
        "q": "sonia",
    },
]

SAMPLE_TEXT = "Port ten. Keep a steady course. The pilot is on the bridge."
QUESTION_CUE_TEXT = "Question."

# 12 张高清看图映射（含 B26 关联 P12）
IMAGE_MAP = {
    "P01": "images/P01_putting_on_lifejacket.jpg",
    "P02": "images/P02_sounding_fire_alarm.jpg",
    "P03": "images/P03_lowering_rescue_boat.jpg",
    "P04": "images/P04_checking_life_rafts.jpg",
    "P05": "images/P05_fire_fighting_drill.jpg",
    "P06": "images/P06_boarding_lifeboat.jpg",
    "P07": "images/P07_vessel_on_fire.jpg",
    "P08": "images/P08_hatch_cover.jpg",
    "P09": "images/P09_muster_station.jpg",
    "P10": "images/P10_boat_drill.jpg",
    "P11": "images/P11_lowering_lifeboat.jpg",
    "P12": "images/P12_man_overboard.jpg",
    "B26": "images/P12_man_overboard.jpg",
}

# PDF 第六章考前 5 分钟速查表
CONFUSABLES = [
    {"a": "port（左 / 左舷）", "a_sub": "Hard-a-port（左满舵）", "b": "starboard（右 / 右舷）", "b_sub": "Hard-a-starboard（右满舵）"},
    {"a": "Ease to five（回舵到 5）", "a_sub": "一子吐发艾无", "b": "Starboard five（右舵 5）", "b_sub": "司打包的 发艾无"},
    {"a": "fishing gear（渔具）", "a_sub": "gear 谐音：给额", "b": "fishing boat（渔船）", "b_sub": "听清 boat 尾音"},
    {"a": "bitts（船上系缆桩）", "a_sub": "谐音：币次", "b": "bollard（岸上系缆桩）", "b_sub": "谐音：包辣的"},
    {"a": "officer（甲板部驾驶员）", "a_sub": "chief 大副 / second 二副 / third 三副", "b": "engineer（轮机部轮机员）", "b_sub": "chief 轮机长 / second 大管 / third 二管 / fourth 三管"},
    {"a": "bosun / able seaman", "a_sub": "水手长（bou森）/ 一水", "b": "carpenter / ordinary seaman / cadet", "b_sub": "木匠 / 二水 / 实习生"},
]

HEADINGS_TABLE = [
    {"num": "027", "read": "zero two seven", "example": "Steady on 027 (B12)"},
    {"num": "120", "read": "one two zero", "example": "Keep course on 120 (B11)"},
    {"num": "125", "read": "one two five", "example": "GYRO course is 125 (B15)"},
    {"num": "225", "read": "two two five", "example": "Course 225 (B13)"},
    {"num": "335", "read": "three three five", "example": "Compass course is 335 (B14)"},
]

DIGIT_WORDS = {
    "0": "zero",
    "1": "one",
    "2": "two",
    "3": "three",
    "4": "four",
    "5": "five",
    "6": "six",
    "7": "seven",
    "8": "eight",
    "9": "nine",
}

# 针对含斜杠 / 或缺失对话的题目的口语朗读规范（屏幕展示仍严格保留原 PDF 文本）
SPOKEN_OVERRIDES: Dict[str, Dict[str, str]] = {
    "B03": {
        "s1": "Fishing boat ahead of us, hand steering!",
    },
    # 来访官员题轮换朗读 visitor 与 second speaker，两种考场问法耳朵全覆盖
    "G01": {"question": "Who is the visitor?"},
    "G03": {"question": "Who is the second speaker?"},
    "G05": {"question": "Who is the visitor?"},
    "G07": {"question": "Who is the second speaker?"},
    "G09": {"question": "Who is the visitor?", "answer": "He is the agent."},
    "G11": {"question": "Who is the second speaker?"},
    # E10 船名题补全自然对话（用户确认）
    "E10": {
        "display_s1": "What is the ship's name?",
        "display_s2": "The ship's name is HuangHe.",
        "s1": "What is the ship's name?",
        "s2": "The ship's name is Huang He.",
        "answer": "Huang He.",
    },
    # E13 多选职位的自然口语例句
    "E13": {
        "s1": "Excuse me, may I see your chief officer?",
        "s2": "OK, follow me.",
        "answer": "Chief officer.",
    },
    "P08": {
        "answer": "He is opening or closing the hatch cover.",
    },
    "P11": {
        "answer": "Lowering lifeboat. Or, having abandon ship drill.",
    },
}


def digits_to_words(match: re.Match) -> str:
    return " ".join(DIGIT_WORDS[ch] for ch in match.group(0))


def normalize_spoken(text: Optional[str]) -> Optional[str]:
    if not text:
        return None
    out = text.strip()
    # 航向 3 位数字强制逐位读（027/120/125/225/335 等）
    out = re.sub(r"(?<!\d)\d{3}(?!\d)", digits_to_words, out)
    # 特殊词汇发音纠偏
    out = re.sub(r"\bGYRO\b", "Gyro", out)
    out = re.sub(r"\bPSC\b", "P S C", out)
    out = re.sub(r"\bHuangHe\b", "Huang He", out)
    # 兜底去掉残留斜杠，避免 TTS 读出 "slash"
    out = re.sub(r"\s*/\s*", " or ", out)
    out = re.sub(r"\s+", " ", out).strip()
    return out


def clip_id_for_text(text: str) -> str:
    digest = hashlib.sha1(text.encode("utf-8")).hexdigest()[:10]
    return f"c_{digest}"


def classify_module(qid: str) -> str:
    if qid.startswith("B") or qid.startswith("G"):
        return "must"
    if qid.startswith("E"):
        return "extra"
    return "picture"


def prepare_questions(raw_data: dict) -> Tuple[List[dict], Dict[str, str]]:
    """
    返回 (processed_questions, unique_clips_map[clip_id -> spoken_text])
    """
    unique_clips: Dict[str, str] = {}
    processed: List[dict] = []

    def register_text(txt: Optional[str]) -> Optional[str]:
        norm = normalize_spoken(txt)
        if not norm:
            return None
        cid = clip_id_for_text(norm)
        unique_clips[cid] = norm
        return cid

    for item in raw_data["questions"]:
        q = dict(item)
        qid = q["id"]
        ov = SPOKEN_OVERRIDES.get(qid, {})

        # 若为 E10 补全展示对话
        if "display_s1" in ov:
            q["s1"] = ov["display_s1"]
            q["s2"] = ov["display_s2"]
            q["supplemented"] = True
        else:
            q["supplemented"] = False

        raw_s1 = ov.get("s1", q.get("s1"))
        raw_s2 = ov.get("s2", q.get("s2"))
        raw_q = ov.get("question", q.get("question"))
        raw_a = ov.get("answer", q.get("answer"))

        c_s1 = register_text(raw_s1)
        c_s2 = register_text(raw_s2)
        c_q = register_text(raw_q)
        c_a = register_text(raw_a)

        q["module"] = classify_module(qid)
        q["image"] = IMAGE_MAP.get(qid)
        q["clips"] = {"s1": c_s1, "s2": c_s2, "q": c_q, "a": c_a}
        q["spoken"] = {
            "s1": unique_clips[c_s1] if c_s1 else None,
            "s2": unique_clips[c_s2] if c_s2 else None,
            "q": unique_clips[c_q] if c_q else None,
            "a": unique_clips[c_a] if c_a else None,
        }

        # 附加逐句双语关键词高亮与中文翻译（严格校验全覆盖）
        if q.get("s1"):
            if q["s1"] not in S1_TRANS:
                raise KeyError(f"缺少 S1 翻译 ({qid}): {q['s1']}")
            q["s1_hl"], q["s1_cn"] = S1_TRANS[q["s1"]]
        else:
            q["s1_hl"], q["s1_cn"] = None, None

        if q.get("s2"):
            if q["s2"] not in S2_TRANS:
                raise KeyError(f"缺少 S2 翻译 ({qid}): {q['s2']}")
            q["s2_hl"], q["s2_cn"] = S2_TRANS[q["s2"]]
        else:
            q["s2_hl"], q["s2_cn"] = None, None

        if q.get("question"):
            if q["question"] not in Q_TRANS:
                raise KeyError(f"缺少 Q 翻译 ({qid}): {q['question']}")
            q["q_cn"] = Q_TRANS[q["question"]]
        else:
            q["q_cn"] = None

        for field_name in ("s1_hl", "s1_cn", "s2_hl", "s2_cn", "q_cn"):
            val = q.get(field_name)
            if val and val.count("[[") != val.count("]]"):
                raise ValueError(f"高亮括号不匹配 ({qid}.{field_name}): {val}")

        processed.append(q)

    return processed, unique_clips


async def synth_one(text: str, voice_id: str, out_path: Path, sem: asyncio.Semaphore) -> bool:
    import edge_tts

    if out_path.exists() and out_path.stat().st_size > 800:
        return False

    out_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = out_path.with_suffix(".mp3.tmp")

    for attempt in range(1, 5):
        async with sem:
            try:
                comm = edge_tts.Communicate(text, voice_id)
                await comm.save(str(tmp_path))
                if tmp_path.exists() and tmp_path.stat().st_size > 800:
                    tmp_path.replace(out_path)
                    return True
                raise RuntimeError("Empty audio received")
            except Exception as exc:
                if tmp_path.exists():
                    tmp_path.unlink(missing_ok=True)
                if attempt == 4:
                    raise RuntimeError(f"TTS 失败 [{voice_id}] '{text}': {exc}") from exc
                await asyncio.sleep(0.8 * attempt)
    return False


async def generate_all_tts(unique_clips: Dict[str, str], voices_to_build: List[dict], concurrency: int = 8) -> None:
    sem = asyncio.Semaphore(concurrency)

    # 1. 试听样本 + "Question." 提问前隔断音频
    sample_tasks = []
    for v in voices_to_build:
        out_path = SAMPLES_DIR / f"{v['slug']}.mp3"
        sample_tasks.append((v["slug"], "SAMPLE", synth_one(SAMPLE_TEXT, v["id"], out_path, sem)))
        cue_path = CUES_DIR / f"question_{v['slug']}.mp3"
        sample_tasks.append((v["slug"], "CUE_Q", synth_one(QUESTION_CUE_TEXT, v["id"], cue_path, sem)))

    # 2. 全库去重短句 × 5 个音色
    tasks = []
    for v in voices_to_build:
        vdir = CLIPS_DIR / v["slug"]
        for cid, txt in unique_clips.items():
            out_path = vdir / f"{cid}.mp3"
            tasks.append((v["slug"], cid, out_path, txt))

    total = len(sample_tasks) + len(tasks)
    print(f"[TTS] 目标音色 {len(voices_to_build)} 个 × 去重短句 {len(unique_clips)} 句 + 试听 {len(sample_tasks)} 条 = {total} 个音频切片")

    created = 0
    skipped = 0

    for slug, _, coro in sample_tasks:
        did = await coro
        if did:
            created += 1
        else:
            skipped += 1

    # 分批并发，进度清晰可见
    batch_size = 60
    for start in range(0, len(tasks), batch_size):
        batch = tasks[start : start + batch_size]
        results = await asyncio.gather(
            *(synth_one(txt, VOICE_BY_SLUG[slug]["id"], path, sem) for slug, _, path, txt in batch)
        )
        for did in results:
            if did:
                created += 1
            else:
                skipped += 1
        done = len(sample_tasks) + start + len(batch)
        print(f"  进度: {done}/{total} (新合成 {created}, 复用缓存 {skipped})", flush=True)

    print(f"[TTS] 全部完成！新合成 {created} 个，复用缓存 {skipped} 个。")


def run_ffmpeg(args: List[str]) -> None:
    proc = subprocess.run(
        ["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", *args],
        capture_output=True,
        text=True,
    )
    if proc.returncode != 0:
        raise RuntimeError(f"ffmpeg 执行失败: {proc.stderr}")


def probe_duration(path: Path) -> float:
    proc = subprocess.run(
        [
            "ffprobe",
            "-v",
            "error",
            "-show_entries",
            "format=duration",
            "-of",
            "default=noprint_wrappers=1:nokey=1",
            str(path),
        ],
        capture_output=True,
        text=True,
    )
    if proc.returncode != 0:
        return 0.0
    try:
        return float(proc.stdout.strip())
    except ValueError:
        return 0.0


def fmt_duration(sec: float) -> str:
    total = int(round(sec))
    m, s = divmod(total, 60)
    return f"{m:02d}:{s:02d}"


def build_playlists(questions: List[dict], s1_slug: str, s2_slug: str, q_slug: str) -> List[dict]:
    """
    用 ffmpeg 将音频按模块拼成 6 段锁屏磨耳朵合集 MP3：
    每题结构：轻提示音 → S1 → 0.45s → S2 → 0.8s → 考官Q → 静音3秒抢答 → 答题提示音 → 标准答案A → 1.6s
    （纯看图题无 S1/S2：轻提示音 → 考官Q → 静音3秒抢答 → 答题提示音 → 标准答案A → 1.6s）
    """
    PLAYLISTS_DIR.mkdir(parents=True, exist_ok=True)

    playlist_specs = [
        {
            "id": "must_all",
            "filename": "00_must_all_57.mp3",
            "download_name": "00_必过零容错全合集_57题.mp3",
            "title": "必过零容错全合集（57题）",
            "subtitle": "瞭望舵令 + 锚泊应急 + 职位寻人 + 来访官员",
            "filter": lambda q: q["module"] == "must",
        },
        {
            "id": "must_nav",
            "filename": "01_must_nav_15.mp3",
            "download_name": "01_必过_瞭望舵令航向_15题.mp3",
            "title": "必过 01｜瞭望、舵令与航向（15题）",
            "subtitle": "B01–B15 · 航向逐位读法死磕",
            "filter": lambda q: q["section"] == "必过·瞭望舵令航向",
        },
        {
            "id": "must_moor",
            "filename": "02_must_moor_14.mp3",
            "download_name": "02_必过_锚泊靠离泊应急_14题.mp3",
            "title": "必过 02｜锚泊、靠离泊与应急（14题）",
            "subtitle": "B16–B29 · 引水梯/锚/碰垫/落水",
            "filter": lambda q: q["section"] == "必过·锚泊靠离泊应急",
        },
        {
            "id": "must_crew",
            "filename": "03_must_crew_28.mp3",
            "download_name": "03_必过_职位寻人来访官员_28题.mp3",
            "title": "必过 03｜职位辨析与来访官员（28题）",
            "subtitle": "B30–B46 + G01–G11 · 区分 first/second 与访客",
            "filter": lambda q: q["section"] in ("必过·职位寻人登轮", "必过·来访官员"),
        },
        {
            "id": "extra_all",
            "filename": "04_extra_all_21.mp3",
            "download_name": "04_高频拓展场景_21题.mp3",
            "title": "高频拓展｜锚链、问路与日常（21题）",
            "subtitle": "E01–E21 · 七大邪修法秒杀区",
            "filter": lambda q: q["module"] == "extra",
        },
        {
            "id": "picture_all",
            "filename": "05_picture_all_12.mp3",
            "download_name": "05_看图问答速听_12题.mp3",
            "title": "看图问答｜12 题问句+答案速刷",
            "subtitle": "P01–P12 · 配合脑中画面抢答",
            "filter": lambda q: q["module"] == "picture",
        },
    ]

    with tempfile.TemporaryDirectory(prefix="sailor_wav_") as tmp:
        tmp_dir = Path(tmp)
        wav_cache: Dict[Tuple[str, str], Path] = {}

        # 使用标准库 wave 生成 24kHz mono 静音与柔和提示音（无滤镜转义问题）
        SR = 24000

        def write_wav_samples(path: Path, samples: List[int]) -> Path:
            with wave.open(str(path), "wb") as wf:
                wf.setnchannels(1)
                wf.setsampwidth(2)
                wf.setframerate(SR)
                wf.writeframes(struct.pack(f"<{len(samples)}h", *samples))
            return path

        def make_silence(name: str, dur: float) -> Path:
            n = int(round(SR * dur))
            return write_wav_samples(tmp_dir / f"{name}.wav", [0] * n)

        def make_chime(name: str, notes: List[Tuple[float, float, float]]) -> Path:
            """notes: [(freq_hz, start_sec, dur_sec), ...]"""
            total_dur = max(s + d for _, s, d in notes)
            n = int(round(SR * total_dur))
            buf = [0.0] * n
            for freq, start_s, dur_s in notes:
                i0 = int(round(start_s * SR))
                cnt = int(round(dur_s * SR))
                for k in range(cnt):
                    idx = i0 + k
                    if idx >= n:
                        break
                    t = k / SR
                    # 平滑淡入 + 指数衰减，柔和不刺耳
                    attack = min(1.0, t / 0.012)
                    decay = math.exp(-t * 14.0)
                    buf[idx] += 0.14 * attack * decay * math.sin(2.0 * math.pi * freq * t)
            pcm = [max(-32767, min(32767, int(v * 32767))) for v in buf]
            return write_wav_samples(tmp_dir / f"{name}.wav", pcm)

        sil_035 = make_silence("sil_035", 0.35)
        sil_045 = make_silence("sil_045", 0.45)
        sil_065 = make_silence("sil_065", 0.65)
        sil_300 = make_silence("sil_300", 3.00)
        sil_160 = make_silence("sil_160", 1.60)
        sil_025 = make_silence("sil_025", 0.25)
        # 柔和双音提示（新题开始：D5 -> G5）
        cue_start = make_chime("cue_start", [(587.33, 0.0, 0.14), (783.99, 0.09, 0.16)])
        # 轻单音提示（3 秒抢答结束，即将播标准答案：A5）
        cue_ans = make_chime("cue_ans", [(880.0, 0.0, 0.16)])

        # 考官 "Question." 隔断音 WAV
        q_cue_src = CUES_DIR / f"question_{q_slug}.mp3"
        if not q_cue_src.exists():
            raise FileNotFoundError(f"缺少 Question 隔断音频: {q_cue_src}")
        q_cue_wav = tmp_dir / f"cue_question_{q_slug}.wav"
        run_ffmpeg(["-i", str(q_cue_src), "-ar", "24000", "-ac", "1", "-c:a", "pcm_s16le", str(q_cue_wav)])

        def get_wav(voice_slug: str, cid: str) -> Path:
            key = (voice_slug, cid)
            if key in wav_cache:
                return wav_cache[key]
            src = CLIPS_DIR / voice_slug / f"{cid}.mp3"
            if not src.exists():
                raise FileNotFoundError(f"缺少音频切片: {src}")
            dst = tmp_dir / f"{voice_slug}_{cid}.wav"
            run_ffmpeg(["-i", str(src), "-ar", "24000", "-ac", "1", "-c:a", "pcm_s16le", str(dst)])
            wav_cache[key] = dst
            return dst

        playlist_meta: List[dict] = []
        voice_tag = f"S1:{VOICE_BY_SLUG[s1_slug]['name']} / S2:{VOICE_BY_SLUG[s2_slug]['name']} / Q&A:{VOICE_BY_SLUG[q_slug]['name']}"

        print(f"[Playlist] 开始用 ffmpeg 拼接 6 段锁屏磨耳朵合集 ({voice_tag}) ...")
        for spec in playlist_specs:
            items = [q for q in questions if spec["filter"](q)]
            concat_lines: List[str] = []

            def add_wav(p: Path) -> None:
                posix_p = str(p).replace("\\", "/").replace("'", "'\\''")
                concat_lines.append(f"file '{posix_p}'")

            for q in items:
                clips = q["clips"]
                has_dlg = bool(clips["s1"] or clips["s2"])
                add_wav(cue_start)
                add_wav(sil_025)
                if clips["s1"]:
                    add_wav(get_wav(s1_slug, clips["s1"]))
                    add_wav(sil_045)
                if clips["s2"]:
                    add_wav(get_wav(s2_slug, clips["s2"]))
                    add_wav(sil_065)
                if clips["q"]:
                    if has_dlg:
                        add_wav(q_cue_wav)
                        add_wav(sil_035)
                    add_wav(get_wav(q_slug, clips["q"]))
                # 静音停顿 3 秒抢答
                add_wav(sil_300)
                # 轻提示音 + 标准答案
                add_wav(cue_ans)
                add_wav(sil_025)
                if clips["a"]:
                    add_wav(get_wav(q_slug, clips["a"]))
                add_wav(sil_160)

            list_file = tmp_dir / f"{spec['id']}.txt"
            list_file.write_text("\n".join(concat_lines), encoding="utf-8")
            out_mp3 = PLAYLISTS_DIR / spec["filename"]
            run_ffmpeg(
                [
                    "-f",
                    "concat",
                    "-safe",
                    "0",
                    "-i",
                    str(list_file),
                    "-c:a",
                    "libmp3lame",
                    "-b:a",
                    "64k",
                    "-ar",
                    "24000",
                    "-ac",
                    "1",
                    "-metadata",
                    f"title={spec['title']}",
                    "-metadata",
                    "album=值班水手英语盲听速通",
                    "-metadata",
                    f"artist={voice_tag}",
                    str(out_mp3),
                ]
            )
            dur = probe_duration(out_mp3)
            size_mb = round(out_mp3.stat().st_size / (1024 * 1024), 2)
            print(f"  ✓ {spec['filename']} ({len(items)} 题, {fmt_duration(dur)}, {size_mb:.2f} MB)", flush=True)
            playlist_meta.append(
                {
                    "id": spec["id"],
                    "title": spec["title"],
                    "subtitle": spec["subtitle"],
                    "count": len(items),
                    "duration": fmt_duration(dur),
                    "durationSec": int(round(dur)),
                    "sizeMB": size_mb,
                    "voiceDesc": voice_tag,
                    "file": f"audio/playlists/{spec['filename']}",
                    "downloadName": spec["download_name"],
                }
            )

    return playlist_meta


def write_data_js(raw_data: dict, questions: List[dict], playlists: List[dict], default_voices: dict) -> None:
    voices_out = [
        {
            **v,
            "sample": f"audio/samples/{v['slug']}.mp3",
            "questionCue": f"audio/cues/question_{v['slug']}.mp3",
        }
        for v in VOICES
    ]
    payload = {
        "meta": {
            **raw_data["meta"],
            "total": len(questions),
            "counts": {
                "must": sum(1 for q in questions if q["module"] == "must"),
                "extra": sum(1 for q in questions if q["module"] == "extra"),
                "picture": sum(1 for q in questions if q["module"] == "picture"),
            },
            "defaultVoices": default_voices,
            "sampleText": SAMPLE_TEXT,
        },
        "voices": voices_out,
        "voicePresets": VOICE_PRESETS,
        "rules": raw_data["rules"],
        "baodi": raw_data["baodi"],
        "confusables": CONFUSABLES,
        "headings": HEADINGS_TABLE,
        "playlists": playlists,
        "questions": questions,
    }
    js_content = (
        "// Auto-generated by scripts/build_assets.py — do not edit manually.\n"
        "window.SAILOR_DATA = "
        + json.dumps(payload, ensure_ascii=False, indent=2)
        + ";\n"
    )
    DATA_JS_PATH.write_text(js_content, encoding="utf-8")
    print(f"[Data] 已写入 {DATA_JS_PATH} ({DATA_JS_PATH.stat().st_size / 1024:.1f} KB)")


def print_normalization_audit(questions: List[dict]) -> None:
    print("\n=== 发音规范化核对清单（朗读文本与显示文本不同项）===")
    for q in questions:
        diffs = []
        for field in ("s1", "s2", "q", "a"):
            disp_key = {"s1": "s1", "s2": "s2", "q": "question", "a": "answer"}[field]
            disp = q.get(disp_key)
            sp = q["spoken"].get(field)
            if sp and disp != sp:
                diffs.append(f"{field}: [{disp}] -> [{sp}]")
        if q.get("supplemented"):
            diffs.append(f"(E10补全对话) s1=[{q['s1']}], s2=[{q['s2']}]")
        if diffs:
            print(f"  {q['id']}: " + " | ".join(diffs))
    print("=====================================================\n")


def main() -> None:
    parser = argparse.ArgumentParser(description="构建值班水手盲听速通工具音频与数据")
    parser.add_argument("--playlists-only", action="store_true", help="跳过 TTS 合成，仅重新拼接锁屏合集与 data.js")
    parser.add_argument("--data-only", action="store_true", help="跳过 TTS 与合集拼接，仅重新生成 data.js（复用已有合集元信息）")
    parser.add_argument("--s1", default="ryan", choices=list(VOICE_BY_SLUG.keys()), help="锁屏合集 S1 音色")
    parser.add_argument("--s2", default="guy", choices=list(VOICE_BY_SLUG.keys()), help="锁屏合集 S2 音色")
    parser.add_argument("--q", default="jenny", choices=list(VOICE_BY_SLUG.keys()), help="锁屏合集考官 Q & 答案 A 音色")
    parser.add_argument("--concurrency", type=int, default=8, help="edge-tts 并发数")
    args = parser.parse_args()

    if not SOURCE_JSON.exists():
        sys.exit(f"找不到题库源文件: {SOURCE_JSON}")

    raw_data = json.loads(SOURCE_JSON.read_text(encoding="utf-8"))
    questions, unique_clips = prepare_questions(raw_data)

    if args.data_only:
        if not DATA_JS_PATH.exists():
            sys.exit("尚未生成 data.js，请先运行完整构建。")
        old_raw = DATA_JS_PATH.read_text(encoding="utf-8")
        old_data = json.loads(old_raw.split("window.SAILOR_DATA = ", 1)[1].rstrip(";\n "))
        playlists = old_data["playlists"]
        default_voices = old_data["meta"]["defaultVoices"]
        write_data_js(raw_data, questions, playlists, default_voices)
        print("✅ 已仅重新生成 data.js（含 90 题全量逐句翻译与双语关键词标注）！")
        return

    if not shutil.which("ffmpeg"):
        sys.exit("未找到 ffmpeg，请先确保 ffmpeg 在 PATH 中。")

    print_normalization_audit(questions)

    if not args.playlists_only:
        asyncio.run(generate_all_tts(unique_clips, VOICES, concurrency=args.concurrency))

    playlists = build_playlists(questions, args.s1, args.s2, args.q)
    write_data_js(raw_data, questions, playlists, {"s1": args.s1, "s2": args.s2, "q": args.q})
    print("\n✅ 全部音频切片、锁屏合集 MP3 与 data.js 构建完成！")


if __name__ == "__main__":
    main()
