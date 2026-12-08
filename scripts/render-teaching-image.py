"""Render a phone-readable review sheet or a standalone lesson video card."""
import json
import math
import os
import re
import subprocess
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont


FONT = "/System/Library/Fonts/STHeiti Medium.ttc"
palette = (Path(__file__).resolve().parents[1] / "production.css").read_text(encoding="utf-8")
def brand(name):
    match = re.search(r"--brand-" + name + r":(#[0-9A-Fa-f]{6})", palette)
    if not match:
        raise ValueError("缺少品牌配色 " + name)
    return match.group(1)
INK, GREEN, MUTED = brand("ink"), brand("accent"), brand("muted")
PALE, WHITE, BORDER = brand("bg"), brand("paper"), brand("line")
UNIT = r"(?:kPa|Pa|m²|cm²|mm²|m³|cm³|kg|cm|mm|N|J|Ω|V|W|A)"
NUMBER = r"\d+(?:\.\d+)?"
QUANTITY = rf"{NUMBER}\s*{UNIT}"
WRAP_TOKEN = re.compile(
    rf"{QUANTITY}\s*[×*/÷]\s*{QUANTITY}\s*=\s*{QUANTITY}"
    rf"|[A-Za-zρΔ][A-Za-zρΔ0-9_]*\s*=\s*[A-Za-zρΔ0-9().]+(?:\s*[*/×÷+·^-]\s*[A-Za-zρΔ0-9().²³]+)*(?:\s*{UNIT})?"
    rf"|[A-Za-zρΔ0-9]+/[A-Za-zρΔ0-9]+|{QUANTITY}|."
)


def wrap(draw, text, font, width):
    lines = []
    for paragraph in text.splitlines():
        line = ""
        for token in WRAP_TOKEN.findall(paragraph):
            if line and draw.textlength(line + token, font=font) > width:
                if token in "，。！？”、；：）" and draw.textlength(line + token, font=font) <= width + font.size:
                    line += token
                    continue
                lines.append(line.rstrip())
                line = ""
            line += token if line else token.lstrip()
        if line:
            lines.append(line)
    return lines


def draw_lines(draw, lines, xy, font, gap, fill):
    x, y = xy
    for line in lines:
        draw.text((x, y), line, font=font, fill=fill, anchor="lt")
        y += gap
    return y


MARGIN = 104
PAGE_WIDTH = 1600
SERIF = "/System/Library/Fonts/Supplemental/Songti.ttc"
NUMERAL = "/System/Library/Fonts/Supplemental/Baskerville.ttc"
BRONZE = brand("bronze")
REVIEW_LABELS = {"核心知识", "题型归类", "做题方法", "录音例题", "课堂例题", "易错提醒", "课后自测"}


def masthead(draw, label, lesson):
    font = ImageFont.truetype(FONT, 42)
    brand_label = "张老师物理  ·  " + label
    draw.text((MARGIN, 80), brand_label, font=font, fill=INK, anchor="lt")
    lesson_width = PAGE_WIDTH - 2 * MARGIN - draw.textlength(brand_label, font=font) - 32
    size = min(42, max(22, int(42 * lesson_width / max(1, draw.textlength(lesson, font=font)))))
    draw.text((PAGE_WIDTH - MARGIN, 80), lesson, font=ImageFont.truetype(FONT, size), fill=INK, anchor="rt")
    draw.line((MARGIN, 153, PAGE_WIDTH - MARGIN, 153), fill=GREEN, width=3)
    draw.polygon([(MARGIN, 143), (MARGIN + 106, 143), (MARGIN + 125, 155), (MARGIN, 155)], fill=GREEN)


def chapter(draw, y, number, label, heading):
    draw.text((MARGIN, y), number, font=ImageFont.truetype(NUMERAL, 63), fill=GREEN, anchor="lt")
    draw.text((MARGIN + 155, y), label, font=heading, fill=INK, anchor="lt")


