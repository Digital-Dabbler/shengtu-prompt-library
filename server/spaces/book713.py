"""只读 XLSX：按关系定位包内成员，不解包到磁盘，不访问外部链接。"""
import base64
from io import BytesIO
import json
import os
import posixpath
import re
import sys
from zipfile import ZipFile, ZIP_DEFLATED, ZIP_STORED
from lxml import etree as ET
from openpyxl.utils.cell import get_column_letter, range_boundaries
from openpyxl import load_workbook
from PIL import Image

MIB = 1024 ** 2


class Invalid(Exception):
    pass


def check(condition, message='工作簿超出安全限制，请拆分后重试'):
    if not condition:
        raise Invalid(message)


def validate(book):
    entries = book.infolist()
    check(len(entries) <= 5000 and len(book.NameToInfo) == len(entries))
    check(sum(i.file_size for i in entries) <= 768 * MIB)
    for i in entries:
        check(i.compress_type in (ZIP_DEFLATED, ZIP_STORED) and not i.flag_bits & 1)
        check(i.file_size <= 32 * MIB and i.file_size <= max(MIB, i.compress_size * 200))


def bounds(ref):
    check(re.fullmatch(r'[A-Z]{1,3}[1-9][0-9]{0,6}(:[A-Z]{1,3}[1-9][0-9]{0,6})?', ref),
          '单元格范围有误，例如 A1:D10')
    left, top, right, bottom = range_boundaries(ref)
    check(left <= right <= 16384 and top <= bottom <= 1048576 and
          (right-left+1)*(bottom-top+1) <= 2000, '范围无效或超过 2000 格，请缩小范围')
    return left, top, right, bottom


def read_range(ws, ref):
    left, top, right, bottom = bounds(ref)
    columns = [get_column_letter(n) for n in range(left, right+1)]
    rows = []
    size = 0
    for n, values in enumerate(ws.iter_rows(min_row=top, max_row=bottom, min_col=left,
                                             max_col=right, values_only=True), top):
        size += sum(len(v) for v in values if isinstance(v, str))
        check(size <= 60000, '范围内文字过多，请缩小范围')
        rows.append(dict(row=n, values=values))
    for n in range(top+len(rows), bottom+1):
        rows.append(dict(row=n, values=[None]*len(columns)))
    return dict(sheet=ws.title, range=ref, columns=columns, rows=rows)


def xml(book, part):
    check(book.getinfo(part).file_size <= 4 * MIB)
    return ET.fromstring(book.read(part), parser=ET.XMLParser(resolve_entities=False, no_network=True))


def links(book, part, kind):
    folder, name = posixpath.split(part)
    rels = posixpath.join(folder, '_rels', name+'.rels')
    if rels not in book.namelist():
        return {}
    result = {}
    for rel in xml(book, rels):
        if rel.get('TargetMode') == 'External' or not rel.get('Type', '').endswith('/'+kind):
            continue
        target = posixpath.normpath(posixpath.join(folder, rel.get('Target'))).lstrip('/')
        if target.startswith('xl/drawings/' if kind == 'drawing' else 'xl/media/'):
            result[rel.get('Id')] = target
    return result


def position(marker):
    if marker is None:
        return None
    col = int(marker.findtext('{*}col'))+1
    row = int(marker.findtext('{*}row'))+1
    check(1 <= col <= 16384 and 1 <= row <= 1048576)
    return f'{get_column_letter(col)}{row}'


def picture(book, part):
    check(book.getinfo(part).file_size <= 8 * MIB, '单张图片超过 8 MiB')
    data = book.read(part)
    with Image.open(BytesIO(data), formats=['PNG','JPEG','WEBP','TIFF','GIF','BMP']) as img:
        check(img.width * img.height <= 24000000, '图片分辨率过大')
        mime = Image.MIME[img.format]
        if img.format in ('TIFF', 'BMP'):
            out = BytesIO()
            img.convert('RGBA').save(out, format='PNG')
            data, mime = out.getvalue(), 'image/png'
        else:
            img.verify()
    check(len(data) <= 8 * MIB, '单张图片超过 8 MiB')
    return dict(data=base64.b64encode(data).decode(), mimeType=mime)


def read_images(book, ws, index):
    images = []
    for part in links(book, ws._worksheet_path, 'drawing').values():
        targets = links(book, part, 'image')
        for anchor in xml(book, part):
            for blip in anchor.iter('{*}blip'):
                target = targets.get(blip.get('{http://schemas.openxmlformats.org/officeDocument/2006/relationships}embed'))
                if not target:
                    continue
                number = len(images)+1
                check(number <= 500)
                if number == index:
                    return picture(book, target)
                images.append({'index': number, 'from': position(anchor.find('{*}from')),
                               'to': position(anchor.find('{*}to')), 'nearby': []})
    check(index is None, '此工作表没有对应的图片编号')
    # 只取锚点上下两行、左右四列；按距离保留三段文字，不扫描整张表的空白区域。
    wanted = {}
    for item in images:
        if item['from']:
            col, row, _, _ = range_boundaries(item['from'])
            for n in range(max(1,row-2),row+3):
                wanted.setdefault(n, []).append((item, col, row))
    if wanted:
        last_col = min(16384, max(col for group in wanted.values() for _, col, _ in group)+4)
        for n, cells in enumerate(ws.iter_rows(min_row=min(wanted), max_row=max(wanted),
                                              max_col=last_col), min(wanted)):
            for item, col, row in wanted.get(n, []):
                for cell in cells[max(0,col-5):col+4]:
                    if isinstance(cell.value, str) and cell.value.strip():
                        distance = abs(n-row)*5+abs(cell.column-col)
                        item['nearby'].append((distance, cell.coordinate, cell.value.strip()[:120]))
        for item in images:
            item['nearby'] = [dict(cell=c, text=t) for _, c, t in sorted(item['nearby'])[:3]]
    return dict(sheet=ws.title, images=images)


def inspect(request):
    action = request['action']
    check(os.path.getsize(request['path']) <= 512 * MIB)
    with open(request['path'], 'rb') as source, ZipFile(source) as book:
        validate(book)
        wb = load_workbook(source, read_only=True, data_only=True, keep_links=False)
        try:
            sheets = wb.worksheets
            if action == 'sheets':
                return dict(sheets=[dict(index=i, name=w.title) for i, w in enumerate(sheets, 1)])
            key = request['sheet']
            ws = next((w for i, w in enumerate(sheets, 1) if key in (w.title, i)), None)
            check(ws is not None, '找不到指定工作表，请核对表名和空格')
            if action == 'range':
                return read_range(ws, request['range'].upper())
            return read_images(book, ws, request.get('index'))
        finally:
            wb.close()


if __name__ == '__main__':
    try:
        result = inspect(json.loads(sys.stdin.buffer.read()))
        output = json.dumps(result, ensure_ascii=False, default=str, allow_nan=False).encode()
        check(len(output) <= (11 * MIB if 'data' in result else 512 * 1024))
        sys.stdout.buffer.write(output)
    except Invalid as exc:
        print(json.dumps(dict(error=str(exc))))
    except Exception:
        print(json.dumps(dict(error='无法读取工作簿，请检查文件是否损坏、加密或格式不支持')))
