# Contact sheet of stills: python scripts/shorts/sheet.py out.jpg <cols> a.jpg b.jpg ...  (file names are burned in)
import sys, os
from PIL import Image, ImageDraw
out, cols, files = sys.argv[1], int(sys.argv[2]), sys.argv[3:]
ims = [Image.open(f).convert("RGB") for f in files]
w, h = 270, 480
rows = (len(ims) + cols - 1) // cols
S = Image.new("RGB", (cols * w, rows * h), "black"); d = ImageDraw.Draw(S)
for i, im in enumerate(ims):
    x, y = (i % cols) * w, (i // cols) * h
    S.paste(im.resize((w, h), Image.LANCZOS), (x, y))
    label = os.path.splitext(os.path.basename(files[i]))[0][-12:]
    d.rectangle([x, y, x + 8 * len(label) + 6, y + 14], fill="black"); d.text((x + 3, y + 1), label, fill="yellow")
S.save(out, quality=88); print(out, S.size)