def sheet(data):
    if not 2 <= len(data.get("sections", [])) <= 7:
        raise ValueError("课堂复习图需要两到七个按内容生成的版块")
    if any(section.get("label") not in REVIEW_LABELS for section in data["sections"]):
        raise ValueError("课堂复习图包含不支持的版块")

    right = PAGE_WIDTH - MARGIN
    content = MARGIN + 155
    body = ImageFont.truetype(FONT, 55)
    heading = ImageFont.truetype(SERIF, 70)
    title = ImageFont.truetype(SERIF, 116)
    marker = ImageFont.truetype(NUMERAL, 52)
    scratch = ImageDraw.Draw(Image.new("RGB", (1, 1)))
    title_rows = wrap(scratch, data["title"], title, right - MARGIN)
    y = 200 + len(title_rows) * 144 + 18
    blocks = []
    for index, section in enumerate(data["sections"], 1):
        has_markers = section.get("numbered", False) or len(section["items"]) > 1
        inset = 66 if has_markers else 0
        items = [(str(i + 1) if section.get("numbered") else "·", wrap(scratch, item, body, right - content - inset - 10))
                 for i, item in enumerate(section["items"])]
        intro = wrap(scratch, "题设  " + section["intro"], body, right - content - 10) if section.get("intro") else []
        if not items or any(not rows for _, rows in items):
            continue
        height = 119 + (len(intro) * 77 + 23 if intro else 0) + sum(len(rows) * 77 + 23 for _, rows in items)
        blocks.append((index, section["label"], y, intro, items, inset, height))
        y += height + 27

    height = y + 88
    if height > 14000:
        raise ValueError("课堂内容超过单张复习图承载上限，请分成两张课次复习图")
    image = Image.new("RGB", (PAGE_WIDTH, height), PALE)
    draw = ImageDraw.Draw(image)
    masthead(draw, "课堂反馈", data["lesson"])
    draw_lines(draw, title_rows, (MARGIN, 200), title, 144, INK)
    for index, label, y, intro, items, inset, block_height in blocks:
        if label in ("录音例题", "课堂例题"):
            draw.rectangle((MARGIN, y, right, y + block_height), fill=WHITE)
        draw.line((MARGIN, y, right, y), fill=GREEN if index == 1 else BORDER, width=3)
        chapter(draw, y + 28, f"{index:02}", label, heading)
        cursor = y + 119
        if intro:
            cursor = draw_lines(draw, intro, (content, cursor), body, 77, MUTED) + 23
        for mark, rows in items:
            if inset:
                draw.text((content, cursor + 2), mark, font=marker, fill=BRONZE, anchor="lt")
            cursor = draw_lines(draw, rows, (content + inset, cursor), body, 77, INK) + 23
    draw.line((MARGIN, height - 66, right, height - 66), fill=GREEN, width=3)
    return image


def promo(data):
    right = PAGE_WIDTH - MARGIN
    scratch = ImageDraw.Draw(Image.new("RGB", (1, 1)))
    topic_font = ImageFont.truetype(FONT, 51)
    headline = ImageFont.truetype(SERIF, 100)
    heading = ImageFont.truetype(SERIF, 65)
    body = ImageFont.truetype(FONT, 55)
    topic = wrap(scratch, data["title"], topic_font, right - MARGIN)
    hook = wrap(scratch, data["hook"], headline, right - MARGIN)
    headline_y = 221 + 68 * len(topic)
    y = headline_y + 122 * len(hook) + 44
    blocks = []
    groups = [("本课讲解", data.get("knowledge") or [])]
    if data.get("methods"):
        groups.append(("做题方法", data["methods"]))
    groups.append(("回家可以问", [data["parent"]]))
    for label, parts in groups:
        rows = [wrap(scratch, item, body, right - MARGIN - 155) for item in parts]
        blocks.append((y, label, rows))
        y += 123 + sum(76 * len(row) + 17 for row in rows)
    image = Image.new("RGB", (PAGE_WIDTH, max(1040, y + 80)), PALE)
    draw = ImageDraw.Draw(image)
    masthead(draw, "课后回顾", data["lesson"])
    draw_lines(draw, topic, (MARGIN, 205), topic_font, 68, GREEN)
    draw_lines(draw, hook, (MARGIN, headline_y), headline, 122, INK)
    for i, (top, label, rows) in enumerate(blocks, 1):
        draw.line((MARGIN, top, right, top), fill=BORDER, width=3)
        chapter(draw, top + 25, f"{i:02}", label, heading)
        cursor = top + 111
        for group in rows:
            cursor = draw_lines(draw, group, (MARGIN + 155, cursor), body, 76, INK) + 17
    draw.line((MARGIN, image.height - 58, right, image.height - 58), fill=GREEN, width=3)
    return image


