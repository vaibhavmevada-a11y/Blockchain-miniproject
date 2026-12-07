from html.parser import HTMLParser
from pathlib import Path
from xml.sax.saxutils import escape

from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER
from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.units import inch
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import (
    Image,
    ListFlowable,
    ListItem,
    LongTable,
    PageBreak,
    Paragraph,
    Preformatted,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)

ROOT = Path(__file__).parent
SOURCE = ROOT / "CODE_WALKTHROUGH_FOR_BEGINNERS.html"
OUTPUT = ROOT / "CODE_WALKTHROUGH_FOR_BEGINNERS.pdf"
PAGE_WIDTH, PAGE_HEIGHT = letter
MARGIN = 42
AVAILABLE_WIDTH = PAGE_WIDTH - MARGIN * 2


class Node:
    def __init__(self, tag, attrs=()):
        self.tag = tag
        self.attrs = dict(attrs)
        self.children = []


class TreeParser(HTMLParser):
    VOID_TAGS = {"meta", "img", "br", "hr", "input", "link"}
    IGNORED_TAGS = {"head", "style", "title", "script"}

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.root = Node("root")
        self.stack = [self.root]
        self.skip_depth = 0

    def handle_starttag(self, tag, attrs):
        if self.skip_depth:
            if tag not in self.VOID_TAGS:
                self.skip_depth += 1
            return
        if tag in self.IGNORED_TAGS:
            self.skip_depth = 1
            return
        node = Node(tag, attrs)
        self.stack[-1].children.append(node)
        if tag not in self.VOID_TAGS:
            self.stack.append(node)

    def handle_startendtag(self, tag, attrs):
        if not self.skip_depth:
            self.stack[-1].children.append(Node(tag, attrs))

    def handle_endtag(self, tag):
        if self.skip_depth:
            self.skip_depth -= 1
            return
        for index in range(len(self.stack) - 1, 0, -1):
            if self.stack[index].tag == tag:
                del self.stack[index:]
                break

    def handle_data(self, data):
        if not self.skip_depth:
            self.stack[-1].children.append(data)


def find(node, tag):
    if isinstance(node, Node):
        if node.tag == tag:
            yield node
        for child in node.children:
            yield from find(child, tag)


def plain_text(node):
    if isinstance(node, str):
        return node
    return "".join(plain_text(child) for child in node.children)


def markup(node):
    if isinstance(node, str):
        return escape(node).replace("\n", " ")
    content = "".join(markup(child) for child in node.children)
    if node.tag in ("strong", "b"):
        return f"<b>{content}</b>"
    if node.tag in ("em", "i"):
        return f"<i>{content}</i>"
    if node.tag == "code":
        return f'<font name="Courier">{content}</font>'
    if node.tag == "br":
        return "<br/>"
    return content


pdfmetrics.registerFont(
    TTFont("ArialUnicode", "/System/Library/Fonts/Supplemental/Arial Unicode.ttf")
)
pdfmetrics.registerFont(
    TTFont("ArialUnicode-Bold", "/System/Library/Fonts/Supplemental/Arial Bold.ttf")
)
pdfmetrics.registerFont(
    TTFont("ArialUnicode-Italic", "/System/Library/Fonts/Supplemental/Arial Italic.ttf")
)
pdfmetrics.registerFontFamily(
    "ArialUnicode",
    normal="ArialUnicode",
    bold="ArialUnicode-Bold",
    italic="ArialUnicode-Italic",
    boldItalic="ArialUnicode-Bold",
)

