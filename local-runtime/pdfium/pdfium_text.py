import json
import math
import sys
from ctypes import byref, c_double


def die(message):
    sys.stderr.write(message)
    sys.exit(1)


try:
    import pypdfium2 as pdfium
    import pypdfium2.raw as pdfium_raw
except Exception:
    die("pypdfium2 is not installed. Install it with: python -m pip install pypdfium2")

from pdfium_structure import tagged_reading_order


def normalize_text(text):
    if text == "\r" or text == "\n":
        return "\n"
    if text == "\x02" or text == "\ufffe":
        return ""
    if text == "\xa0":
        return " "
    # Some embedded fonts in journal PDFs expose punctuation through a custom
    # encoding. Keep the mapping conservative so real CJK text is not rewritten.
    if text == "\uff06":
        return "\u2018"
    if text == "\uff0a":
        return "\u2019"
    return text


def viewport_box(left, bottom, right, top, page_width, page_height, scale, rotation):
    rotation = rotation % 360
    if rotation == 90:
        x1 = bottom * scale
        y1 = left * scale
        x2 = top * scale
        y2 = right * scale
    elif rotation == 180:
        x1 = (page_width - right) * scale
        y1 = bottom * scale
        x2 = (page_width - left) * scale
        y2 = top * scale
    elif rotation == 270:
        x1 = (page_height - top) * scale
        y1 = (page_width - right) * scale
        x2 = (page_height - bottom) * scale
        y2 = (page_width - left) * scale
    else:
        x1 = left * scale
        y1 = (page_height - top) * scale
        x2 = right * scale
        y2 = (page_height - bottom) * scale

    x = min(x1, x2)
    y = min(y1, y2)
    width = abs(x2 - x1)
    height = abs(y2 - y1)
    return {
        "x": x,
        "y": y,
        "width": max(width, 0.5 * scale),
        "height": max(height, 1.0 * scale),
    }


def get_char_text(textpage, index):
    try:
        codepoint = pdfium_raw.FPDFText_GetUnicode(textpage, index)
        if not codepoint:
            return ""
        if codepoint == 2:
            is_hyphen = getattr(pdfium_raw, "FPDFText_IsHyphen", None)
            if is_hyphen and is_hyphen(textpage, index) == 1:
                return "-"
        return normalize_text(chr(codepoint))
    except Exception:
        return ""


def get_char_box(textpage, index):
    try:
        box = textpage.get_charbox(index)
    except TypeError:
        box = textpage.get_charbox(index, loose=True)

    if isinstance(box, tuple) or isinstance(box, list):
        return tuple(float(value) for value in box[:4])

    return (
        float(getattr(box, "left")),
        float(getattr(box, "bottom")),
        float(getattr(box, "right")),
        float(getattr(box, "top")),
    )


def layout_text_flow(textpage, chars, width, height):
    base_lines = group_visual_lines_by_y(chars)
    if is_slide_page(textpage.page, base_lines, width, height):
        groups = order_slide_lines(base_lines)
        return tagged_reading_order(textpage, groups) or groups, True

    groups = []
    for block in split_line_blocks(base_lines):
        block_chars = [char for group in block for char in group]
        column_boundary = detect_column_boundary_from_chars(block_chars, width)
        if column_boundary is None:
            column_boundary = detect_repeated_column_gap(block, width)
        visual_groups = split_lines_by_page_layout(block, column_boundary, width)
        groups.extend(order_visual_lines_for_reading(visual_groups, width, column_boundary))
    return tagged_reading_order(textpage, groups) or groups, False


def place_flow_char(char, width, height, angle, scale):
    x, y, w, h = (char[key] for key in ("x", "y", "width", "height"))
    if angle == 90:
        x, y, w, h = height - y - h, x, h, w
    elif angle == 180:
        x, y = width - x - w, height - y - h
    elif angle == 270:
        x, y, w, h = y, width - x - w, h, w
    char.update(x=x * scale, y=y * scale, width=w * scale, height=h * scale)


