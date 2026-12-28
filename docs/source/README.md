# Source Images

`sign-sheet.png` is the original of the city's business signs. The game loads a lossless WebP of it, `src/world/sign-sheet.webp`, which is less than half the size.

After editing the PNG, convert it with Python and [Pillow](https://pypi.org/project/pillow/):

```sh
python -c "from PIL import Image; Image.open('docs/source/sign-sheet.png').save('src/world/sign-sheet.webp', lossless=True, exact=True, quality=100, method=6)"
```

New or moved designs also need their rectangle in `src/world/city-sign-sheet.js`. Run `npm run review:signs` to check them.
