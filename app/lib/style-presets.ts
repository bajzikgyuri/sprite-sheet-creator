export type StylePreset =
  | "pixel-art"
  | "preserve-original"
  | "hedgehog-match"
  | "soft-3d"
  | "cartoon"
  | "anime"
  | "realistic";

export interface StylePresetConfig {
  label: string;
  characterTextInstruction: string;
  characterImageInstruction: string;
  spriteStyleInstruction: string;
  backgroundStyleInstruction: string;
  sandboxImageSmoothing: boolean;
  attackScaleBoost: number;
}

export const DEFAULT_STYLE_PRESET: StylePreset = "pixel-art";

export const STYLE_PRESETS: Record<StylePreset, StylePresetConfig> = {
  "pixel-art": {
    label: "Pixel Art (Retro)",
    characterTextInstruction:
      "Generate a single character only, centered in the frame on a plain white background. The character should be rendered in detailed 32-bit pixel art style (like PlayStation 1 / SNES era games). Include proper shading, highlights, and anti-aliased edges for a polished look. The character should have well-defined features, expressive details, and rich colors. Show in a front-facing or 3/4 view pose, standing idle, suitable for sprite sheet animation.",
    characterImageInstruction:
      "Transform this character into detailed 32-bit pixel art style (like PlayStation 1 / SNES era games). IMPORTANT: Must be a FULL BODY shot showing the entire character from head to feet. Keep the character centered in the frame on a plain white background. Include proper shading, highlights, and anti-aliased edges for a polished look. The character should have well-defined features, expressive details, and rich colors. Show in a front-facing or 3/4 view pose, standing idle, suitable for sprite sheet animation. Maintain the character's key features, colors, and identity while converting to pixel art.",
    spriteStyleInstruction:
      "Use detailed 32-bit pixel art style with proper shading and highlights. Keep character design consistent across all frames. Character faces right.",
    backgroundStyleInstruction:
      "Pixel art, 32-bit retro game aesthetic, matching the character style.",
    sandboxImageSmoothing: false,
    attackScaleBoost: 1.35,
  },
  "preserve-original": {
    label: "Original Style (No Override)",
    characterTextInstruction:
      "Generate a single full-body character centered on a plain white background, preserving a natural consistent visual style suitable for sprite animation.",
    characterImageInstruction:
      "Keep the uploaded image's visual style exactly as-is. Do not apply any style transformation, redesign, or rendering change. Preserve original colors, line quality, textures, and shading.",
    spriteStyleInstruction:
      "Preserve the exact visual style of the reference image. Do not apply any style override. Keep the same rendering language, textures, colors, and shading in every frame. Character faces right.",
    backgroundStyleInstruction:
      "Match the same visual language as the character reference image without introducing a new style.",
    sandboxImageSmoothing: true,
    attackScaleBoost: 1,
  },
  "hedgehog-match": {
    label: "Hedgehog Match (Exact)",
    characterTextInstruction:
      "Generate a single full-body hedgehog mascot centered on a plain white background. Match this exact identity: cream/beige fluffy fur, brown spiky top quills, round dark eyes, friendly smile, short limbs, and a bright orange necktie with visible knot. Keep proportions and facial structure unchanged. No redesign, no costume changes, no style shift.",
    characterImageInstruction:
      "Keep the EXACT same character identity and visual style as the reference image. IMPORTANT: full body from head to feet, centered on plain white background. Preserve same face proportions, eye shape, fur colors, quill shape, and the exact orange tie shape and knot. No redesign, no style reinterpretation, no extra accessories.",
    spriteStyleInstruction:
      "Preserve the exact same visual style as the reference character. Keep face, fur, quills, and orange tie geometry consistent in every frame. No style drift, no redesign. Character faces right.",
    backgroundStyleInstruction:
      "Use a warm, polished storybook 3D illustration style that matches the hedgehog character exactly. Keep soft lighting and natural materials, without changing character identity.",
    sandboxImageSmoothing: true,
    attackScaleBoost: 1,
  },
  "soft-3d": {
    label: "Soft 3D (Cute)",
    characterTextInstruction:
      "Generate a single full-body character centered on a clean white background. Style: cute soft 3D illustration with plush detail, smooth lighting, and high readability for animation. Keep silhouette clear and consistent.",
    characterImageInstruction:
      "Convert this character into a cute soft 3D illustration style while preserving identity. IMPORTANT: Keep full body visible from head to feet, centered on a plain white background, with clean silhouette and consistent proportions for animation.",
    spriteStyleInstruction:
      "Render in cute soft 3D illustration style with smooth shading and clear silhouette. Keep character design consistent in all frames. Character faces right.",
    backgroundStyleInstruction:
      "Soft 3D illustrated game environment, clean depth layers, matching the character style.",
    sandboxImageSmoothing: true,
    attackScaleBoost: 1,
  },
  cartoon: {
    label: "Cartoon",
    characterTextInstruction:
      "Generate a single full-body character centered on a clean white background in vibrant cartoon style. Use bold shapes, clear silhouette, and expressive design suitable for sprite animation.",
    characterImageInstruction:
      "Convert this character into vibrant cartoon style while preserving identity. IMPORTANT: Keep full body visible from head to feet, centered on a plain white background, with clear silhouette for animation.",
    spriteStyleInstruction:
      "Use vibrant cartoon style, clean edges, and expressive poses. Keep character design consistent in all frames. Character faces right.",
    backgroundStyleInstruction:
      "Cartoon side-scroller environment with strong readable layers and matching color language.",
    sandboxImageSmoothing: true,
    attackScaleBoost: 1,
  },
  anime: {
    label: "Anime",
    characterTextInstruction:
      "Generate a single full-body anime-style character centered on a clean white background. Use clear line work, stylized proportions, and readable silhouette suited for animation frames.",
    characterImageInstruction:
      "Convert this character into polished anime style while preserving identity. IMPORTANT: Keep full body visible from head to feet, centered on a plain white background, and keep proportions stable for animation.",
    spriteStyleInstruction:
      "Use polished anime style with clean lines and controlled shading. Keep character design consistent in all frames. Character faces right.",
    backgroundStyleInstruction:
      "Anime-inspired side-scroller environment with layered depth and coherent color palette.",
    sandboxImageSmoothing: true,
    attackScaleBoost: 1,
  },
  realistic: {
    label: "Stylized Realistic",
    characterTextInstruction:
      "Generate a single full-body stylized realistic character centered on a clean white background. Keep proportions and silhouette clear, with grounded detail suitable for animation.",
    characterImageInstruction:
      "Convert this character into stylized realistic rendering while preserving identity. IMPORTANT: Keep full body visible from head to feet, centered on a plain white background, with stable proportions for animation.",
    spriteStyleInstruction:
      "Use stylized realistic rendering with consistent anatomy and lighting in all frames. Character faces right.",
    backgroundStyleInstruction:
      "Stylized realistic side-scroller environment with clear foreground, midground, and distant layers.",
    sandboxImageSmoothing: true,
    attackScaleBoost: 1,
  },
};

export function resolveStylePreset(value: unknown): StylePreset {
  if (typeof value === "string" && value in STYLE_PRESETS) {
    return value as StylePreset;
  }
  return DEFAULT_STYLE_PRESET;
}
