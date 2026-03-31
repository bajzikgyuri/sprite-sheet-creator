import { fal } from "@fal-ai/client";
import { NextRequest, NextResponse } from "next/server";
import { resolveStylePreset, STYLE_PRESETS } from "@/app/lib/style-presets";
import { createRequestId, serverLogger } from "@/app/lib/server-logger";

// Configure fal client with API key from environment
fal.config({
  credentials: process.env.FAL_KEY,
});

export async function POST(request: NextRequest) {
  const requestId = createRequestId();
  const startedAt = Date.now();
  try {
    serverLogger.info("generate-character request started", { requestId });
    const { prompt, imageUrl, stylePreset } = await request.json();
    const resolvedStylePreset = resolveStylePreset(stylePreset);
    const styleConfig = STYLE_PRESETS[resolvedStylePreset];
    const trimmedPrompt = typeof prompt === "string" ? prompt.trim() : "";
    const isOriginalStyle = resolvedStylePreset === "preserve-original";

    // Image-to-image mode: convert uploaded image to selected style
    if (imageUrl) {
      if (isOriginalStyle && !trimmedPrompt) {
        serverLogger.info("generate-character image mode passthrough", {
          requestId,
          durationMs: Date.now() - startedAt,
          stylePreset: resolvedStylePreset,
        });
        return NextResponse.json({
          imageUrl,
          stylePreset: resolvedStylePreset,
          requestId,
        });
      }

      const fullPrompt = trimmedPrompt
        ? `${trimmedPrompt}. ${styleConfig.characterImageInstruction}`
        : styleConfig.characterImageInstruction;

      const result = await fal.subscribe("fal-ai/nano-banana-2/edit", {
        input: {
          prompt: fullPrompt,
          image_urls: [imageUrl],
          num_images: 1,
          aspect_ratio: "1:1",
          output_format: "png",
          resolution: "1K",
        },
      });

      const data = result.data as {
        images: Array<{ url: string; width: number; height: number }>;
      };

      if (!data.images || data.images.length === 0) {
        serverLogger.warn("generate-character image mode returned no images", {
          requestId,
          durationMs: Date.now() - startedAt,
        });
        return NextResponse.json(
          { error: "No image generated", requestId },
          { status: 500 }
        );
      }

      serverLogger.info("generate-character image mode succeeded", {
        requestId,
        durationMs: Date.now() - startedAt,
        stylePreset: resolvedStylePreset,
      });
      return NextResponse.json({
        imageUrl: data.images[0].url,
        width: data.images[0].width,
        height: data.images[0].height,
        requestId,
      });
    }

    // Text-to-image mode: generate from prompt
    if (!trimmedPrompt) {
      serverLogger.warn("generate-character validation failed", {
        requestId,
        reason: "missing_prompt_or_image",
      });
      return NextResponse.json(
        { error: "Prompt or image URL is required", requestId },
        { status: 400 }
      );
    }

    const fullPrompt = `${trimmedPrompt}. ${styleConfig.characterTextInstruction}`;

    const result = await fal.subscribe("fal-ai/nano-banana-2", {
      input: {
        prompt: fullPrompt,
        num_images: 1,
        aspect_ratio: "1:1",
        output_format: "png",
        resolution: "1K",
      },
    });

    const data = result.data as {
      images: Array<{ url: string; width: number; height: number }>;
    };

    if (!data.images || data.images.length === 0) {
      serverLogger.warn("generate-character text mode returned no images", {
        requestId,
        durationMs: Date.now() - startedAt,
      });
      return NextResponse.json(
        { error: "No image generated", requestId },
        { status: 500 }
      );
    }

    serverLogger.info("generate-character text mode succeeded", {
      requestId,
      durationMs: Date.now() - startedAt,
      stylePreset: resolvedStylePreset,
    });
    return NextResponse.json({
      imageUrl: data.images[0].url,
      width: data.images[0].width,
      height: data.images[0].height,
      stylePreset: resolvedStylePreset,
      requestId,
    });
  } catch (error: unknown) {
    serverLogger.error(
      "generate-character request failed",
      serverLogger.errorContext(error, {
        requestId,
        durationMs: Date.now() - startedAt,
        falErrorBody:
          error && typeof error === "object" && "body" in error
            ? (error as { body?: unknown }).body
            : undefined,
      })
    );
    return NextResponse.json(
      { error: "Failed to generate character", requestId },
      { status: 500 }
    );
  }
}