STYLES = getSampleStyleSheet()
for name, parent, options in [
    (
        "CoverTitle",
        "Title",
        dict(fontName="ArialUnicode-Bold", fontSize=28, leading=34,
             textColor=colors.HexColor("#123457"), alignment=TA_CENTER, spaceAfter=12),
    ),
    (
        "CoverSubtitle",
        "Normal",
        dict(fontName="ArialUnicode", fontSize=14, leading=20,
             textColor=colors.HexColor("#536879"), alignment=TA_CENTER, spaceAfter=15),
    ),
    (
        "Eyebrow",
        "Normal",
        dict(fontName="ArialUnicode-Bold", fontSize=9, leading=12,
             textColor=colors.HexColor("#1768a6"), alignment=TA_CENTER, spaceAfter=10),
    ),
    (
        "SectionHeading",
        "Heading1",
        dict(fontName="ArialUnicode-Bold", fontSize=18, leading=22,
             textColor=colors.HexColor("#123457"), spaceAfter=9, keepWithNext=True),
    ),
    (
        "SubHeading",
        "Heading2",
        dict(fontName="ArialUnicode-Bold", fontSize=11.8, leading=14.5,
             textColor=colors.HexColor("#123457"), spaceBefore=9, spaceAfter=4,
             keepWithNext=True),
    ),
    (
        "BodyCustom",
        "BodyText",
        dict(fontName="ArialUnicode", fontSize=8.9, leading=12.4,
             textColor=colors.HexColor("#243746"), spaceAfter=5),
    ),
    (
        "CellCustom",
        "BodyText",
        dict(fontName="ArialUnicode", fontSize=7.8, leading=9.8,
             textColor=colors.HexColor("#243746"), spaceAfter=1),
    ),
    (
        "TableHead",
        "BodyText",
        dict(fontName="ArialUnicode-Bold", fontSize=8, leading=9.8,
             textColor=colors.white, spaceAfter=0),
    ),
    (
        "CaptionCustom",
        "BodyText",
        dict(fontName="ArialUnicode", fontSize=7.6, leading=9.2,
             textColor=colors.HexColor("#536879"), alignment=TA_CENTER,
             spaceBefore=3, spaceAfter=6),
    ),
    (
        "SmallCustom",
        "BodyText",
        dict(fontName="ArialUnicode", fontSize=7.7, leading=9.8,
             textColor=colors.HexColor("#536879"), spaceAfter=4),
    ),
    (
        "CodeCustom",
        "Code",
        dict(fontName="Courier", fontSize=7.1, leading=9,
             textColor=colors.HexColor("#19354e"), backColor=colors.HexColor("#f3f6f8"),
             borderColor=colors.HexColor("#d3e0e9"), borderWidth=0.5,
             borderPadding=6, leftIndent=0, rightIndent=0, spaceBefore=3, spaceAfter=6),
    ),
]:
    STYLES.add(ParagraphStyle(name=name, parent=STYLES[parent], **options))


def image_flow(node):
    image_node = next(find(node, "img"), None)
    if not image_node:
        return []
    image = Image(
        str(ROOT / image_node.attrs["src"]),
        width=AVAILABLE_WIDTH,
        height=5.8 * inch,
        kind="proportional",
    )
    image.hAlign = "CENTER"
    caption = next(find(node, "figcaption"), None)
    result = [image]
    if caption:
        result.append(Paragraph(markup(caption), STYLES["CaptionCustom"]))
    return result


def table_flow(node):
    rows = []
    for row in find(node, "tr"):
        cells = [
            child
            for child in row.children
            if isinstance(child, Node) and child.tag in ("th", "td")
        ]
        if cells:
            rows.append(
                [
                    Paragraph(
                        markup(cell),
                        STYLES["TableHead"] if cell.tag == "th" else STYLES["CellCustom"],
                    )
                    for cell in cells
                ]
            )
    if not rows:
        return None
    columns = len(rows[0])
    if columns == 3:
        widths = [0.20 * AVAILABLE_WIDTH, 0.39 * AVAILABLE_WIDTH, 0.41 * AVAILABLE_WIDTH]
    elif columns == 2:
        widths = [0.34 * AVAILABLE_WIDTH, 0.66 * AVAILABLE_WIDTH]
    else:
        widths = [AVAILABLE_WIDTH / columns] * columns
    table = LongTable(rows, colWidths=widths, repeatRows=1, hAlign="LEFT")
    table.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#123457")),
        ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#d3e0e9")),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("LEFTPADDING", (0, 0), (-1, -1), 5),
        ("RIGHTPADDING", (0, 0), (-1, -1), 5),
        ("TOPPADDING", (0, 0), (-1, -1), 4),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1),
         [colors.white, colors.HexColor("#f4f8fb")]),
    ]))
    return table


