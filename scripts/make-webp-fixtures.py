from PIL import Image
import os
import sys

d = sys.argv[1] if len(sys.argv) > 1 else os.path.dirname(os.path.abspath(__file__))
os.makedirs(d, exist_ok=True)

def rgb(w, h):
    px = bytearray(w * h * 3)
    for y in range(h):
        for x in range(w):
            i = (y * w + x) * 3
            px[i] = (x * 3 + y) % 256
            px[i + 1] = (y * 5) % 256
            px[i + 2] = (x * 7 + 40) % 256
    # Solid red block so a lossy encode + bilinear fit still leaves a readable marker.
    for y in range(min(80, h)):
        for x in range(min(80, w)):
            i = (y * w + x) * 3
            px[i], px[i + 1], px[i + 2] = 220, 30, 30
    return Image.frombytes("RGB", (w, h), bytes(px))

large = rgb(1024, 768)
large.save(os.path.join(d, "large-still.webp"), "WEBP", quality=80)
large.save(os.path.join(d, "large.jpeg"), "JPEG", quality=85)
large.save(os.path.join(d, "large.png"), "PNG")
small = rgb(200, 180)
small.save(os.path.join(d, "small-still.webp"), "WEBP", quality=80)
# Match the live still-lossy dimensions that previously failed on the Worker isolate.
phone = rgb(1192, 1323)
phone.save(os.path.join(d, "phone-still.webp"), "WEBP", quality=80, lossless=False)
# Tall still JPEG in the class that exceeded isolate resources with jpeg-js (SOF0 ~1440×2677).
tall = rgb(1440, 2677)
tall.save(os.path.join(d, "tall-still.jpeg"), "JPEG", quality=80)
f1 = Image.new("RGB", (320, 240), (200, 20, 20))
f2 = Image.new("RGB", (320, 240), (20, 200, 20))
f1.save(os.path.join(d, "animated.webp"), "WEBP", save_all=True, append_images=[f2], duration=80, loop=0)
print("wrote fixtures into", d)