def teaching_video_card(data):
    width, height = data["width"], data["height"]
    image = Image.new("RGB", (width, height), PALE)
    draw = ImageDraw.Draw(image)
    left = round(width * .085)
    right = width - left
    accent_y = round(height * .20)
    line_height = max(2, round(height * .004))
    brand = ImageFont.truetype(FONT, max(10, round(min(width * .034, height * .05))))
    draw.text((left, round(height * .095)), "张老师物理  ·  " + data["label"], font=brand, fill=MUTED, anchor="lt")
    draw.line((left, accent_y, right, accent_y), fill=GREEN, width=line_height)
    draw.polygon([(left, accent_y - 3 * line_height), (left + round(width * .09), accent_y - 3 * line_height),
                  (left + round(width * .106), accent_y), (left, accent_y)], fill=GREEN)
    y = round(height * .285)
    topic = data.get("topic")
    if topic:
        draw_lines(draw, wrap(draw, topic, brand, right - left), (left, y), brand, round(height * .062), GREEN)
        y += round(height * .105)
    size = max(10, round(min(width * .087, height * .123)))
    while size > 9:
        font = ImageFont.truetype(SERIF, size)
        rows = wrap(draw, data["title"], font, right - left)
        gap = round(size * 1.31)
        if y + len(rows) * gap <= height * .87:
            break
        size -= 1
    draw_lines(draw, rows, (left, y), font, gap, INK)
    draw.line((left, round(height * .91), right, round(height * .91)), fill=BORDER, width=line_height)
    return image