def blocks(node):
    if isinstance(node, str):
        return []
    tag = node.tag
    css_class = node.attrs.get("class", "")
    if tag in ("h1", "h2", "h3"):
        style = {"h1": "CoverTitle", "h2": "SectionHeading", "h3": "SubHeading"}[tag]
        return [Paragraph(markup(node), STYLES[style])]
    if tag == "p":
        style = (
            "Eyebrow" if "eyebrow" in css_class
            else "CoverSubtitle" if "subtitle" in css_class
            else "SmallCustom" if "small" in css_class
            else "BodyCustom"
        )
        return [Paragraph(markup(node), STYLES[style])]
    if tag == "pre":
        return [Preformatted(plain_text(node).strip("\n"), STYLES["CodeCustom"])]
    if tag == "figure":
        return image_flow(node)
    if tag == "table":
        table = table_flow(node)
        return [table, Spacer(1, 6)] if table else []
    if tag in ("ul", "ol"):
        items = [
            ListItem(Paragraph(markup(child), STYLES["BodyCustom"]), leftIndent=12)
            for child in node.children
            if isinstance(child, Node) and child.tag == "li"
        ]
        if items:
            return [
                ListFlowable(
                    items,
                    bulletType="1" if tag == "ol" else "bullet",
                    start="1",
                    leftIndent=16,
                    bulletFontName="ArialUnicode",
                    bulletFontSize=7.5,
                    spaceAfter=4,
                )
            ]
        return []
    if tag == "div" and ("note" in css_class or "callout" in css_class):
        content = []
        for child in node.children:
            content.extend(blocks(child))
        background = (
            colors.HexColor("#fff8e6") if "caution" in css_class
            else colors.HexColor("#eef8f1") if "good" in css_class
            else colors.HexColor("#f1f7fb")
        )
        border = (
            colors.HexColor("#8a5700") if "caution" in css_class
            else colors.HexColor("#176b48") if "good" in css_class
            else colors.HexColor("#1768a6")
        )
        box = Table([[content]], colWidths=[AVAILABLE_WIDTH], hAlign="LEFT")
        box.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, -1), background),
            ("BOX", (0, 0), (-1, -1), 0.4, colors.HexColor("#d3e0e9")),
            ("LINEBEFORE", (0, 0), (0, 0), 3, border),
            ("LEFTPADDING", (0, 0), (-1, -1), 8),
            ("RIGHTPADDING", (0, 0), (-1, -1), 8),
            ("TOPPADDING", (0, 0), (-1, -1), 6),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
        ]))
        return [box, Spacer(1, 5)]
    if tag in ("section", "body", "div"):
        result = []
        for child in node.children:
            result.extend(blocks(child))
        return result
    return []


parser = TreeParser()
parser.feed(SOURCE.read_text(encoding="utf-8"))
sections = list(find(parser.root, "section"))
story = []
for index, section in enumerate(sections):
    if index:
        story.append(PageBreak())
    if "cover" in section.attrs.get("class", ""):
        story.append(Spacer(1, 62))
    story.extend(blocks(section))


def page_chrome(canvas, doc):
    canvas.saveState()
    if doc.page > 1:
        canvas.setStrokeColor(colors.HexColor("#d3e0e9"))
        canvas.line(MARGIN, PAGE_HEIGHT - 30, PAGE_WIDTH - MARGIN, PAGE_HEIGHT - 30)
        canvas.setFont("ArialUnicode", 7.3)
        canvas.setFillColor(colors.HexColor("#536879"))
        canvas.drawString(MARGIN, PAGE_HEIGHT - 23, "MEDCERT VERIFY  |  CODE WALKTHROUGH FOR BEGINNERS")
    canvas.setStrokeColor(colors.HexColor("#d3e0e9"))
    canvas.line(MARGIN, 28, PAGE_WIDTH - MARGIN, 28)
    canvas.setFont("ArialUnicode", 7.3)
    canvas.setFillColor(colors.HexColor("#536879"))
    canvas.drawRightString(PAGE_WIDTH - MARGIN, 16, f"Page {doc.page}")
    canvas.restoreState()


document = SimpleDocTemplate(
    str(OUTPUT),
    pagesize=letter,
    rightMargin=MARGIN,
    leftMargin=MARGIN,
    topMargin=42,
    bottomMargin=40,
    title="MedCert Verify — Code Walkthrough for Beginners",
    author="Project Viva Preparation",
)
document.build(story, onFirstPage=page_chrome, onLaterPages=page_chrome)
print(f"Created {OUTPUT} ({OUTPUT.stat().st_size} bytes)")