def build_text_model(textpage, page_width, page_height, scale, rotation):
    flows = {}
    source_chars = []
    get_angle = getattr(pdfium_raw, "FPDFText_GetCharAngle", None)
    get_origin = getattr(pdfium_raw, "FPDFText_GetCharOrigin", None)
    get_font_size = getattr(pdfium_raw, "FPDFText_GetFontSize", None)
    origin_x, origin_y = c_double(), c_double()

    for source_index in range(textpage.count_chars()):
        char = get_char_text(textpage, source_index)
        source_chars.append(char)
        if not char or char == "\n" or char.isspace():
            continue

        try:
            left, bottom, right, top = get_char_box(textpage, source_index)
        except Exception:
            continue

        if not all(math.isfinite(value) for value in (left, bottom, right, top)):
            continue

        radians = get_angle(textpage, source_index) if get_angle else 0
        angle = (round(math.degrees(radians) / 90) * 90) % 360 if math.isfinite(radians) and radians >= 0 else 0
        flow_rotation = (-angle) % 360
        box = viewport_box(left, bottom, right, top, page_width, page_height, 1.0, flow_rotation)
        if get_origin and get_origin(textpage, source_index, byref(origin_x), byref(origin_y)):
            x, y = origin_x.value, origin_y.value
            if math.isfinite(x) and math.isfinite(y):
                box["baseline"] = viewport_box(x, y, x, y, page_width, page_height, 1.0, flow_rotation)["y"]
                box["fontSize"] = get_font_size(textpage, source_index) if get_font_size else 0
        flows.setdefault(angle, []).append({
            "char": char,
            "rawIndex": source_index,
            "sourceIndex": source_index,
            "index": source_index,
            **box,
        })

    ordered_groups = []
    # Lay out each writing direction in its own coordinates before placing it on the screen.
    for angle, chars in sorted(flows.items(), key=lambda flow: (-len(flow[1]), flow[0])):
        width, height = (page_height, page_width) if angle % 180 else (page_width, page_height)
        align_script_baselines(chars, source_chars)
        groups, slide_layout = layout_text_flow(textpage, chars, width, height)
        keep_source_spacing = slide_layout or angle != 0
        ordered_groups.extend((group, width, height, (angle + rotation) % 360, keep_source_spacing) for group in groups)

    output_text = ""
    lines = []
    runs = []
    indexed_chars = []

    for visual_chars, width, height, angle, keep_source_spacing in ordered_groups:
        ordered_chars = sort_visual_line_chars(visual_chars)
        if not ordered_chars:
            continue

        line_start = len(output_text)
        line_index = len(lines)
        normalized_chars = []
        median_width = get_median_positive([item["width"] for item in ordered_chars], 1.0)
        previous = None

        for item in ordered_chars:
            if previous is not None:
                space_text = infer_space_between_chars(previous, item, source_chars, median_width, keep_source_spacing=keep_source_spacing)
                if space_text and output_text and not output_text[-1].isspace():
                    space_box = make_virtual_space_box(previous, item, line_index, len(runs), len(normalized_chars), len(output_text), space_text)
                    output_text += space_text
                    normalized_chars.append(space_box)
                    indexed_chars.append(space_box)

            char_index = len(output_text)
            output_text += item["char"]
            box = {
                **item,
                "index": char_index,
                "line": line_index,
                "run": len(runs),
                "offset": len(normalized_chars),
            }
            box.pop("baseline", None)
            box.pop("fontSize", None)
            normalized_chars.append(box)
            indexed_chars.append(box)
            previous = item

        line_end = len(output_text)
        repaired_line_text = repair_line_text(output_text[line_start:line_end])
        if repaired_line_text != output_text[line_start:line_end]:
            output_text = output_text[:line_start] + repaired_line_text
            line_end = len(output_text)
        text = output_text[line_start:line_end].strip()
        if not text:
            continue

        if angle or scale != 1:
            for char in normalized_chars:
                place_flow_char(char, width, height, angle, scale)
        if angle:
            for char in normalized_chars:
                char["angle"] = angle

        lines.append({
            "text": text,
            "top": min(item["y"] for item in normalized_chars),
            "bottom": max(item["y"] + item["height"] for item in normalized_chars),
            "left": min(item["x"] for item in normalized_chars),
            "right": max(item["x"] + item["width"] for item in normalized_chars),
            "start": line_start,
            "end": line_end,
            "line": line_index,
            **({"angle": angle} if angle else {}),
        })
        runs.append(make_run(len(runs), line_index, line_start, line_end, normalized_chars))
        output_text += "\n"

    return {
        "text": output_text.rstrip(),
        "chars": indexed_chars,
        "lines": lines,
        "runs": runs,
    }


