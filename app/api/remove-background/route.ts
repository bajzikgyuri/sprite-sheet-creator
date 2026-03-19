import { fal } from "@fal-ai/client";
import { NextRequest, NextResponse } from "next/server";
import { createRequestId, serverLogger } from "@/app/lib/server-logger";

// Configure fal client with API key from environment
fal.config({
  credentials: process.env.FAL_KEY,
});

export async function POST(request: NextRequest) {
  const requestId = createRequestId();
  const startedAt = Date.now();
  try {
    serverLogger.info("remove-background request started", { requestId });
    const { imageUrl } = await request.json();

    if (!imageUrl) {
      serverLogger.warn("remove-background validation failed", {
        requestId,
        reason: "missing_image_url",
      });
      return NextResponse.json(
        { error: "Image URL is required", requestId },
        { status: 400 }
      );
    }

    const result = await fal.subscribe("fal-ai/bria/background/remove", {
      input: {
        image_url: imageUrl,
      },
    });

    const data = result.data as {
      image: { url: string; width: number; height: number };
    };

    if (!data.image) {
      serverLogger.warn("remove-background returned empty image", {
        requestId,
        durationMs: Date.now() - startedAt,
      });
      return NextResponse.json(
        { error: "Background removal failed", requestId },
        { status: 500 }
      );
    }

    serverLogger.info("remove-background succeeded", {
      requestId,
      durationMs: Date.now() - startedAt,
    });
    return NextResponse.json({
      imageUrl: data.image.url,
      width: data.image.width,
      height: data.image.height,
      requestId,
    });
  } catch (error) {
    serverLogger.error(
      "remove-background request failed",
      serverLogger.errorContext(error, {
        requestId,
        durationMs: Date.now() - startedAt,
      })
    );
    return NextResponse.json(
      { error: "Failed to remove background", requestId },
      { status: 500 }
    );
  }
}
