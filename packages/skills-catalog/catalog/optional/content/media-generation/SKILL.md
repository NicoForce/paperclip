---
name: media-generation
description: Create or edit images and video. Use for generating pictures or clips, AI image edits, and crop, resize, cut or convert jobs.
key: paperclipai/optional/content/media-generation
recommendedForRoles:
  - engineer
  - designer
  - marketer
tags:
  - image
  - video
  - ffmpeg
  - generation
---

# Media generation

## Pick a route

1. Crop, resize, cut, join, convert, overlay text: use `ffmpeg` or ImageMagick (`magick`/`convert`). Free and deterministic. If missing, report it; do not claim the task is impossible.
2. Generate or AI-edit: use a connected media tool (MCP app such as Replicate or Hugging Face), a built-in image tool, or one of the APIs below.
3. No route available: say which credential or tool is missing.

Generation is billed. Make only what the task needs, and never print API keys.

## 9router or any OpenAI-compatible router (images)

Needs `NINEROUTER_URL` and `NINEROUTER_KEY`.

```bash
curl -fsS "$NINEROUTER_URL/v1/models/image" -H "Authorization: Bearer $NINEROUTER_KEY" | jq -r '.data[].id'
curl -fsS "$NINEROUTER_URL/v1/images/generations?response_format=binary" \
  -H "Authorization: Bearer $NINEROUTER_KEY" -H 'Content-Type: application/json' \
  -d '{"model":"<id from the list>","prompt":"..."}' -o out.png
```

## OpenRouter

Needs `OPENROUTER_API_KEY`.

In Pi with `codemode`, image models work directly: `models.getAvailableOfType("image")`, then `models.generateImages()`. Pass an image block in `input` to edit. Results are not saved to disk, so write the file yourself.

Video is asynchronous:

```bash
curl -fsS https://openrouter.ai/api/v1/videos/models | jq -r '.data[].id'
curl -fsS https://openrouter.ai/api/v1/videos -H "Authorization: Bearer $OPENROUTER_API_KEY" \
  -H 'Content-Type: application/json' -d '{"model":"<id>","prompt":"..."}'   # returns id
curl -fsS https://openrouter.ai/api/v1/videos/$JOB -H "Authorization: Bearer $OPENROUTER_API_KEY"   # poll until status is completed or failed
curl -fsSL https://openrouter.ai/api/v1/videos/$JOB/content -H "Authorization: Bearer $OPENROUTER_API_KEY" -o out.mp4
```

## Finish

Open the result (read the image, or `ffprobe` the video) before reporting it. Attach the file to the task as a deliverable.
