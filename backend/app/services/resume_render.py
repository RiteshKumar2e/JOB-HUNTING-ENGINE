"""ATS-friendly single-column PDF and DOCX from the same content."""
from __future__ import annotations

import io
import re
from copy import deepcopy
from functools import lru_cache
from pathlib import Path
from xml.sax.saxutils import escape

from docx import Document
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_TAB_ALIGNMENT
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Pt
import pypdfium2
from PIL import Image
from pypdf import PdfReader
from reportlab.lib.enums import TA_CENTER
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import Flowable, HRFlowable, KeepTogether, Paragraph, SimpleDocTemplate, Spacer

from .resume_builder import plain, trim_once

MARGIN = 40  # points
FONT_SETS = [("Calibri", Path("C:/Windows/Fonts"), "calibri.ttf", "calibrib.ttf"), ("Carlito", Path("/usr/share/fonts/truetype/crosextra"), "Carlito-Regular.ttf", "Carlito-Bold.ttf")]


@lru_cache
def fonts() -> tuple[str, str]:
    for name, folder, regular, bold in FONT_SETS:
        if (folder / regular).exists() and (folder / bold).exists():
            pdfmetrics.registerFont(TTFont(name, folder / regular))
            pdfmetrics.registerFont(TTFont(name + "-Bold", folder / bold))
            pdfmetrics.registerFontFamily(name, normal=name, bold=name + "-Bold", italic=name, boldItalic=name + "-Bold")
            return name, name + "-Bold"
    return "Helvetica", "Helvetica-Bold"


def _printable(text: str) -> str:
    face = pdfmetrics.getFont(fonts()[0]).face
    glyphs = getattr(face, "charToGlyph", None)
    swap = {"→": "to", "∼": "~", "’": "'", "\u00ad": ""}
    return "".join(c if (ord(c) in glyphs if glyphs else ord(c) < 256) else swap.get(c, "-" if ord(c) in range(0x2010, 0x2016) else "") for c in text)


def _markup(text: str) -> str:
    return re.sub(r"\*\*(.+?)\*\*", r"<b>\1</b>", escape(_printable(text)))


class TwoEnds(Flowable):
    """Bold text on the left, a date on the right, on one line. Not a table, so parsers read it in order."""

    def __init__(self, left: str, right: str, size: float):
        super().__init__()
        self.left, self.right, self.size = _printable(plain(left)), _printable(right), size

    def wrap(self, width, _):
        self.width = width
        self.height = self.size * 1.22
        return width, self.height

    def draw(self):
        regular, bold = fonts()
        room = self.width - pdfmetrics.stringWidth(self.right, regular, self.size) - 8
        size = self.size
        while pdfmetrics.stringWidth(self.left, bold, size) > room and size > 7:
            size -= 0.25
        self.canv.setFont(bold, size)
        self.canv.drawString(0, self.size * 0.28, self.left)
        self.canv.setFont(regular, self.size)
        self.canv.drawRightString(self.width, self.size * 0.28, self.right)


