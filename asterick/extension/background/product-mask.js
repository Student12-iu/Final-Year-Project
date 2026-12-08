/* Generate an alpha mask at display resolution. The browser keeps drawing the
   original photograph, including all its colour, texture and zoom metadata. */
function exteriorWhiteMask(pixels, width, height) {
    const count = width * height;
    const exterior = new Uint8Array(count);
    const queue = new Uint32Array(count);
    let end = 0;
    function visit(index) {
        if (exterior[index]) return;
        const i = index * 4;
        if (pixels[i + 3] > 8 && Math.min(pixels[i], pixels[i + 1], pixels[i + 2]) < 248) return;
        exterior[index] = 1;
        queue[end++] = index;
    }
    for (let x = 0; x < width; x++) {
        visit(x);
        visit(count - width + x);
    }
    for (let y = 1; y < height - 1; y++) {
        visit(y * width);
        visit(y * width + width - 1);
    }
    // Studio shots may touch a side, but most of the perimeter should be white.
    if (end < (width + height - 2) * 1.5) return false;
    for (let head = 0; head < end; head++) {
        const p = queue[head];
        const x = p % width;
        if (x > 0) visit(p - 1);
        if (x + 1 < width) visit(p + 1);
        if (p >= width) visit(p - width);
        if (p + width < count) visit(p + width);
    }
    if (end < count * 0.06 || end > count * 0.98) return false;
    for (let p = 0; p < count; p++) {
        const i = p * 4;
        let alpha = exterior[p] ? 0 : 255;
        // Soften the bright one-pixel rim left by JPEG antialiasing, only on
        // the exterior contour. Enclosed whites retain their original opacity.
        if (alpha && p >= width && p < count - width && p % width > 0 && p % width < width - 1) {
            const adjacent = exterior[p - 1] + exterior[p + 1] + exterior[p - width] + exterior[p + width];
            const light = Math.min(pixels[i], pixels[i + 1], pixels[i + 2]);
            if (adjacent && light > 215) alpha -= Math.min(3, adjacent) * (light - 215);
        }
        pixels[i] = pixels[i + 1] = pixels[i + 2] = 0;
        pixels[i + 3] = alpha;
    }
    return true;
}

async function productMask(url) {
    const source = new URL(url);
    if (source.protocol !== "https:" || source.port || source.username || source.password ||
        !/^(?:m\.media-amazon\.com|images(?:-[a-z]+)?\.(?:ssl-images-amazon|media-amazon)\.com)$/.test(source.hostname) ||
        !source.pathname.startsWith("/images/I/")) return null;
    const response = await fetch(source, { credentials: "omit", redirect: "error", signal: AbortSignal.timeout(10000) });
    if (!response.ok || !/^image\/(jpeg|png|webp|avif)\b/i.test(response.headers.get("Content-Type"))) return null;
    const blob = await response.blob();
    if (blob.size > 8 * 1024 * 1024) return null;
    const image = await createImageBitmap(blob);
    try {
        const scale = Math.min(1, 896 / Math.max(image.width, image.height));
        const width = Math.round(image.width * scale);
        const height = Math.round(image.height * scale);
        if (Math.min(width, height) < 16) return null;
        const canvas = new OffscreenCanvas(width, height);
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        ctx.drawImage(image, 0, 0, width, height);
        const frame = ctx.getImageData(0, 0, width, height);
        if (!exteriorWhiteMask(frame.data, width, height)) return null;
        ctx.putImageData(frame, 0, 0);
        const png = new Uint8Array(await (await canvas.convertToBlob()).arrayBuffer());
        let binary = "";
        for (let offset = 0; offset < png.length; offset += 8192) {
            binary += String.fromCharCode(...png.subarray(offset, offset + 8192));
        }
        return "data:image/png;base64," + btoa(binary);
    } finally {
        image.close();
    }
}
