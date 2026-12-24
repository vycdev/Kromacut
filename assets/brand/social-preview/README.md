# GitHub Social Preview

`social-preview.png` is the 1280 × 640 image GitHub shows when someone shares a link to the
repository (issue #61). `social-preview.html` is its editable source.

- **Artwork:** the Kromacut logo and the Pizza Cat community print (`assets/community/pizza-cat-2d.jpg`,
  also shown in the landing page showcase). The layered sides and flying pixels are drawn on a
  canvas, so the picture says "image colors become physical layers."
- **Style:** Oxanium from `public/fonts`, and the landing page headline and gradient.
- **Safe area:** important content stays inside GitHub's 80 px margin (x 80–1200, y 80–560).

## Regenerate

```sh
npx playwright install chromium   # first time only
npm run build:social-preview
# also write a 400 × 200 copy to check how it reads in link previews:
npm run build:social-preview -- --small /tmp/social-preview-small.png
```

The script renders the HTML in Playwright Chromium. It fails if the PNG is over GitHub's 1 MB limit.

## Upload

GitHub does not read this file automatically. A repository admin uploads it once:

1. Open the repository on GitHub, then **Settings → General**.
2. Under **Social preview**, choose **Edit → Upload an image…**.
3. Select `assets/brand/social-preview/social-preview.png` and save.