def get_median_positive(values, fallback):
    positives = sorted(value for value in values if math.isfinite(value) and value > 0)
    return positives[len(positives) // 2] if positives else fallback


def infer_space_between_chars(previous, current, source_chars, median_width, *, keep_source_spacing=False):
    source_gap = get_source_gap_text(previous, current, source_chars)
    if source_gap:
        return source_gap
    if keep_source_spacing and current["sourceIndex"] == previous["sourceIndex"] + 1:
        return ""

    gap = current["x"] - (previous["x"] + previous["width"])
    threshold = max(1.0, median_width * 0.42)
    if gap > threshold:
        return " "
    return ""


def get_source_gap_text(previous, current, source_chars):
    left_index = int(previous.get("sourceIndex", -1))
    right_index = int(current.get("sourceIndex", -1))
    if left_index < 0 or right_index < 0 or right_index <= left_index + 1:
        return ""

    gap_chars = source_chars[left_index + 1:right_index]
    if not any(char and char.isspace() for char in gap_chars):
        return ""
    if any(char == "\n" for char in gap_chars):
        return ""
    return " "


def make_virtual_space_box(previous, current, line_index, run_index, offset, text_index, space_text):
    previous_right = previous["x"] + previous["width"]
    gap = max(0.0, current["x"] - previous_right)
    width = max(0.5, gap)
    return {
        "char": space_text,
        "rawIndex": -1,
        "sourceIndex": text_index,
        "index": text_index,
        "line": line_index,
        "run": run_index,
        "offset": offset,
        "x": previous_right,
        "y": min(previous["y"], current["y"]),
        "width": width,
        "height": max(previous["height"], current["height"]),
        "virtual": True,
    }


def repair_line_text(text):
    repaired = []
    chars = list(text)
    for index, char in enumerate(chars):
        if char == "\u6bcf":
            previous = previous_non_space(chars, index)
            next_char = next_non_space(chars, index)
            if previous and next_char and previous.isdigit() and next_char.isdigit():
                repaired.append("\u2013")
            else:
                repaired.append(char)
        else:
            repaired.append(char)
    return "".join(repaired)


def previous_non_space(chars, index):
    for char in reversed(chars[:index]):
        if char and not char.isspace():
            return char
    return ""


def next_non_space(chars, index):
    for char in chars[index + 1:]:
        if char and not char.isspace():
            return char
    return ""


def sort_visual_line_chars(chars):
    return sorted(chars, key=lambda item: (item["x"], item["sourceIndex"]))


def line_bounds(chars):
    return {
        "top": min(item["y"] for item in chars),
        "bottom": max(item["y"] + item["height"] for item in chars),
        "left": min(item["x"] for item in chars),
        "right": max(item["x"] + item["width"] for item in chars),
    }


def glyph_center(char):
    return char["y"] + char["height"] / 2


def align_script_baselines(chars, source_chars):
    # Keep raised or lowered text with its adjacent full-size glyph. Use the actual
    # ink boxes for selection and formula detection even when their baselines differ.
    anchor = previous = chars[0]
    for char in chars[1:]:
        size = anchor.get("fontSize", 0)
        font_size = char.get("fontSize", 0)
        gap = char["x"] - (previous["x"] + previous["width"])
        prior_index = previous["sourceIndex"]
        index = char["sourceIndex"]
        if (
            0 < font_size <= size * 0.85
            and -size * 0.15 <= gap <= size * 0.45
            and char["x"] - anchor["x"] <= size * 2
            and index - prior_index <= 3
            and "\n" not in source_chars[prior_index + 1:index]
            and size * 0.1 <= abs(char["baseline"] - anchor["baseline"]) <= size * 0.55
        ):
            char["baseline"] = anchor["baseline"]
        else:
            anchor = char
        previous = char


def group_by_line_position(chars, position, threshold):
    groups = []
    for char in sorted(chars, key=position):
        group = groups[-1] if groups else None
        if group is None or position(char) - position(group[len(group) // 2]) > threshold:
            groups.append([char])
        else:
            group.append(char)
    return groups


def group_visual_lines_by_y(chars):
    median_height = get_median_positive([char["height"] for char in chars], 8)
    center_tolerance = max(2.0, median_height * 0.65)
    positioned = [char for char in chars if "baseline" in char]
    # The glyph origin is shared by letters and punctuation on the same baseline,
    # even when descenders and capital letters have very different ink bounds.
    groups = group_by_line_position(positioned, lambda char: char["baseline"], max(0.75, median_height * 0.25))
    without_baseline = [char for char in chars if "baseline" not in char]
    if without_baseline:
        centers = [
            sorted(glyph_center(char) for char in group)[len(group) // 2]
            for group in groups
        ]
        unplaced = []
        for char in without_baseline:
            center = glyph_center(char)
            index = min(range(len(centers)), key=lambda i: abs(centers[i] - center), default=None)
            if index is not None and abs(centers[index] - center) <= center_tolerance:
                groups[index].append(char)
            else:
                unplaced.append(char)
        groups.extend(group_by_line_position(unplaced, glyph_center, center_tolerance))

    return [sorted(group, key=lambda item: item["index"]) for group in sorted(groups, key=lambda group: min(item["y"] for item in group))]


def is_slide_page(page, base_lines, width, height):
    origin = " ".join(page.pdf.get_metadata_value(key) or "" for key in ("Creator", "Producer")).lower()
    if any(application in origin for application in ("powerpoint", "libreoffice impress", "keynote")):
        return True
    if width < height * 1.5:
        return False

    bounds = [line_bounds(group) for group in base_lines]
    ink_area = sum((line["right"] - line["left"]) * (line["bottom"] - line["top"]) for line in bounds)
    return ink_area < width * height * 0.24


def slide_line_continues(previous, line):
    old_height = previous["bottom"] - previous["top"]
    new_height = line["bottom"] - line["top"]
    short_height = min(old_height, new_height)
    gap = line["top"] - previous["bottom"]
    tall_height = max(old_height, new_height)
    if tall_height > short_height * 1.75 or not -short_height * 0.35 <= gap <= tall_height * 1.35:
        return False

    short_width = min(previous["right"] - previous["left"], line["right"] - line["left"])
    overlap = min(previous["right"], line["right"]) - max(previous["left"], line["left"])
    return overlap >= short_width * 0.35 or abs(previous["left"] - line["left"]) <= short_height * 0.75


def order_slide_lines(base_lines):
    fragments = [
        {"group": fragment, **line_bounds(fragment)}
        for group in base_lines for fragment in split_line_by_column_gap(group, 0, slide=True)
    ]
    fragments.sort(key=lambda line: (line["top"], line["left"]))
    boxes = []
    for line in fragments:
        box = min(
            (box for box in boxes if slide_line_continues(box[-1], line)),
            key=lambda box: (abs(line["top"] - box[-1]["bottom"]), abs(line["left"] - box[-1]["left"])),
            default=None,
        )
        if box is None:
            boxes.append([line])
        else:
            box.append(line)

    ordered = []
    band = []
    band_bottom = -math.inf
    for box in boxes:
        first = box[0]
        if first["top"] > band_bottom:
            ordered.extend(line["group"] for entry in sorted(band, key=lambda item: item[0]["left"]) for line in entry)
            band = []
            band_bottom = first["top"] + (first["bottom"] - first["top"]) * 0.60
        band.append(box)
    ordered.extend(line["group"] for entry in sorted(band, key=lambda item: item[0]["left"]) for line in entry)
    return ordered


def split_line_blocks(base_lines):
    if len(base_lines) <= 1:
        return [base_lines]

    records = [{"group": group, **line_bounds(group)} for group in base_lines if group]
    records.sort(key=lambda item: (item["top"], item["left"]))
    heights = [item["bottom"] - item["top"] for item in records]
    median_height = get_median_positive(heights, 8)
    gap_threshold = max(12.0, median_height * 1.55)

    blocks = []
    current = [records[0]["group"]]
    occupied_bottom = records[0]["bottom"]
    for item in records[1:]:
        gap = item["top"] - occupied_bottom
        if gap > gap_threshold:
            blocks.append(current)
            current = [item["group"]]
        else:
            current.append(item["group"])
        occupied_bottom = max(occupied_bottom, item["bottom"])
    blocks.append(current)
    return blocks


def detect_clear_glyph_gutter(chars, page_width):
    # A continuous strip of whitespace can separate staggered rows at any x,
    # including a narrow sidebar well away from the page center.
    glyphs = sorted(chars, key=lambda char: char["x"])
    left_edge = glyphs[0]["x"]
    right_edge = max(char["x"] + char["width"] for char in glyphs)
    min_span = page_width * 0.10
    min_glyphs = max(40, len(glyphs) * 0.06)
    widest_gap = max(5.0, page_width * 0.014)
    occupied_right = left_edge
    boundary = None
    for index, char in enumerate(glyphs):
        x = char["x"]
        gap = x - occupied_right
        if (
            gap >= widest_gap
            and min(index, len(glyphs) - index) >= min_glyphs
            and min(occupied_right - left_edge, right_edge - x) >= min_span
        ):
            left = glyphs[:index]
            right = glyphs[index:]
            left_bounds, right_bounds = line_bounds(left), line_bounds(right)
            top = max(left_bounds["top"], right_bounds["top"])
            bottom = min(left_bounds["bottom"], right_bounds["bottom"])
            if bottom - top >= 24 and all(
                sum(char["y"] < bottom and char["y"] + char["height"] > top for char in side) >= min_glyphs
                for side in (left, right)
            ):
                widest_gap = gap
                boundary = (occupied_right + x) / 2
        occupied_right = max(occupied_right, x + char["width"])

    return boundary


def detect_column_boundary_from_chars(chars, page_width):
    if len(chars) < 120 or page_width <= 0:
        return None

    visible = [item for item in chars if item["width"] > 0 and item["height"] > 0]
    if len(visible) < 120:
        return None

    clear_gutter = detect_clear_glyph_gutter(visible, page_width)
    if clear_gutter is not None:
        return clear_gutter

    bin_count = max(80, min(240, int(page_width / 3)))
    counts = [0.0] * bin_count
    for item in visible:
        start = max(0, min(bin_count - 1, int((item["x"] / page_width) * bin_count)))
        end = max(0, min(bin_count - 1, int(((item["x"] + item["width"]) / page_width) * bin_count)))
        for index in range(start, end + 1):
            counts[index] += 1

    window = max(2, int(bin_count * 0.012))
    smoothed = []
    for index in range(bin_count):
        left = max(0, index - window)
        right = min(bin_count, index + window + 1)
        smoothed.append(sum(counts[left:right]) / (right - left))

    left_limit = int(bin_count * 0.36)
    right_limit = int(bin_count * 0.64)
    if right_limit <= left_limit:
        return None

    valley_index = min(range(left_limit, right_limit), key=lambda index: smoothed[index])
    left_peak = max(smoothed[int(bin_count * 0.18):max(left_limit, valley_index)] or [0])
    right_peak = max(smoothed[min(right_limit, valley_index + 1):int(bin_count * 0.82)] or [0])
    valley = smoothed[valley_index]

    if min(left_peak, right_peak) <= 0 or valley > min(left_peak, right_peak) * 0.42:
        return None

    return (valley_index + 0.5) * page_width / bin_count


def detect_repeated_column_gap(lines, page_width):
    # Spanning headings and captions can hide a local gutter in the whole block's projection.
    min_side = page_width * 0.16
    min_gap = page_width * 0.016
    active = None
    count = best_count = 0
    boundary = None
    for line in lines:
        glyphs = sort_visual_line_chars(line)
        left = glyphs[0]["x"]
        right = glyphs[-1]["x"] + glyphs[-1]["width"]
        candidates = []
        occupied_right = left
        for glyph in glyphs:
            start = glyph["x"]
            if start - occupied_right >= min_gap and occupied_right - left >= min_side and right - start >= min_side:
                candidates.append((occupied_right, start))
            occupied_right = max(occupied_right, start + glyph["width"])
        # Multiple large gaps are more likely to be cells or separate labels.
        if len(candidates) != 1:
            active = None
            count = 0
            continue
        start, end = candidates[0]
        if active and min(end, active[1]) - max(start, active[0]) >= min_gap / 2:
            active = (max(start, active[0]), min(end, active[1]))
            count += 1
        else:
            active = (start, end)
            count = 1
        if count >= 3 and count > best_count:
            best_count = count
            boundary = (active[0] + active[1]) / 2
    return boundary


def split_lines_by_page_layout(base_lines, column_boundary, page_width):
    visual_lines = []
    heights = [line_bounds(group)["bottom"] - line_bounds(group)["top"] for group in base_lines if group]
    median_height = get_median_positive(heights, 8)

    for group in base_lines:
        visual_lines.extend(split_line_by_column_boundary(group, column_boundary, page_width, median_height))

    return visual_lines


def split_line_by_column_boundary(chars, boundary, page_width, median_height):
    if not boundary or len(chars) < 8:
        return split_line_by_column_gap(chars, median_height)

    left = []
    right = []
    for item in chars:
        center = item["x"] + item["width"] / 2
        if center < boundary:
            left.append(item)
        else:
            right.append(item)

    if len(left) < 4 or len(right) < 4:
        return split_line_by_column_gap(chars, median_height)

    left_bounds = line_bounds(left)
    right_bounds = line_bounds(right)
    median_width = get_median_positive([item["width"] for item in chars], 1.0)
    gap = right_bounds["left"] - left_bounds["right"]
    min_gap = max(3.0, median_width * 1.15, page_width * 0.008)

    if gap >= min_gap:
        return [sort_visual_line_chars(left), sort_visual_line_chars(right)]

    return split_line_by_column_gap(chars, median_height)


def order_visual_lines_for_reading(visual_lines, page_width, column_boundary=None):
    records = []
    for group in visual_lines:
        bounds = line_bounds(group)
        width = bounds["right"] - bounds["left"]
        center = (bounds["left"] + bounds["right"]) / 2
        height = bounds["bottom"] - bounds["top"]
        records.append({"group": group, **bounds, "width": width, "height": height, "center": center})

    if len(records) < 8 or page_width <= 0:
        return [item["group"] for item in sorted(records, key=lambda item: (item["top"], item["left"]))]

    boundary = column_boundary or detect_column_boundary_from_records(records, page_width)
    if boundary is None:
        return [item["group"] for item in sorted(records, key=lambda item: (item["top"], item["left"]))]

    typical_height = get_median_positive([item["height"] for item in records], 8)
    column_records = [classify_column_record(item, boundary, page_width, typical_height) for item in records]
    if sum(1 for item in column_records if item["column"] == 0) < 3 or sum(1 for item in column_records if item["column"] == 1) < 3:
        return [item["group"] for item in sorted(records, key=lambda item: (item["top"], item["left"]))]

    ordered = []
    buffer = []

    def flush_columns():
        if not buffer:
            return
        left_items = [item for item in buffer if item["column"] == 0]
        right_items = [item for item in buffer if item["column"] == 1]
        ordered.extend(sorted(left_items, key=lambda item: (item["top"], item["left"])))
        ordered.extend(sorted(right_items, key=lambda item: (item["top"], item["left"])))
        buffer.clear()

    for item in sorted(column_records, key=lambda item: (item["top"], item["left"])):
        if item["column"] is None:
            flush_columns()
            ordered.append(item)
        else:
            buffer.append(item)
    flush_columns()

    return [item["group"] for item in ordered]


def classify_column_record(item, boundary, page_width, typical_height):
    gutter = max(page_width * 0.008, item["height"] * 0.5)
    if item["right"] <= boundary:
        return {**item, "column": 0}
    if item["left"] >= boundary:
        return {**item, "column": 1}
    if item["left"] < boundary - gutter and item["right"] > boundary + gutter:
        prefix = "".join(char["char"] for char in sort_visual_line_chars(item["group"])[:7]).lower()
        if item["height"] >= typical_height * 1.25 or prefix.startswith(("fig.", "figure", "table", "图", "表")):
            return {**item, "column": None}
    if item["width"] <= page_width * 0.52:
        return {**item, "column": 0 if item["center"] < boundary else 1}
    return {**item, "column": None}


def detect_column_boundary_from_records(records, page_width):
    gutter = detect_clear_column_gap(records, page_width)
    if gutter is not None:
        return gutter

    candidates = [item for item in records if item["width"] <= page_width * 0.52]
    if len(candidates) < 8:
        return None

    centers = sorted(item["center"] for item in candidates)
    gaps = []
    for index in range(1, len(centers)):
        left_count = index
        right_count = len(centers) - index
        gap = centers[index] - centers[index - 1]
        if left_count >= 3 and right_count >= 3:
            gaps.append((gap, (centers[index] + centers[index - 1]) / 2))

    if not gaps:
        return None

    gap, boundary = max(gaps, key=lambda item: item[0])
    if gap < page_width * 0.08:
        return None
    return boundary


def detect_clear_column_gap(records, page_width):
    horizontal = sorted(records, key=lambda item: item["left"])
    left_edge = horizontal[0]["left"]
    right_edge = max(item["right"] for item in horizontal)
    occupied_right = horizontal[0]["right"]
    widest_gap = page_width * 0.035
    boundary = None

    # An off-center gutter can separate a narrow sidebar from a wide text block.
    for index, item in enumerate(horizontal[1:], start=1):
        gap = item["left"] - occupied_right
        if (
            gap >= widest_gap
            and 3 <= index <= len(horizontal) - 3
            and occupied_right - left_edge >= page_width * 0.10
            and right_edge - item["left"] >= page_width * 0.10
        ):
            left = horizontal[:index]
            right = horizontal[index:]
            shared_top = max(min(line["top"] for line in left), min(line["top"] for line in right))
            shared_bottom = min(max(line["bottom"] for line in left), max(line["bottom"] for line in right))
            if shared_bottom > shared_top and all(
                sum(line["top"] < shared_bottom and line["bottom"] > shared_top for line in column) >= 2
                for column in (left, right)
            ):
                widest_gap = gap
                boundary = (occupied_right + item["left"]) / 2
        occupied_right = max(occupied_right, item["right"])

    return boundary


def split_line_by_column_gap(chars, median_height, *, slide=False):
    min_chars = 1 if slide else 4
    if len(chars) < min_chars * 2:
        return [chars]

    x_sorted = sorted(chars, key=lambda item: (item["x"], item["index"]))
    widths = sorted(item["width"] for item in x_sorted if math.isfinite(item["width"]) and item["width"] > 0)
    median_width = widths[len(widths) // 2] if widths else max(1.0, median_height * 0.45)
    left = min(item["x"] for item in x_sorted)
    right = max(item["x"] + item["width"] for item in x_sorted)
    span = max(1.0, right - left)
    gap_threshold = max(median_width * 8.0, median_height * 2.8, span * 0.10)
    if slide:
        median_height = get_median_positive([item["height"] for item in chars], 8)
        gap_threshold = max(7.0, median_width * 3.0, median_height * 0.8)

    groups = []
    current = [x_sorted[0]]
    previous = x_sorted[0]
    for index, char in enumerate(x_sorted[1:], start=1):
        gap = char["x"] - (previous["x"] + previous["width"])
        remaining = len(x_sorted) - index
        if gap > gap_threshold and len(current) >= min_chars and remaining >= min_chars:
            groups.append(current)
            current = [char]
        else:
            current.append(char)
        previous = char
    groups.append(current)

    if len(groups) == 1:
        return [chars]

    return [sorted(group, key=lambda item: item["index"]) for group in groups]


def make_run(run_id, line_index, start, end, chars):
    return {
        "id": run_id,
        "line": line_index,
        "text": "".join(item["char"] for item in chars),
        "start": start,
        "end": end,
        "left": min(item["x"] for item in chars),
        "right": max(item["x"] + item["width"] for item in chars),
        "top": min(item["y"] for item in chars),
        "bottom": max(item["y"] + item["height"] for item in chars),
        "chars": chars,
    }


def main():
    request = json.loads(sys.stdin.read() or "{}")
    pdf_path = request.get("pdfPath")
    page_number = int(request.get("page", 1))
    scale = float(request.get("scale", 1))
    rotation = int(request.get("rotation", 0))

    if not pdf_path:
        die("pdfPath is required")

    document = pdfium.PdfDocument(pdf_path)
    page = document[page_number - 1]
    page_width, page_height = page.get_size()
    textpage = page.get_textpage()
    model = build_text_model(textpage, page_width, page_height, scale, rotation)
    if rotation % 180 == 0:
        width = page_width * scale
        height = page_height * scale
    else:
        width = page_height * scale
        height = page_width * scale

    print(json.dumps({
        "available": True,
        "page": page_number,
        "width": width,
        "height": height,
        **model,
    }, ensure_ascii=True))


if __name__ == "__main__":
    main()
