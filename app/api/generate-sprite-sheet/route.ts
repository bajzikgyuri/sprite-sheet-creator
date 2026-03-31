import { fal } from "@fal-ai/client";
import { NextRequest, NextResponse } from "next/server";
import { resolveStylePreset, STYLE_PRESETS } from "@/app/lib/style-presets";
import { createRequestId, serverLogger } from "@/app/lib/server-logger";

// Configure fal client with API key from environment
fal.config({
  credentials: process.env.FAL_KEY,
});

type SpriteType = "walk" | "jump" | "attack" | "idle" | "cheer";

const SPRITE_MOTION_GUIDANCE: Record<SpriteType, string> = {
  walk: "A smooth looping walk cycle. Include contact, passing, and opposite stride phases.",
  jump: "A complete jump cycle. Include anticipation, takeoff/rise, apex, descent, and landing recovery.",
  attack:
    "A complete attack cycle that fits the character. Include wind-up, execution, peak impact, and recovery.",
  idle:
    "A subtle waiting cycle while the character holds a phone in hand, ready to make a call. Keep movement calm, minimal, and loopable.",
  cheer:
    "A phone-call cycle where the character is actively talking with a phone held to the ear. Include natural talking gestures and loopable conversational motion.",
};

const clampGridValue = (value: unknown, fallback: number) => {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(1, Math.min(8, Math.floor(parsed)));
};

const ALLOWED_ASPECT_RATIOS = new Set([
  "auto",
  "21:9",
  "16:9",
  "3:2",
  "4:3",
  "5:4",
  "1:1",
  "4:5",
  "3:4",
  "2:3",
  "9:16",
  "4:1",
  "1:4",
  "8:1",
  "1:8",
]);

const resolveAspectRatio = (gridCols: number, gridRows: number) => {
  const candidate = `${gridCols}:${gridRows}`;
  if (ALLOWED_ASPECT_RATIOS.has(candidate)) {
    return candidate;
  }
  return "auto";
};

const buildSpritePrompt = (
  spriteType: SpriteType,
  gridCols: number,
  gridRows: number,
  styleInstruction: string
) => {
  const frameCount = gridCols * gridRows;
  return `Create a ${frameCount}-frame ${spriteType} animation sprite sheet of this character.

Arrange all frames in a ${gridCols}x${gridRows} grid on a clean white background.
Frame order must be left-to-right, top-to-bottom.
Each frame should show a distinct progressive phase so the animation loops smoothly.

Motion guidance: ${SPRITE_MOTION_GUIDANCE[spriteType]}

Keep character identity and proportions consistent in every frame.
Visual style: ${styleInstruction}`;
};

export async function POST(request: NextRequest) {
  const requestId = createRequestId();
  const startedAt = Date.now();
  try {
    serverLogger.info("generate-sprite-sheet request started", { requestId });
    const { characterImageUrl, type = "walk", customPrompt, stylePreset, gridCols, gridRows } =
      await request.json();

    if (!characterImageUrl) {
      serverLogger.warn("generate-sprite-sheet validation failed", {
        requestId,
        reason: "missing_character_image_url",
      });
      return NextResponse.json(
        { error: "Character image URL is required", requestId },
        { status: 400 }
      );
    }

    const spriteType = (type as SpriteType) || "walk";
    const resolvedStylePreset = resolveStylePreset(stylePreset);
    const styleConfig = STYLE_PRESETS[resolvedStylePreset];
    const resolvedGridCols = clampGridValue(gridCols, 2);
    const resolvedGridRows = clampGridValue(gridRows, 2);
    const basePrompt =
      customPrompt ||
      buildSpritePrompt(
        spriteType,
        resolvedGridCols,
        resolvedGridRows,
        styleConfig.spriteStyleInstruction
      );
    const prompt =
      customPrompt && customPrompt.trim()
        ? `${customPrompt}\n\nRender as ${resolvedGridCols}x${resolvedGridRows} sheet (${resolvedGridCols * resolvedGridRows} frames), ordered left-to-right then top-to-bottom.\nVisual style: ${styleConfig.spriteStyleInstruction}`
        : basePrompt;
    const aspectRatio = resolveAspectRatio(resolvedGridCols, resolvedGridRows);

    const result = await fal.subscribe("fal-ai/nano-banana-2/edit", {
      input: {
        prompt,
        image_urls: [characterImageUrl],
        num_images: 1,
        aspect_ratio: aspectRatio,
        output_format: "png",
        resolution: "1K",
      },
    });

    const data = result.data as {
      images: Array<{ url: string; width: number; height: number }>;
    };

    if (!data.images || data.images.length === 0) {
      serverLogger.warn("generate-sprite-sheet returned no images", {
        requestId,
        durationMs: Date.now() - startedAt,
        spriteType,
      });
      return NextResponse.json(
        { error: "No sprite sheet generated", requestId },
        { status: 500 }
      );
    }

    serverLogger.info("generate-sprite-sheet succeeded", {
      requestId,
      durationMs: Date.now() - startedAt,
      spriteType,
      stylePreset: resolvedStylePreset,
      gridCols: resolvedGridCols,
      gridRows: resolvedGridRows,
      aspectRatio,
    });
    return NextResponse.json({
      imageUrl: data.images[0].url,
      width: data.images[0].width,
      height: data.images[0].height,
      type: spriteType,
      stylePreset: resolvedStylePreset,
      gridCols: resolvedGridCols,
      gridRows: resolvedGridRows,
      requestId,
    });
  } catch (error) {
    serverLogger.error(
      "generate-sprite-sheet request failed",
      serverLogger.errorContext(error, {
        requestId,
        durationMs: Date.now() - startedAt,
      })
    );
    return NextResponse.json(
      { error: "Failed to generate sprite sheet", requestId },
      { status: 500 }
    );
  }
}
