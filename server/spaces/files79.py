"""单次解析，二进制标准输入 → JSON 标准输出；不保存原件，不启动 Office。"""
import json
import os
import sys
from io import BytesIO
from zipfile import ZipFile, ZIP_STORED, ZIP_DEFLATED


class Refused(Exception):
    pass


def read_only(event, args):
    # 禁止解析库发起网络请求、运行外部程序或创建临时文件。
    if event.startswith(('socket.', 'subprocess.', 'os.exec', 'os.spawn', 'os.system')):
        raise Refused('安全限制：文档解析不允许联网或运行程序')
    if event == 'open' and args[2] & (os.O_WRONLY | os.O_RDWR | os.O_CREAT | os.O_TRUNC):
        raise Refused('安全限制：文档解析不允许写入文件')


def check_archive(stream):
    # 在交给 Office 库之前检查整个包，包括正文未引用的部件。始终不解压到磁盘。
    mib = 1024 * 1024
    with ZipFile(stream) as archive:
        entries = archive.infolist()
        if len(entries) > 4096 or sum(x.file_size for x in entries) > 64 * mib:
            raise Refused('压缩包展开后过大或部件太多，请拆分文件')
        names = set()
        for entry in entries:
            name = entry.filename.lower()
            if (name in names or entry.flag_bits & 1 or entry.compress_type not in (ZIP_STORED, ZIP_DEFLATED)
                    or entry.file_size > 24 * mib or entry.file_size > max(mib, 300 * entry.compress_size)):
                raise Refused('压缩包加密、异常或解压后过大，请另存后重试')
            names.add(name)
            if name.endswith('vbaproject.bin'):
                raise Refused('不支持含宏的文档')
            data = archive.read(entry).replace(b'\0', b'').lower()
            # PPT 打印设置二进制块内部可能带 plist，不作为独立 XML 解析。
            xml = name.endswith(('.xml', '.rels')) or data.lstrip(b'\xef\xbb\xbf\xff\xfe \r\n\t').startswith(b'<')
            if xml and (b'<!doctype' in data or b'<!entity' in data):
                raise Refused('文档包含不安全的实体声明')
            if name == '[content_types].xml' and b'macroenabled' in data:
                raise Refused('不支持含宏的文档')
    stream.seek(0)


def word(stream):
    from docx import Document
    from docx.text.paragraph import Paragraph

    for number, block in enumerate(Document(stream).iter_inner_content(), 1):
        if isinstance(block, Paragraph):
            yield f'段落 {number}', block.text
        else:
            # 按物理单元格读取，避免合并区域重复展开文字。
            rows = []
            for row in block.rows:
                cells = [''.join(node.text or '' for node in cell.xpath('.//w:t'))
                         for cell in row._tr.tc_lst]
                rows.append('\t'.join(cells))
            yield f'表格 {number}', '\n'.join(rows)


def excel(stream):
    from openpyxl import load_workbook
    workbook = load_workbook(stream, read_only=True, keep_links=False)
    try:
        for sheet in workbook.worksheets:
            sheet.reset_dimensions()  # 不按文件声明的矩形填充空白，也不漏掉越界单元格。
            lines = []
            size = 0
            for row in sheet.values:
                line = '\t'.join('' if v is None else str(v) for v in row).rstrip('\t')
                if line:
                    size += len(line) + bool(lines)
                    if size > 300000:
                        raise Refused('表格文字超过 300000 字，请拆分文件')
                    lines.append(line)
            yield f'工作表 {sheet.title}', '\n'.join(lines)
    finally:
        workbook.close()


def slides(stream):
    from pptx import Presentation
    from pptx.enum.shapes import MSO_SHAPE_TYPE

    def lines(shapes):
        for shape in shapes:
            if shape.shape_type == MSO_SHAPE_TYPE.GROUP:
                yield from lines(shape.shapes)
            elif shape.has_text_frame:
                yield shape.text
            elif shape.has_table:
                for row in shape.table.rows:
                    yield '\t'.join(cell.text for cell in row.cells)

    for i, slide in enumerate(Presentation(stream).slides, 1):
        yield f'幻灯片 {i}', '\n'.join(lines(slide.shapes))


def pdf(stream):
    from pypdf import PdfReader, filters
    filters.ZLIB_MAX_OUTPUT_LENGTH = filters.LZW_MAX_OUTPUT_LENGTH = 16 * 1024 * 1024
    filters.RUN_LENGTH_MAX_OUTPUT_LENGTH = filters.MAX_ARRAY_BASED_STREAM_OUTPUT_LENGTH = 16 * 1024 * 1024
    reader = PdfReader(stream, strict=True)
    if reader.is_encrypted:
        raise Refused('无法读取加密 PDF，请先解除保护')
    for i, page in enumerate(reader.pages, 1):
        yield f'第 {i} 页', page.extract_text()


def parse(kind, stream):
    extract = {'docx': word, 'xlsx': excel, 'pptx': slides, 'pdf': pdf}[kind]
    if kind != 'pdf':
        check_archive(stream)
    sections = []
    empty = 0
    total = 0
    for label, text in extract(stream):
        if not text.strip():
            empty += 1
            continue
        total += len(text.encode('utf-16-le')) // 2
        if total > 300000:
            raise Refused('正文超过 300000 字，请拆分文件')
        if len(sections) >= 1000:
            raise Refused('正文超过 1000 段，请拆分文件')
        if len(label.encode('utf-16-le')) > 240:
            raise Refused('分段标题超过 120 字，请缩短工作表名称')
        sections.append({'label': label, 'text': text})
    if not sections:
        raise Refused('没有可提取的文字，扫描件请先识别文字')
    note = '仅提取正文文字，不识别图片。'
    if kind == 'xlsx':
        note += '公式按原文显示，未计算。'
    if kind == 'pdf' and empty:
        note += f'有 {empty} 页没有可提取的文字。'
    return {'sections': sections, 'note': note}


try:
    sys.addaudithook(read_only)
    result = parse(sys.argv[1], BytesIO(sys.stdin.buffer.read()))
except Refused as error:
    result = {'error': str(error)}
except ImportError:
    result = {'error': '缺少本机文档解析组件，请联系管理员检查安装'}
except Exception:
    result = {'error': '无法解析，请确认格式正确、文件未损坏且未加密'}
print(json.dumps(result))
