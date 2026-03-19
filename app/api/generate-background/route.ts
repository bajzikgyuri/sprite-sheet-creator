import { fal } from "@fal-ai/client";
import { NextRequest, NextResponse } from "next/server";
import { resolveStylePreset, STYLE_PRESETS, type StylePreset } from "@/app/lib/style-presets";
import { createRequestId, serverLogger } from "@/app/lib/server-logger";

// Configure fal client with API key from environment
fal.config({
  credentials: process.env.FAL_KEY,
});

const LAYER1_PROMPT = (characterPrompt: string, stylePreset: StylePreset) =>
  `Create the SKY/BACKDROP layer for a side-scrolling game parallax background.

This is for a character: "${characterPrompt}"

Create an environment that fits this character's world. This is the FURTHEST layer - only sky and very distant elements (distant mountains, clouds, horizon).

Style: ${STYLE_PRESETS[stylePreset].backgroundStyleInstruction}
This is a wide panoramic scene.`;

const LAYER2_PROMPT = (stylePreset: StylePreset) => `Create the MIDDLE layer of a 3-layer parallax background for a side-scrolling game.

I've sent you images of: 1) the character, 2) the background/sky layer already created.

Create the character's ICONIC/CANONICAL location from their story. Use their most recognizable setting - home village, famous landmarks, signature battlegrounds.
Examples: Naruto → Hidden Leaf Village with Hokage monument, Goku → World Tournament arena, Link → Hyrule castle.

Elements should fill the frame from middle down to bottom.

Style: ${STYLE_PRESETS[stylePreset].backgroundStyleInstruction}
IMPORTANT: Use a transparent background (checkerboard pattern) so this layer can overlay the others.`;

const LAYER3_PROMPT = (stylePreset: StylePreset) => `Create the FOREGROUND layer of a 3-layer parallax background for a side-scrolling game.

I've sent you images of: 1) the character, 2) the background/sky layer, 3) the middle layer.

Create the closest foreground elements (ground, grass, rocks, platforms - whatever fits the character's world) that complete the scene.

Style: ${STYLE_PRESETS[stylePreset].backgroundStyleInstruction}
IMPORTANT: Use a transparent background (checkerboard pattern) so this layer can overlay the others.`;

