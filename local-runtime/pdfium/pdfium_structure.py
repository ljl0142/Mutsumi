from ctypes import cast, c_void_p, create_string_buffer

import pypdfium2.raw as pdfium_raw


BLOCK_ROLES = {"P", "Caption", "LBody", "TD", "TH", "Title", "H", "H1", "H2", "H3", "H4", "H5", "H6"}


def ordered_content_blocks(page):
    tree = pdfium_raw.FPDF_StructTree_GetForPage(page)
    if not tree:
        return []

    content_blocks = []
    visited = set()
    type_buffer = create_string_buffer(64)

    def visit(element, depth, block):
        address = cast(element, c_void_p).value
        if not address or address in visited or depth >= 128:
            return
        visited.add(address)
        length = pdfium_raw.FPDF_StructElement_GetType(element, type_buffer, len(type_buffer))
        if 2 < length <= len(type_buffer) and type_buffer.raw[:length - 2].decode("utf-16-le", errors="replace") in BLOCK_ROLES:
            block = address
        for index in range(pdfium_raw.FPDF_StructElement_CountChildren(element)):
            child = pdfium_raw.FPDF_StructElement_GetChildAtIndex(element, index)
            if child:
                visit(child, depth + 1, block)
            else:
                content_id = pdfium_raw.FPDF_StructElement_GetChildMarkedContentID(element, index)
                if content_id >= 0:
                    content_blocks.append((content_id, block))

    try:
        for index in range(pdfium_raw.FPDF_StructTree_CountChildren(tree)):
            visit(pdfium_raw.FPDF_StructTree_GetChildAtIndex(tree, index), 0, None)
    finally:
        pdfium_raw.FPDF_StructTree_Close(tree)
    return content_blocks


def split_tagged_line(line, tags):
    group = []
    previous = None
    for char in sorted(line, key=lambda item: (item["x"], item["sourceIndex"])):
        if previous:
            _, previous_block = tags.get(previous["sourceIndex"], (None, None))
            _, current_block = tags.get(char["sourceIndex"], (None, None))
            gap = char["x"] - previous["x"] - previous["width"]
            if previous_block and current_block and previous_block != current_block and gap >= min(previous["height"], char["height"]):
                yield group
                group = []
        group.append(char)
        previous = char
    if group:
        yield group


def tagged_reading_order(textpage, lines):
    if not all(hasattr(pdfium_raw, name) for name in (
        "FPDF_StructTree_GetForPage", "FPDF_StructElement_GetChildMarkedContentID",
        "FPDFPageObj_GetMarkedContentID", "FPDFText_GetTextObject",
    )):
        return None

    page = textpage.page
    content_blocks = ordered_content_blocks(page)
    ranks = {content_id: (index, block) for index, (content_id, block) in enumerate(content_blocks)}
    if len(ranks) < 2 or len(ranks) != len(content_blocks):
        return None

    # Form XObjects have their own MCID scopes. Only match objects on this page's stream.
    object_ranks = {}
    for index in range(pdfium_raw.FPDFPage_CountObjects(page)):
        obj = pdfium_raw.FPDFPage_GetObject(page, index)
        if obj:
            rank = ranks.get(pdfium_raw.FPDFPageObj_GetMarkedContentID(obj))
            if rank is not None:
                object_ranks[cast(obj, c_void_p).value] = rank
    if not object_ranks:
        return None

    tags = {}
    total = 0
    for line in lines:
        total += len(line)
        for char in line:
            obj = pdfium_raw.FPDFText_GetTextObject(textpage, char["sourceIndex"])
            tag = object_ranks.get(cast(obj, c_void_p).value)
            if tag is not None:
                tags[char["sourceIndex"]] = tag
    if len(tags) * 10 < total * 9:
        return None

    # Untagged lines, such as page numbers, stay beside their nearest prior line.
    sections = []
    prefix = []
    current = prefix
    for line in lines:
        for fragment in split_tagged_line(line, tags):
            fragment_ranks = [tags[char["sourceIndex"]][0] for char in fragment if char["sourceIndex"] in tags]
            if fragment_ranks and len(fragment_ranks) * 2 >= len(fragment):
                current = []
                sections.append((min(fragment_ranks), current))
            current.append(fragment)

    if len(sections) < 2:
        return None
    return prefix + [line for _, group in sorted(sections, key=lambda section: section[0]) for line in group]