def render_pdf(content: dict, size: float = 10.5) -> tuple[bytes, int]:
    regular, bold = fonts()
    body = ParagraphStyle("body", fontName=regular, fontSize=size, leading=size * 1.17)
    centre = ParagraphStyle("centre", parent=body, alignment=TA_CENTER)
    bullet = ParagraphStyle("bullet", parent=body, leftIndent=11, bulletIndent=2)
    story: list = [Paragraph(_markup(content["name"]), ParagraphStyle("name", fontName=bold, fontSize=20, leading=23, alignment=TA_CENTER))]
    if content["titles"]:
        story.append(Paragraph(f"<b>{_markup(' | '.join(content['titles']))}</b>", centre))
    if content["tools"]:
        story.append(Paragraph(_markup(", ".join(content["tools"])), centre))
    story.append(Paragraph(_markup(" | ".join(content["contact"])), ParagraphStyle("contact", parent=centre, fontSize=min(size, 9.5))))
    for s in content["sections"]:
        block: list = [Spacer(1, 4.5), Paragraph(f"<b>{_markup(s['heading'].upper())}</b>", ParagraphStyle("h", parent=body, fontSize=size + 0.5)),
                       HRFlowable(width="100%", thickness=0.6, color="black", spaceBefore=1, spaceAfter=2.5)]
        if s.get("text"):
            block.append(Paragraph(_markup(s["text"]), body))
        for r in s.get("rows") or []:
            block.append(Paragraph(f"<b>{_markup(r['category'])}:</b> {_markup(', '.join(r['items']))}", body))
        for line in s.get("lines") or []:
            block.append(Paragraph(_markup(line), bullet, bulletText="•"))
        for i, e in enumerate(s.get("entries") or []):
            if i:
                block.append(Spacer(1, 2.5))
            block.append(TwoEnds(e["left"], e["right"], size))
            if e["sub"]:
                block.append(Paragraph(_markup(e["sub"]), body))
            block += [Paragraph(_markup(b["text"]), bullet, bulletText="•") for b in e["bullets"]]
        story += [KeepTogether(block[:5]), *block[5:]]
    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=A4, leftMargin=MARGIN, rightMargin=MARGIN, topMargin=30, bottomMargin=28, title=content["name"].title() + " Resume", author=content["name"].title())
    doc.build(story)
    return buf.getvalue(), doc.page


def fit(content: dict, max_pages: int) -> tuple[dict, bytes, float, list[str]]:
    """Shrink to 10 pt, then drop the least relevant lines, until it fits. Reports what was dropped."""
    content, dropped = deepcopy(content), []
    for size in (11, 10.5, 10):
        pdf, pages = render_pdf(content, size)
        if pages <= max_pages:
            return content, pdf, size, dropped
    while pages > max_pages:
        gone = trim_once(content)
        if gone is None:
            break
        dropped.append(gone)
        pdf, pages = render_pdf(content, 10)
    return content, pdf, 10, dropped


def _runs(par, text: str) -> None:
    for i, part in enumerate(re.split(r"\*\*(.+?)\*\*", text)):
        if part:
            par.add_run(part).bold = bool(i % 2)