async function generateLayer(
  prompt: string,
  imageUrls: string[],
  aspectRatio: string = "21:9"
): Promise<{ url: string; width: number; height: number }> {
  const result = await fal.subscribe("fal-ai/nano-banana-2/edit", {
    input: {
      prompt,
      image_urls: imageUrls,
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
    throw new Error("No image generated");
  }

  return {
    url: data.images[0].url,
    width: data.images[0].width,
    height: data.images[0].height,
  };
}

async function removeBackground(
  imageUrl: string
): Promise<{ url: string; width: number; height: number }> {
  const result = await fal.subscribe("fal-ai/bria/background/remove", {
    input: {
      image_url: imageUrl,
    },
  });

  const data = result.data as {
    image: { url: string; width: number; height: number };
  };

  if (!data.image) {
    throw new Error("Background removal failed");
  }

  return {
    url: data.image.url,
    width: data.image.width,
    height: data.image.height,
  };
}

export async function POST(request: NextRequest) {
  const requestId = createRequestId();
  const startedAt = Date.now();
  try {
    serverLogger.info("generate-background request started", { requestId });
    const {
      characterImageUrl,
      characterPrompt,
      stylePreset,
      regenerateLayer,  // Optional: 1, 2, or 3 to regenerate only that layer
      existingLayers,   // Optional: { layer1Url, layer2Url, layer3Url } for single layer regen
    } = await request.json();
    const resolvedStylePreset = resolveStylePreset(stylePreset);

    if (!characterImageUrl || !characterPrompt) {
      serverLogger.warn("generate-background validation failed", {
        requestId,
        reason: "missing_character_image_or_prompt",
      });
      return NextResponse.json(
        { error: "Character image URL and prompt are required", requestId },
        { status: 400 }
      );
    }

    // Single layer regeneration
    if (regenerateLayer && existingLayers) {
      if (regenerateLayer === 1) {
        serverLogger.info("generate-background regenerating layer 1", { requestId });
        const layer1 = await generateLayer(
          LAYER1_PROMPT(characterPrompt, resolvedStylePreset),
          [characterImageUrl],
          "21:9"
        );
        return NextResponse.json({
          layer1Url: layer1.url,
          layer2Url: existingLayers.layer2Url,
          layer3Url: existingLayers.layer3Url,
          width: layer1.width,
          height: layer1.height,
          requestId,
        });
      } else if (regenerateLayer === 2) {
        serverLogger.info("generate-background regenerating layer 2", { requestId });
        const layer2Raw = await generateLayer(
          LAYER2_PROMPT(resolvedStylePreset),
          [characterImageUrl, existingLayers.layer1Url],
          "21:9"
        );
        serverLogger.info("generate-background removing background for layer 2", { requestId });
        const layer2 = await removeBackground(layer2Raw.url);
        return NextResponse.json({
          layer1Url: existingLayers.layer1Url,
          layer2Url: layer2.url,
          layer3Url: existingLayers.layer3Url,
          width: layer2.width,
          height: layer2.height,
          requestId,
        });
      } else if (regenerateLayer === 3) {
        serverLogger.info("generate-background regenerating layer 3", { requestId });
        const layer3Raw = await generateLayer(
          LAYER3_PROMPT(resolvedStylePreset),
          [characterImageUrl, existingLayers.layer1Url, existingLayers.layer2Url],
          "21:9"
        );
        serverLogger.info("generate-background removing background for layer 3", { requestId });
        const layer3 = await removeBackground(layer3Raw.url);
        return NextResponse.json({
          layer1Url: existingLayers.layer1Url,
          layer2Url: existingLayers.layer2Url,
          layer3Url: layer3.url,
          width: layer3.width,
          height: layer3.height,
          requestId,
        });
      }
    }

    // Generate all layers
    // Layer 1: Sky/Background (furthest)
    serverLogger.info("generate-background generating layer 1", { requestId });
    const layer1 = await generateLayer(
      LAYER1_PROMPT(characterPrompt, resolvedStylePreset),
      [characterImageUrl],
      "21:9"
    );

    // Layer 2: Midground - needs character + layer 1 as reference
    serverLogger.info("generate-background generating layer 2", { requestId });
    const layer2Raw = await generateLayer(
      LAYER2_PROMPT(resolvedStylePreset),
      [characterImageUrl, layer1.url],
      "21:9"
    );

    // Remove background from layer 2
    serverLogger.info("generate-background removing background from layer 2", { requestId });
    const layer2 = await removeBackground(layer2Raw.url);

    // Layer 3: Foreground - needs character + layer 1 + layer 2 as reference
    serverLogger.info("generate-background generating layer 3", { requestId });
    const layer3Raw = await generateLayer(
      LAYER3_PROMPT(resolvedStylePreset),
      [characterImageUrl, layer1.url, layer2.url],
      "21:9"
    );

    // Remove background from layer 3
    serverLogger.info("generate-background removing background from layer 3", { requestId });
    const layer3 = await removeBackground(layer3Raw.url);

    serverLogger.info("generate-background succeeded", {
      requestId,
      durationMs: Date.now() - startedAt,
      stylePreset: resolvedStylePreset,
    });
    return NextResponse.json({
      layer1Url: layer1.url,
      layer2Url: layer2.url,
      layer3Url: layer3.url,
      // Also return dimensions (they should all be the same)
      width: layer1.width,
      height: layer1.height,
      requestId,
    });
  } catch (error) {
    serverLogger.error(
      "generate-background request failed",
      serverLogger.errorContext(error, {
        requestId,
        durationMs: Date.now() - startedAt,
      })
    );
    return NextResponse.json(
      { error: "Failed to generate background layers", requestId },
      { status: 500 }
    );
  }
}
