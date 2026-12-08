# Builds a simulated next-year workbook from a site workbook to test the app.
# Usage: python3 test/make-next-year.py "input.xlsx" "next-year-sim.xlsx"   (needs: pip install openpyxl)
# CY values become PY, CY is grown 2-12%, dates and labels roll forward one year.
# Formula cells are left without saved values, like a file that was not recalculated in Excel.
import sys, random, openpyxl
random.seed(7)
src, dst = sys.argv[1], sys.argv[2]
wb = openpyxl.load_workbook(src)
pl = wb['Data_PL']
for r in range(5, pl.max_row + 1):
    a = pl.cell(r, 1).value
    if not a or str(a).startswith('Total'): continue
    for site_py, site_cy in ((4, 5), (6, 7)):
        cy = pl.cell(r, site_cy).value
        if isinstance(cy, (int, float)):
            pl.cell(r, site_py).value = cy
            pl.cell(r, site_cy).value = round(cy * random.uniform(1.02, 1.12), 2)
pl.cell(4, 4).value = 'Site PY Oct25-Sep26'; pl.cell(4, 5).value = 'Site CY Oct26-Sep27'
pl.cell(4, 6).value = 'Allocated PY'; pl.cell(4, 7).value = 'Allocated CY'
bs = wb['Data_BS']
for r in range(5, bs.max_row + 1):
    a = bs.cell(r, 1).value
    if not a or str(a).startswith('Total'): continue
    for c0, c1 in ((4, 5), (6, 7)):
        v = bs.cell(r, c1).value
        if isinstance(v, (int, float)):
            bs.cell(r, c0).value = v
            bs.cell(r, c1).value = round(v * random.uniform(0.95, 1.08), 2)
bs.cell(4, 4).value = 'Site 9/30/2026'; bs.cell(4, 5).value = 'Site 9/30/2027'
bs.cell(4, 6).value = 'Overhead pool 9/30/2026'; bs.cell(4, 7).value = 'Overhead pool 9/30/2027'
cc = wb['Car Counts & Passes']
rows = [r for r in range(5, 29)]
for i, r in enumerate(rows):
    if i < 12:
        for c in range(3, 8):
            cc.cell(r, c).value = cc.cell(r + 12, c).value
        cc.cell(r, 1).value = cc.cell(r + 12, 1).value
    else:
        for c in (3, 4, 6, 7):
            v = cc.cell(r, c).value
            cc.cell(r, c).value = int(v * random.uniform(1.03, 1.1))
        m = cc.cell(r, 1).value; cc.cell(r, 1).value = m.replace('2026', '2027').replace('2025', '2026')
al = wb['Allocation Support']
for r in range(1, al.max_row + 1):
    if isinstance(al.cell(r, 3).value, (int, float)):
        al.cell(r, 2).value = al.cell(r, 3).value
        al.cell(r, 3).value = round(al.cell(r, 3).value * 1.04, 2)
wb.save(dst)