def render_docx(content: dict, size: float = 10.5) -> bytes:
    doc = Document()
    sec = doc.sections[0]
    sec.page_width, sec.page_height = Pt(A4[0]), Pt(A4[1])
    sec.left_margin = sec.right_margin = Pt(MARGIN)
    sec.top_margin, sec.bottom_margin = Pt(28), Pt(24)
    normal = doc.styles["Normal"]
    normal.font.name, normal.font.size = "Calibri", Pt(size)
    normal.element.rPr.rFonts.set(qn("w:eastAsia"), "Calibri")
    fmt = normal.paragraph_format
    fmt.space_before = fmt.space_after = Pt(0)
    fmt.line_spacing = Pt(size * 1.16)
    doc.core_properties.author = content["name"].title()
    doc.core_properties.title = content["name"].title() + " Resume"

    def para(text="", centre=False):
        p = doc.add_paragraph()
        if centre:
            p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        _runs(p, text)
        return p

    def bullet(text):
        p = doc.add_paragraph(style="List Bullet")
        p.paragraph_format.left_indent, p.paragraph_format.first_line_indent = Pt(11), Pt(-9)
        p.paragraph_format.line_spacing = Pt(size * 1.16)
        p.paragraph_format.space_after = Pt(0)
        _runs(p, text)

    top = para(centre=True)
    top.paragraph_format.line_spacing = Pt(23)
    run = top.add_run(content["name"])
    run.bold, run.font.size = True, Pt(20)
    if content["titles"]:
        para(f"**{' | '.join(content['titles'])}**", True)
    if content["tools"]:
        para(", ".join(content["tools"]), True)
    for r in para(" | ".join(content["contact"]), True).runs:
        r.font.size = Pt(min(size, 9.5))
    for s in content["sections"]:
        h = doc.add_heading(level=2)
        h.paragraph_format.space_before, h.paragraph_format.space_after = Pt(4), Pt(2)
        h.paragraph_format.line_spacing = Pt(size * 1.22)
        r = h.add_run(s["heading"].upper())
        r.bold, r.font.size, r.font.name = True, Pt(size + 0.5), "Calibri"
        r.font.color.rgb = None
        for attr in ("w:asciiTheme", "w:hAnsiTheme"):
            r._element.get_or_add_rPr().get_or_add_rFonts().attrib.pop(qn(attr), None)
        color = OxmlElement("w:color")
        color.set(qn("w:val"), "000000")
        r._element.rPr.append(color)
        border, line = OxmlElement("w:pBdr"), OxmlElement("w:bottom")
        for k, v in (("val", "single"), ("sz", "5"), ("space", "1"), ("color", "000000")):
            line.set(qn(f"w:{k}"), v)
        border.append(line)
        h._p.get_or_add_pPr().append(border)
        if s.get("text"):
            para(s["text"])
        for row in s.get("rows") or []:
            para(f"**{row['category']}:** {', '.join(row['items'])}")
        for text in s.get("lines") or []:
            bullet(text)
        for e in s.get("entries") or []:
            p = para(f"**{plain(e['left'])}**\t{e['right']}")
            p.paragraph_format.tab_stops.add_tab_stop(Pt(A4[0] - 2 * MARGIN), WD_TAB_ALIGNMENT.RIGHT)
            p.paragraph_format.keep_with_next = True
            if e["sub"]:
                para(e["sub"])
            for b in e["bullets"]:
                bullet(b["text"])
    buf = io.BytesIO()
    doc.save(buf)
    return buf.getvalue()


def check_pdf(pdf: bytes, content: dict, max_pages: int) -> list[dict]:
    """Open the finished PDF and read it back, the way an ATS would."""
    reader = PdfReader(io.BytesIO(pdf))
    squash = lambda s: re.sub(r"[\W_]+", "", s).lower()
    text = squash(" ".join(page.extract_text() for page in reader.pages))
    lost = []
    for s in content["sections"]:
        for x in [s["heading"], *(s.get("lines") or []), *(b["text"] for e in s.get("entries") or [] for b in e["bullets"])]:
            if squash(_printable(plain(x))) not in text:
                lost.append(plain(x)[:80])
    order = [s["key"] for s in content["sections"]]
    work = min((order.index(k) for k in ("experience", "internship") if k in order), default=99)
    images = sum(len(page.images) for page in reader.pages)
    return [
        {"check": f"Fits on {max_pages} page{'s' if max_pages > 1 else ''}", "ok": len(reader.pages) <= max_pages, "detail": f"{len(reader.pages)} page(s)"},
        {"check": "PDF opened and read, nothing cut off", "ok": not lost and squash(content["name"]) in text, "detail": "; ".join(lost)},
        {"check": "Skills sit above Experience", "ok": "skills" in order and order.index("skills") < work, "detail": ""},
        {"check": "No icons, photos or graphics", "ok": images == 0, "detail": f"{images} images"},
    ]


def pdf_picture(pdf: bytes) -> bytes:
    """Every page of a PDF, one under the other, as a PNG sharp enough for high-density screens."""
    doc = pypdfium2.PdfDocument(pdf)
    try:
        pages = [page.render(scale=2).to_pil().convert("L") for page in doc]
    finally:
        doc.close()
    sheet = Image.new("L", (max(p.width for p in pages), sum(p.height for p in pages) + 16 * (len(pages) - 1)), 225)
    top = 0
    for p in pages:
        sheet.paste(p, (0, top))
        top += p.height + 16
    out = io.BytesIO()
    sheet.save(out, "PNG", optimize=True)
    return out.getvalue()
