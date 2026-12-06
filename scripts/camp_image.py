"""Bounded decoding of an exact Rakuten seller-owned product image."""
import io
from urllib.parse import urlsplit
from urllib.request import urlopen


def image_path(url, shop):
    parts = urlsplit(url)
    if parts.scheme != "https" or parts.username or parts.password or parts.port:
        return None
    prefixes = {"tshop.r10s.jp": "/" + shop + "/", "shop.r10s.jp": "/" + shop + "/", "image.rakuten.co.jp": "/" + shop + "/",
                "thumbnail.image.rakuten.co.jp": "/@0_mall/" + shop + "/"}
    prefix = prefixes.get(parts.netloc)
    if prefix and parts.path.startswith(prefix):
        relative = parts.path[len(prefix):]
        if relative.startswith(("cabinet/", "gold/")) and ".." not in relative:
            return relative
    return None


def same_image(source, destination):
    parts = urlsplit(source)
    segments = parts.path.strip("/").split("/")
    if len(segments) < 2:
        return False
    shop = segments[1] if segments[0] == "@0_mall" else segments[0]
    expected = image_path(source, shop)
    return bool(expected and image_path(destination, shop) == expected)


def image_loads(url):
    from PIL import Image
    with urlopen(url, timeout=15) as response:
        if not same_image(url, response.geturl()):
            return False
        raw = response.read(5_000_001)
    if len(raw) > 5_000_000:
        return False
    with Image.open(io.BytesIO(raw)) as img:
        if min(img.size) < 40 or max(img.size) > 6000:
            return False
        img.load()
        return True


def verify_renewal_image(url, shop):
    """Fail closed on missing, foreign, redirected, or invalid image bytes."""
    try:
        return bool(image_path(url, shop) and image_loads(url))
    except Exception:
        return False