def physics_diagram(draw, box, kind):
    """Small content illustration for the right-side teaching cards."""
    x1, y1, x2, y2 = box
    width, height = x2 - x1, y2 - y1
    draw.rounded_rectangle(box, radius=max(12, width // 24), fill=WHITE, outline=BORDER, width=max(2, width // 260))
    blue, teal, coral, gold = "#5DB8D4", "#25A99B", "#C44F65", "#F1C65A"
    if kind in ("buoyancy", "liquid_pressure", "bottom_pressure"):
        left, right = x1 + width * .18, x2 - width * .18
        top, bottom = y1 + height * .18, y2 - height * .15
        water = y1 + height * .50
        draw.line((left, top, left, bottom, right, bottom, right, top), fill=INK, width=max(4, width // 70))
        draw.rectangle((left + 5, water, right - 5, bottom - 5), fill="#DDF3F4")
        draw.line((left + 5, water, right - 5, water), fill=blue, width=max(4, width // 100))
        if kind == "bottom_pressure":
            cx = (left + right) / 2
            bw, bh = width * .28, height * .22
            draw.rounded_rectangle((cx - bw / 2, bottom - bh, cx + bw / 2, bottom - 2), radius=8,
                                   fill="#F5E6CE", outline="#D9A75F", width=max(3, width // 120))
            draw.text((cx, bottom - bh * .52), "沉底物体", fill=INK,
                      font=ImageFont.truetype(FONT, max(16, round(width * .038))), anchor="mm")
            ax = right - width * .13
            draw.line((ax, water + 5, ax, bottom - bh - 5), fill=teal, width=max(4, width // 130))
            draw.polygon([(ax, water), (ax - 10, water + 18), (ax + 10, water + 18)], fill=teal)
            draw.polygon([(ax, bottom - bh), (ax - 10, bottom - bh - 18), (ax + 10, bottom - bh - 18)], fill=teal)
            draw.text((ax, water + (bottom - bh - water) / 2), "水深 h", fill=teal,
                      font=ImageFont.truetype(FONT, max(17, round(width * .038))), anchor="lm")
        elif kind == "buoyancy":
            cx = (left + right) / 2
            bw, bh = width * .22, height * .36
            draw.rounded_rectangle((cx - bw / 2, water - bh * .52, cx + bw / 2, water + bh * .48), radius=10,
                                   fill="#F5E6CE", outline="#D9A75F", width=max(3, width // 120))
            draw.text((cx, water - bh * .20), "物体", fill=INK, font=ImageFont.truetype(FONT, max(20, round(width * .055))), anchor="mm")
            arrow = max(5, width // 110)
            draw.line((cx + bw * .78, water - 4, cx + bw * .78, water - height * .22), fill=teal, width=arrow)
            draw.polygon([(cx + bw * .78, water - height * .26), (cx + bw * .78 - arrow * 1.7, water - height * .19),
                          (cx + bw * .78 + arrow * 1.7, water - height * .19)], fill=teal)
            draw.text((cx + bw * .95, water - height * .27), "浮力", fill=teal, font=ImageFont.truetype(FONT, max(17, round(width * .04))), anchor="lm")
            draw.line((cx + bw * .78, water + 4, cx + bw * .78, water + height * .19), fill=coral, width=arrow)
            draw.polygon([(cx + bw * .78, water + height * .23), (cx + bw * .78 - arrow * 1.7, water + height * .16),
                          (cx + bw * .78 + arrow * 1.7, water + height * .16)], fill=coral)
            draw.text((cx + bw * .95, water + height * .23), "重力", fill=coral, font=ImageFont.truetype(FONT, max(17, round(width * .04))), anchor="lm")
        else:
            for index, depth in enumerate((.28, .48, .68)):
                yy = y1 + height * depth
                draw.ellipse((left + width * .13, yy - 5, left + width * .13 + 10, yy + 5), fill=teal)
                length = width * (.10 + index * .045)
                draw.line((left + width * .25, yy, left + width * .25 + length, yy), fill=blue, width=max(3, width // 150))
                draw.polygon([(left + width * .25 + length, yy), (left + width * .25 + length - 10, yy - 7),
                              (left + width * .25 + length - 10, yy + 7)], fill=blue)
            draw.text((x2 - width * .13, y1 + height * .80), "深度变化", fill=INK,
                      font=ImageFont.truetype(FONT, max(17, round(width * .038))), anchor="rm")
    elif kind in ("heat", "heat_specific", "heat_engine"):
        center_y = (y1 + y2) / 2
        for row in range(3):
            for col in range(5):
                cx = x1 + width * (.18 + .15 * col)
                cy = y1 + height * (.31 + .19 * row)
                radius = max(7, round(width * .016))
                draw.ellipse((cx - radius, cy - radius, cx + radius, cy + radius), fill=coral if (row + col) % 2 else gold)
        draw.line((x1 + width * .82, center_y + height * .17, x1 + width * .82, center_y - height * .13), fill=coral, width=max(5, width // 100))
        draw.polygon([(x1 + width * .82, center_y - height * .20), (x1 + width * .82 - 12, center_y - height * .10),
                      (x1 + width * .82 + 12, center_y - height * .10)], fill=coral)
        draw.text((x1 + width * .82, center_y + height * .27), "能量转移", fill=INK,
                  font=ImageFont.truetype(FONT, max(17, round(width * .038))), anchor="mm")
    elif kind == "optics":
        middle = x1 + width * .56
        draw.line((middle, y1 + height * .17, middle, y2 - height * .16), fill=INK, width=max(4, width // 100))
        draw.line((middle - width * .16, y1 + height * .75, middle, y1 + height * .45, middle + width * .18, y1 + height * .14), fill=coral, width=max(4, width // 100))
        draw.line((middle - width * .16, y1 + height * .75, middle + width * .18, y1 + height * .14), fill=blue, width=max(3, width // 130))
        draw.text((x1 + width * .23, y1 + height * .79), "入射", fill=INK, font=ImageFont.truetype(FONT, max(17, round(width * .038))), anchor="mm")
        draw.text((x2 - width * .20, y1 + height * .20), "反射", fill=INK, font=ImageFont.truetype(FONT, max(17, round(width * .038))), anchor="mm")
    elif kind == "force":
        cx, cy = (x1 + x2) / 2, (y1 + y2) / 2
        size = min(width, height) * .22
        draw.rounded_rectangle((cx - size / 2, cy - size / 2, cx + size / 2, cy + size / 2), radius=10,
                               fill="#EAF6F2", outline=teal, width=max(4, width // 130))
        font = ImageFont.truetype(FONT, max(18, round(width * .04)))
        arrows = [((cx, cy - size / 2 - 8), (cx, y1 + height * .15), "力"),
                  ((cx + size / 2 + 8, cy), (x2 - width * .12, cy), "运动"),
                  ((cx, cy + size / 2 + 8), (cx, y2 - height * .12), "支持")]
        for start, end, label in arrows:
            color = coral if label == "力" else blue
            draw.line((*start, *end), fill=color, width=max(4, width // 130))
            draw.text((end[0], end[1]), label, fill=color, font=font, anchor="mm")
    else:
        centers = [x1 + width * .17, x1 + width * .50, x1 + width * .83]
        labels = ["题目条件", "物理规律", "结论检查"]
        font = ImageFont.truetype(FONT, max(18, round(width * .04)))
        for index, cx in enumerate(centers):
            cy = (y1 + y2) / 2
            box_w, box_h = width * .26, height * .38
            draw.rounded_rectangle((cx - box_w / 2, cy - box_h / 2, cx + box_w / 2, cy + box_h / 2), radius=15,
                                   fill="#EAF6F2" if index == 1 else "#F7F1E6", outline=BORDER, width=max(3, width // 160))
            draw.text((cx, cy), labels[index], fill=INK, font=font, anchor="mm")
            if index < 2:
                draw.line((cx + box_w / 2 + 5, cy, centers[index + 1] - box_w / 2 - 8, cy), fill=GREEN, width=max(4, width // 140))
                px = centers[index + 1] - box_w / 2 - 6
                draw.polygon([(px, cy), (px - 12, cy - 9), (px - 12, cy + 9)], fill=GREEN)


def video_knowledge(data):
    width, height = data["width"], data["height"]
    image = Image.new("RGB", (width, height), PALE)
    draw = ImageDraw.Draw(image)
    inset = max(22, round(width * .07))
    right = width - inset
    draw.rounded_rectangle((14, 14, width - 14, height - 14), radius=34, fill=WHITE, outline=BORDER, width=3)
    small = ImageFont.truetype(FONT, 25)
    heading = ImageFont.truetype(FONT, 56)
    body = ImageFont.truetype(FONT, 34)
    label = ImageFont.truetype(FONT, 28)
    draw.rounded_rectangle((inset, 48, min(right, inset + 330), 94), radius=22, fill="#F2E7E2")
    draw.text((inset + 15, 58), f"课堂知识图卡  ·  {data.get('index', 1):02}/{data.get('total', 1):02}", fill=BRONZE,
              font=small, anchor="lt")
    title_rows = wrap(draw, data.get("title", "本段知识点"), heading, right - inset)
    title_rows = title_rows[:2]
    y = 124
    y = draw_lines(draw, title_rows, (inset, y), heading, 68, INK) + 6
    sub = wrap(draw, data.get("subtitle", "跟着讲解理清思路"), label, right - inset)[:2]
    y = draw_lines(draw, sub, (inset, y), label, 38, MUTED) + 14
    draw.line((inset, y, right, y), fill=GREEN, width=4)
    y += 22
    diagram_h = 286
    physics_diagram(draw, (inset, y, right, y + diagram_h), data.get("diagram", "method"))
    y += diagram_h + 23
    draw.text((inset, y), "本段知识", font=label, fill=GREEN, anchor="lt")
    y += 39
    for item in data.get("knowledge", [])[:2]:
        rows = wrap(draw, "• " + item, body, right - inset)[:2]
        y = draw_lines(draw, rows, (inset, y), body, 42, INK) + 7
    formula = data.get("formula", "")
    if formula:
        y += 8
        draw.rounded_rectangle((inset, y, right, y + 92), radius=18, fill="#EAF6F2")
        formula_font = ImageFont.truetype(FONT, 31)
        rows = wrap(draw, formula, formula_font, right - inset * 1.25)[:2]
        draw_lines(draw, rows, (inset + 18, y + 20), formula_font, 37, GREEN)
        y += 113
    draw.text((inset, y), "解题顺序", font=label, fill=GREEN, anchor="lt")
    y += 38
    step_font = ImageFont.truetype(FONT, 30)
    for index, item in enumerate(data.get("steps", [])[:3], 1):
        rows = wrap(draw, f"{index}  {item}", step_font, right - inset)[:2]
        y = draw_lines(draw, rows, (inset, y), step_font, 37, INK) + 5
    reminder = data.get("reminder", "回到题目条件检查结论")
    y = min(max(y + 10, height - 202), height - 157)
    draw.rounded_rectangle((inset, y, right, height - 54), radius=18, fill="#EDF3EF")
    draw.text((inset + 16, y + 12), "记住这个判断", font=small, fill=GREEN, anchor="lt")
    reminder_rows = wrap(draw, reminder, label, right - inset * 1.3)[:2]
    draw_lines(draw, reminder_rows, (inset + 16, y + 48), label, 38, INK)
    return image


def title_card(data):
    width, height = data["width"], data["height"]
    overlay = data["kind"] == "video-overlay"
    image = Image.new("RGBA", (width, height), (0, 0, 0, 0)) if overlay else Image.new("RGB", (width, height), INK)
    draw = ImageDraw.Draw(image)
    left = int(.085 * width)
    size = max(10, int(min(width * .077, height * .133)))
    while size > 9:
        font = ImageFont.truetype(FONT, size)
        rows = wrap(draw, data["title"], font, width - 2 * left)
        if len(rows) * size * 1.35 <= height * .63:
            break
        size -= 1
    marker = ImageFont.truetype(FONT, max(9, int(min(width * .032, height * .055))))
    if overlay:
        draw.rounded_rectangle((int(.06 * width), int(.16 * height), int(.94 * width), int(.88 * height)),
                               radius=int(.025 * height), fill=(16, 45, 37, 220))
        draw.text((left, int(.235 * height)), data["label"], fill="#B0EBD4", font=marker, anchor="lt")
    else:
        draw.rectangle((left, int(.15 * height), left + int(.075 * width), int(.162 * height)), fill="#69D3AD")
        draw.text((left, int(.20 * height)), data["label"], fill="#B0EBD4", font=marker, anchor="lt")
    y = max(int(height * .37), math.floor((height - len(rows)*size*1.35)*.5))
    draw_lines(draw, rows, (left, y), font, int(size * 1.35), WHITE)
    return image


def try_html_renderer(payload, output_path):
    node_bin = os.environ.get("PANEL_NODE_BIN") or "/opt/homebrew/bin/node"
    script = Path(__file__).resolve().parent / "render-html-png.mjs"
    chrome = os.environ.get("CHROME_BIN") or "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
    if not Path(node_bin).exists() or not script.exists() or not Path(chrome).exists():
        return False
    proc = subprocess.run(
        [node_bin, str(script), output_path],
        input=json.dumps(payload, ensure_ascii=False),
        text=True,
        capture_output=True,
        timeout=60,
    )
    if proc.returncode != 0:
        raise RuntimeError(f"HTML 教学图渲染失败: {(proc.stderr or proc.stdout).strip()}")
    return True


def main():
    request = json.load(sys.stdin)
    kind = request["kind"]
    if kind in ("sheet", "promo", "moments", "cover", "video-knowledge") and try_html_renderer(request, sys.argv[1]):
        with Image.open(sys.argv[1]) as check:
            check.load()
            expected_w = (int(request.get("width", 832)),) if kind == "video-knowledge" else (1080,) if kind == "cover" else (1080, 1600)
            if check.format != "PNG" or check.size[0] not in expected_w:
                raise ValueError("PNG 写入验证失败")
            if kind == "cover" and check.size != (1080, 1350):
                raise ValueError("动漫封面微卡尺寸校验失败")
            if kind == "video-knowledge" and check.size != (int(request.get("width", 832)), int(request.get("height", 1664))):
                raise ValueError("视频知识图卡尺寸校验失败")
        return
    render = {"video": teaching_video_card, "video-knowledge": video_knowledge,
              "video-overlay": title_card, "promo": promo, "moments": promo, "sheet": sheet}
    image = render[kind](request)
    image.save(sys.argv[1], format="PNG", optimize=True)
    with Image.open(sys.argv[1]) as check:
        check.load()
        if check.format != "PNG" or check.size != image.size:
            raise ValueError("PNG 写入验证失败")


if __name__ == "__main__":
    main()
