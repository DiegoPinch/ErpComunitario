import importlib.util
import os
from pathlib import Path
import pdfplumber

ROOT=Path(__file__).resolve().parents[2]
SKILL=Path(r'C:\Users\pinch\.codex\plugins\cache\openai-primary-runtime\documents\26.905.11957\skills\documents')
spec=importlib.util.spec_from_file_location('renderer',SKILL/'render_docx.py')
renderer=importlib.util.module_from_spec(spec);spec.loader.exec_module(renderer)
os.environ['PATH']=r'C:\Users\pinch\.cache\codex-runtimes\codex-primary-runtime\dependencies\native\poppler\Library\bin'+os.pathsep+os.environ['PATH']
for pdf in sorted((ROOT/'tmp/documentacion_venta/pdf').glob('*.pdf')):
    output=ROOT/'tmp/documentacion_venta'/pdf.stem
    renderer.convert_to_pdf=lambda *args, current=pdf, **kwargs: (str(current),'Rendered with Microsoft Word')
    imgs=renderer.rasterize(str(ROOT/'output/documentacion_venta'/(pdf.stem+'.docx')),str(output),110,False,False)
    with pdfplumber.open(pdf) as doc:
        print(pdf.stem, 'PAGES',len(doc.pages))
        for i,page in enumerate(doc.pages,1):
            lines=(page.extract_text() or '').splitlines()
            print(i, len(page.chars), ' / '.join(lines[:2]), '| END:', ' / '.join(lines[-3:]))
    print('IMAGES',len(imgs))
