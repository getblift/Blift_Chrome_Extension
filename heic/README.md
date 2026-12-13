# HEIC decoder (iPhone photos)

`libheif-bundle.js` is libheif-js 1.23.7 (`libheif-wasm/libheif-bundle.js`), unmodified: libheif
compiled to WebAssembly, with the wasm inlined. Chrome can't decode HEIC/HEIF photos itself, so the
side panel loads this file only when someone picks a HEIC photo, converts it to JPEG on the device,
and uploads the JPEG. Nothing is fetched from the network.

License: LGPL-3.0 (see LICENSE). Source: https://github.com/catdad-experiments/libheif-js and
https://github.com/strukturag/libheif. To update or replace it, swap this file for another build
of the same package.
