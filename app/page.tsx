"use client";

import { useState, useRef, useEffect, useCallback, lazy, Suspense } from "react";
import JSZip from "jszip";
import { GIFEncoder, quantize, applyPalette } from "gifenc";
import {
  DEFAULT_STYLE_PRESET,
  STYLE_PRESETS,
  type StylePreset,
} from "@/app/lib/style-presets";

// Dynamically import PixiSandbox to avoid SSR issues
const PixiSandbox = lazy(() => import("./components/PixiSandbox"));

// Fal Logo SVG component
const FalLogo = ({ className = "", size = 32 }: { className?: string; size?: number }) => (
  <svg 
    viewBox="0 0 624 624" 
    fill="currentColor" 
    xmlns="http://www.w3.org/2000/svg"
    width={size}
    height={size}
    className={className}
  >
    <path fillRule="evenodd" clipRule="evenodd" d="M402.365 0C413.17 0.000231771 421.824 8.79229 422.858 19.5596C432.087 115.528 508.461 191.904 604.442 201.124C615.198 202.161 624 210.821 624 221.638V402.362C624 413.179 615.198 421.839 604.442 422.876C508.461 432.096 432.087 508.472 422.858 604.44C421.824 615.208 413.17 624 402.365 624H221.635C210.83 624 202.176 615.208 201.142 604.44C191.913 508.472 115.538 432.096 19.5576 422.876C8.80183 421.839 0 413.179 0 402.362V221.638C0 210.821 8.80183 202.161 19.5576 201.124C115.538 191.904 191.913 115.528 201.142 19.5596C202.176 8.79215 210.83 0 221.635 0H402.365ZM312 124C208.17 124 124 208.17 124 312C124 415.83 208.17 500 312 500C415.83 500 500 415.83 500 312C500 208.17 415.83 124 312 124Z"/>
  </svg>
);

// Fal Spinner component
const FalSpinner = ({ size = 48 }: { size?: number }) => (
  <FalLogo className="fal-spinner" size={size} />
);

type Step = 1 | 2 | 3 | 4 | 5 | 6;
type SpriteKind = "walk" | "jump" | "attack" | "idle" | "cheer";

const SPRITE_KINDS: SpriteKind[] = ["walk", "jump", "attack", "idle", "cheer"];
const SPRITE_LABELS: Record<SpriteKind, string> = {
  walk: "Walk",
  jump: "Jump",
  attack: "Attack",
  idle: "Phone Wait",
  cheer: "Phone Call",
};

interface BoundingBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface Frame {
  dataUrl: string;
  x: number;
  y: number;
  width: number;
  height: number;
  // Bounding box of actual content (non-transparent pixels) within this frame
  contentBounds: BoundingBox;
}

// Get bounding box of non-transparent pixels in image data
function getContentBounds(ctx: CanvasRenderingContext2D, width: number, height: number): BoundingBox {
  const imageData = ctx.getImageData(0, 0, width, height);
  const data = imageData.data;
  
  let minX = width;
  let minY = height;
  let maxX = 0;
  let maxY = 0;
  
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const alpha = data[(y * width + x) * 4 + 3];
      if (alpha > 10) { // Threshold for "visible" pixel
        minX = Math.min(minX, x);
        minY = Math.min(minY, y);
        maxX = Math.max(maxX, x);
        maxY = Math.max(maxY, y);
      }
    }
  }
  
  // If no content found, return full frame
  if (minX > maxX || minY > maxY) {
    return { x: 0, y: 0, width, height };
  }
  
  return {
    x: minX,
    y: minY,
    width: maxX - minX + 1,
    height: maxY - minY + 1,
  };
}

export default function Home() {
  const stylePresetEntries = Object.entries(STYLE_PRESETS) as Array<
    [StylePreset, (typeof STYLE_PRESETS)[StylePreset]]
  >;

  // Step management
  const [currentStep, setCurrentStep] = useState<Step>(1);
  const [completedSteps, setCompletedSteps] = useState<Set<number>>(new Set());

  // Step 1: Character generation
  const [characterInputMode, setCharacterInputMode] = useState<"text" | "image">("text");
  const [stylePreset, setStylePreset] = useState<StylePreset>(DEFAULT_STYLE_PRESET);
  const [characterPrompt, setCharacterPrompt] = useState("");
  const [inputImageUrl, setInputImageUrl] = useState("");
  const [characterImageUrl, setCharacterImageUrl] = useState<string | null>(null);
  const [isGeneratingCharacter, setIsGeneratingCharacter] = useState(false);
  const [spriteGridCols, setSpriteGridCols] = useState(2);
  const [spriteGridRows, setSpriteGridRows] = useState(2);
  const [selectedSpriteTypes, setSelectedSpriteTypes] = useState<SpriteKind[]>(SPRITE_KINDS);

  // Step 2: Sprite sheet generation (walk + jump + attack + idle + cheer)
  const [walkSpriteSheetUrl, setWalkSpriteSheetUrl] = useState<string | null>(null);
  const [jumpSpriteSheetUrl, setJumpSpriteSheetUrl] = useState<string | null>(null);
  const [attackSpriteSheetUrl, setAttackSpriteSheetUrl] = useState<string | null>(null);
  const [idleSpriteSheetUrl, setIdleSpriteSheetUrl] = useState<string | null>(null);
  const [cheerSpriteSheetUrl, setCheerSpriteSheetUrl] = useState<string | null>(null);
  const [isGeneratingSpriteSheet, setIsGeneratingSpriteSheet] = useState(false);

  // Step 3: Background removal (walk + jump + attack + idle + cheer)
  const [walkBgRemovedUrl, setWalkBgRemovedUrl] = useState<string | null>(null);
  const [jumpBgRemovedUrl, setJumpBgRemovedUrl] = useState<string | null>(null);
  const [attackBgRemovedUrl, setAttackBgRemovedUrl] = useState<string | null>(null);
  const [idleBgRemovedUrl, setIdleBgRemovedUrl] = useState<string | null>(null);
  const [cheerBgRemovedUrl, setCheerBgRemovedUrl] = useState<string | null>(null);
  const [isRemovingBg, setIsRemovingBg] = useState(false);

  // Step 4: Frame extraction (grid-based) - walk
  const [walkGridCols, setWalkGridCols] = useState(2);
  const [walkGridRows, setWalkGridRows] = useState(2);
  const [walkVerticalDividers, setWalkVerticalDividers] = useState<number[]>([]);
  const [walkHorizontalDividers, setWalkHorizontalDividers] = useState<number[]>([]);
  const [walkExtractedFrames, setWalkExtractedFrames] = useState<Frame[]>([]);
  const [walkSpriteSheetDimensions, setWalkSpriteSheetDimensions] = useState({ width: 0, height: 0 });
  const walkSpriteSheetRef = useRef<HTMLImageElement>(null);

  // Step 4: Frame extraction (grid-based) - jump
  const [jumpGridCols, setJumpGridCols] = useState(2);
  const [jumpGridRows, setJumpGridRows] = useState(2);
  const [jumpVerticalDividers, setJumpVerticalDividers] = useState<number[]>([]);
  const [jumpHorizontalDividers, setJumpHorizontalDividers] = useState<number[]>([]);
  const [jumpExtractedFrames, setJumpExtractedFrames] = useState<Frame[]>([]);
  const [jumpSpriteSheetDimensions, setJumpSpriteSheetDimensions] = useState({ width: 0, height: 0 });
  const jumpSpriteSheetRef = useRef<HTMLImageElement>(null);

  // Step 4: Frame extraction (grid-based) - attack
  const [attackGridCols, setAttackGridCols] = useState(2);
  const [attackGridRows, setAttackGridRows] = useState(2);
  const [attackVerticalDividers, setAttackVerticalDividers] = useState<number[]>([]);
  const [attackHorizontalDividers, setAttackHorizontalDividers] = useState<number[]>([]);
  const [attackExtractedFrames, setAttackExtractedFrames] = useState<Frame[]>([]);
  const [attackSpriteSheetDimensions, setAttackSpriteSheetDimensions] = useState({ width: 0, height: 0 });
  const attackSpriteSheetRef = useRef<HTMLImageElement>(null);

  // Step 4: Frame extraction (grid-based) - idle
  const [idleGridCols, setIdleGridCols] = useState(2);
  const [idleGridRows, setIdleGridRows] = useState(2);
  const [idleVerticalDividers, setIdleVerticalDividers] = useState<number[]>([]);
  const [idleHorizontalDividers, setIdleHorizontalDividers] = useState<number[]>([]);
  const [idleExtractedFrames, setIdleExtractedFrames] = useState<Frame[]>([]);
  const [idleSpriteSheetDimensions, setIdleSpriteSheetDimensions] = useState({ width: 0, height: 0 });
  const idleSpriteSheetRef = useRef<HTMLImageElement>(null);

  // Step 4: Frame extraction (grid-based) - cheer
  const [cheerGridCols, setCheerGridCols] = useState(2);
  const [cheerGridRows, setCheerGridRows] = useState(2);
  const [cheerVerticalDividers, setCheerVerticalDividers] = useState<number[]>([]);
  const [cheerHorizontalDividers, setCheerHorizontalDividers] = useState<number[]>([]);
  const [cheerExtractedFrames, setCheerExtractedFrames] = useState<Frame[]>([]);
  const [cheerSpriteSheetDimensions, setCheerSpriteSheetDimensions] = useState({ width: 0, height: 0 });
  const cheerSpriteSheetRef = useRef<HTMLImageElement>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  
  // Which sprite sheet is being edited
  const [activeSheet, setActiveSheet] = useState<"walk" | "jump" | "attack" | "idle" | "cheer">("walk");

  // Step 5: Animation preview
  const [currentFrameIndex, setCurrentFrameIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [fps, setFps] = useState(8);
  const [direction, setDirection] = useState<"right" | "left">("right");
  const canvasRef = useRef<HTMLCanvasElement>(null);

  // Step 6: Sandbox
  const [backgroundMode, setBackgroundMode] = useState<"default" | "custom">("default");
  const [customBackgroundLayers, setCustomBackgroundLayers] = useState<{
    layer1Url: string | null;
    layer2Url: string | null;
    layer3Url: string | null;
  }>({ layer1Url: null, layer2Url: null, layer3Url: null });
  const [isGeneratingBackground, setIsGeneratingBackground] = useState(false);

  // Error handling
  const [error, setError] = useState<string | null>(null);
  const [isExportingZip, setIsExportingZip] = useState(false);
  const [isImportingZip, setIsImportingZip] = useState(false);

  // Initialize walk divider positions when grid changes
  useEffect(() => {
    if (walkSpriteSheetDimensions.width > 0) {
      const vPositions: number[] = [];
      for (let i = 1; i < walkGridCols; i++) {
        vPositions.push((i / walkGridCols) * 100);
      }
      setWalkVerticalDividers(vPositions);

      const hPositions: number[] = [];
      for (let i = 1; i < walkGridRows; i++) {
        hPositions.push((i / walkGridRows) * 100);
      }
      setWalkHorizontalDividers(hPositions);
    }
  }, [walkGridCols, walkGridRows, walkSpriteSheetDimensions.width]);

  // Initialize jump divider positions when grid changes
  useEffect(() => {
    if (jumpSpriteSheetDimensions.width > 0) {
      const vPositions: number[] = [];
      for (let i = 1; i < jumpGridCols; i++) {
        vPositions.push((i / jumpGridCols) * 100);
      }
      setJumpVerticalDividers(vPositions);

      const hPositions: number[] = [];
      for (let i = 1; i < jumpGridRows; i++) {
        hPositions.push((i / jumpGridRows) * 100);
      }
      setJumpHorizontalDividers(hPositions);
    }
  }, [jumpGridCols, jumpGridRows, jumpSpriteSheetDimensions.width]);

  // Initialize attack divider positions when grid changes
  useEffect(() => {
    if (attackSpriteSheetDimensions.width > 0) {
      const vPositions: number[] = [];
      for (let i = 1; i < attackGridCols; i++) {
        vPositions.push((i / attackGridCols) * 100);
      }
      setAttackVerticalDividers(vPositions);

      const hPositions: number[] = [];
      for (let i = 1; i < attackGridRows; i++) {
        hPositions.push((i / attackGridRows) * 100);
      }
      setAttackHorizontalDividers(hPositions);
    }
  }, [attackGridCols, attackGridRows, attackSpriteSheetDimensions.width]);

  // Initialize idle divider positions when grid changes
  useEffect(() => {
    if (idleSpriteSheetDimensions.width > 0) {
      const vPositions: number[] = [];
      for (let i = 1; i < idleGridCols; i++) {
        vPositions.push((i / idleGridCols) * 100);
      }
      setIdleVerticalDividers(vPositions);

      const hPositions: number[] = [];
      for (let i = 1; i < idleGridRows; i++) {
        hPositions.push((i / idleGridRows) * 100);
      }
      setIdleHorizontalDividers(hPositions);
    }
  }, [idleGridCols, idleGridRows, idleSpriteSheetDimensions.width]);

  // Initialize cheer divider positions when grid changes
  useEffect(() => {
    if (cheerSpriteSheetDimensions.width > 0) {
      const vPositions: number[] = [];
      for (let i = 1; i < cheerGridCols; i++) {
        vPositions.push((i / cheerGridCols) * 100);
      }
      setCheerVerticalDividers(vPositions);

      const hPositions: number[] = [];
      for (let i = 1; i < cheerGridRows; i++) {
        hPositions.push((i / cheerGridRows) * 100);
      }
      setCheerHorizontalDividers(hPositions);
    }
  }, [cheerGridCols, cheerGridRows, cheerSpriteSheetDimensions.width]);

  // Extract walk frames when divider positions change
  useEffect(() => {
    if (walkBgRemovedUrl && walkSpriteSheetDimensions.width > 0) {
      extractWalkFrames();
    }
  }, [walkBgRemovedUrl, walkVerticalDividers, walkHorizontalDividers, walkSpriteSheetDimensions]);

  // Extract jump frames when divider positions change
  useEffect(() => {
    if (jumpBgRemovedUrl && jumpSpriteSheetDimensions.width > 0) {
      extractJumpFrames();
    }
  }, [jumpBgRemovedUrl, jumpVerticalDividers, jumpHorizontalDividers, jumpSpriteSheetDimensions]);

  // Extract attack frames when divider positions change
  useEffect(() => {
    if (attackBgRemovedUrl && attackSpriteSheetDimensions.width > 0) {
      extractAttackFrames();
    }
  }, [attackBgRemovedUrl, attackVerticalDividers, attackHorizontalDividers, attackSpriteSheetDimensions]);

  // Extract idle frames when divider positions change
  useEffect(() => {
    if (idleBgRemovedUrl && idleSpriteSheetDimensions.width > 0) {
      extractIdleFrames();
    }
  }, [idleBgRemovedUrl, idleVerticalDividers, idleHorizontalDividers, idleSpriteSheetDimensions]);

  // Extract cheer frames when divider positions change
  useEffect(() => {
    if (cheerBgRemovedUrl && cheerSpriteSheetDimensions.width > 0) {
      extractCheerFrames();
    }
  }, [cheerBgRemovedUrl, cheerVerticalDividers, cheerHorizontalDividers, cheerSpriteSheetDimensions]);

  // Animation loop (uses walk frames for preview)
  useEffect(() => {
    if (!isPlaying || walkExtractedFrames.length === 0) return;

    const interval = setInterval(() => {
      setCurrentFrameIndex((prev) => (prev + 1) % walkExtractedFrames.length);
    }, 1000 / fps);

    return () => clearInterval(interval);
  }, [isPlaying, fps, walkExtractedFrames.length]);

  // Draw current frame on canvas (uses walk frames for preview)
  useEffect(() => {
    if (walkExtractedFrames.length === 0 || !canvasRef.current) return;

    const canvas = canvasRef.current;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const frame = walkExtractedFrames[currentFrameIndex];
    if (!frame) return;

    const img = new Image();
    img.onload = () => {
      canvas.width = img.width;
      canvas.height = img.height;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      
      if (direction === "left") {
        ctx.save();
        ctx.scale(-1, 1);
        ctx.drawImage(img, -canvas.width, 0);
        ctx.restore();
      } else {
        ctx.drawImage(img, 0, 0);
      }
    };
    img.src = frame.dataUrl;
  }, [currentFrameIndex, walkExtractedFrames, direction]);

  // Keyboard controls for Step 5
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (currentStep !== 5) return;

      if (e.key === "d" || e.key === "D" || e.key === "ArrowRight") {
        setDirection("right");
        if (!isPlaying) setIsPlaying(true);
      } else if (e.key === "a" || e.key === "A" || e.key === "ArrowLeft") {
        setDirection("left");
        if (!isPlaying) setIsPlaying(true);
      } else if (e.key === " ") {
        e.preventDefault();
        setIsPlaying(false);
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (currentStep !== 5) return;

      if (
        e.key === "d" ||
        e.key === "D" ||
        e.key === "ArrowRight" ||
        e.key === "a" ||
        e.key === "A" ||
        e.key === "ArrowLeft"
      ) {
        setIsPlaying(false);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);

    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
    };
  }, [currentStep, isPlaying]);

  // Sandbox keyboard controls and game loop are now handled inside PixiSandbox component

  const markCompletedSteps = (...steps: number[]) => {
    setCompletedSteps((prev) => {
      const next = new Set(prev);
      steps.forEach((step) => next.add(step));
      return next;
    });
  };

  const currentStyle = STYLE_PRESETS[stylePreset];
  const step1ReferenceImageUrl =
    characterImageUrl || (characterInputMode === "image" ? inputImageUrl : null);

  const getSpriteGenerationReferenceImageUrl = () =>
    characterImageUrl ||
    inputImageUrl ||
    walkBgRemovedUrl ||
    walkSpriteSheetUrl ||
    jumpBgRemovedUrl ||
    jumpSpriteSheetUrl ||
    attackBgRemovedUrl ||
    attackSpriteSheetUrl ||
    idleBgRemovedUrl ||
    idleSpriteSheetUrl ||
    cheerBgRemovedUrl ||
    cheerSpriteSheetUrl ||
    null;
  const selectedSpriteSet = new Set(selectedSpriteTypes);
  const selectedSpriteLabelList = selectedSpriteTypes.map((type) => SPRITE_LABELS[type]).join(", ");
  const spriteSheetUrlsByType: Record<SpriteKind, string | null> = {
    walk: walkSpriteSheetUrl,
    jump: jumpSpriteSheetUrl,
    attack: attackSpriteSheetUrl,
    idle: idleSpriteSheetUrl,
    cheer: cheerSpriteSheetUrl,
  };
  const bgRemovedUrlsByType: Record<SpriteKind, string | null> = {
    walk: walkBgRemovedUrl,
    jump: jumpBgRemovedUrl,
    attack: attackBgRemovedUrl,
    idle: idleBgRemovedUrl,
    cheer: cheerBgRemovedUrl,
  };
  const extractedFramesByType: Record<SpriteKind, Frame[]> = {
    walk: walkExtractedFrames,
    jump: jumpExtractedFrames,
    attack: attackExtractedFrames,
    idle: idleExtractedFrames,
    cheer: cheerExtractedFrames,
  };
  const hasAllSelectedSpriteSheets = selectedSpriteTypes.every(
    (type) => Boolean(spriteSheetUrlsByType[type])
  );
  const hasAllSelectedBgRemovedSheets = selectedSpriteTypes.every(
    (type) => Boolean(bgRemovedUrlsByType[type])
  );
  const hasAllSelectedExtractedFrames = selectedSpriteTypes.every(
    (type) => extractedFramesByType[type].length > 0
  );

  const toggleSpriteSelection = (type: SpriteKind) => {
    setSelectedSpriteTypes((prev) => {
      const nextSet = new Set(prev);
      if (nextSet.has(type)) {
        if (nextSet.size === 1) return prev;
        nextSet.delete(type);
      } else {
        nextSet.add(type);
      }
      return SPRITE_KINDS.filter((kind) => nextSet.has(kind));
    });
  };

  useEffect(() => {
    if (selectedSpriteTypes.length === 0) return;
    if (!selectedSpriteTypes.includes(activeSheet)) {
      setActiveSheet(selectedSpriteTypes[0]);
    }
  }, [activeSheet, selectedSpriteTypes]);

  // API calls
  const generateCharacter = async () => {
    // Validate based on input mode
    if (characterInputMode === "text" && !characterPrompt.trim()) {
      setError("Please enter a prompt");
      return;
    }
    if (characterInputMode === "image" && !inputImageUrl.trim()) {
      setError("Please enter an image URL");
      return;
    }

    setError(null);
    setIsGeneratingCharacter(true);

    try {
      const requestBody = characterInputMode === "image"
        ? {
            imageUrl: inputImageUrl,
            prompt: characterPrompt || undefined,
            stylePreset,
          }
        : { prompt: characterPrompt, stylePreset };

      const response = await fetch("/api/generate-character", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(requestBody),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Failed to generate character");
      }

      setCharacterImageUrl(data.imageUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to generate character");
    } finally {
      setIsGeneratingCharacter(false);
    }
  };

  const generateSpriteSheet = async () => {
    if (selectedSpriteTypes.length === 0) {
      setError("Select at least one sprite sheet type.");
      return;
    }

    const referenceImageUrl = getSpriteGenerationReferenceImageUrl();
    if (!referenceImageUrl) {
      setError("No reference image is available for sprite generation.");
      return;
    }

    if (!characterImageUrl) {
      setCharacterImageUrl(referenceImageUrl);
    }

    setError(null);
    setIsGeneratingSpriteSheet(true);

    try {
      const generatedSheets = await Promise.all(
        selectedSpriteTypes.map(async (type) => {
          const response = await fetch("/api/generate-sprite-sheet", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              characterImageUrl: referenceImageUrl,
              type,
              stylePreset,
              gridCols: spriteGridCols,
              gridRows: spriteGridRows,
            }),
          });

          const data = await response.json();
          if (!response.ok) {
            throw new Error(data.error || `Failed to generate ${SPRITE_LABELS[type]} sprite sheet`);
          }
          return { type, imageUrl: data.imageUrl as string };
        })
      );

      for (const sheet of generatedSheets) {
        if (sheet.type === "walk") {
          setWalkSpriteSheetUrl(sheet.imageUrl);
        } else if (sheet.type === "jump") {
          setJumpSpriteSheetUrl(sheet.imageUrl);
        } else if (sheet.type === "attack") {
          setAttackSpriteSheetUrl(sheet.imageUrl);
        } else if (sheet.type === "idle") {
          setIdleSpriteSheetUrl(sheet.imageUrl);
        } else if (sheet.type === "cheer") {
          setCheerSpriteSheetUrl(sheet.imageUrl);
        }
      }

      setWalkGridCols(spriteGridCols);
      setWalkGridRows(spriteGridRows);
      setJumpGridCols(spriteGridCols);
      setJumpGridRows(spriteGridRows);
      setAttackGridCols(spriteGridCols);
      setAttackGridRows(spriteGridRows);
      setIdleGridCols(spriteGridCols);
      setIdleGridRows(spriteGridRows);
      setCheerGridCols(spriteGridCols);
      setCheerGridRows(spriteGridRows);
      markCompletedSteps(1);
      setCurrentStep(2);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to generate selected sprite sheets");
    } finally {
      setIsGeneratingSpriteSheet(false);
    }
  };

  const [regeneratingSpriteSheet, setRegeneratingSpriteSheet] = useState<SpriteKind | null>(null);

  const applySingleBgRemovalResult = (
    type: SpriteKind,
    data: { imageUrl: string; width: number; height: number }
  ) => {
    if (type === "walk") {
      setWalkBgRemovedUrl(data.imageUrl);
      setWalkSpriteSheetDimensions({ width: data.width, height: data.height });
    } else if (type === "jump") {
      setJumpBgRemovedUrl(data.imageUrl);
      setJumpSpriteSheetDimensions({ width: data.width, height: data.height });
    } else if (type === "attack") {
      setAttackBgRemovedUrl(data.imageUrl);
      setAttackSpriteSheetDimensions({ width: data.width, height: data.height });
    } else if (type === "idle") {
      setIdleBgRemovedUrl(data.imageUrl);
      setIdleSpriteSheetDimensions({ width: data.width, height: data.height });
    } else if (type === "cheer") {
      setCheerBgRemovedUrl(data.imageUrl);
      setCheerSpriteSheetDimensions({ width: data.width, height: data.height });
    }
  };

  const regenerateSpriteSheet = async (type: SpriteKind) => {
    if (!selectedSpriteSet.has(type)) {
      setError(`${SPRITE_LABELS[type]} is not selected for generation.`);
      return;
    }

    const referenceImageUrl = getSpriteGenerationReferenceImageUrl();
    if (!referenceImageUrl) {
      setError("No reference image is available to regenerate this sprite.");
      return;
    }

    setError(null);
    setRegeneratingSpriteSheet(type);

    try {
      const response = await fetch("/api/generate-sprite-sheet", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          characterImageUrl: referenceImageUrl,
          type,
          stylePreset,
          gridCols: spriteGridCols,
          gridRows: spriteGridRows,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || `Failed to generate ${SPRITE_LABELS[type]} sprite sheet`);
      }

      const regeneratedSheetUrl = data.imageUrl as string;

      if (type === "walk") {
        setWalkSpriteSheetUrl(regeneratedSheetUrl);
      } else if (type === "jump") {
        setJumpSpriteSheetUrl(regeneratedSheetUrl);
      } else if (type === "attack") {
        setAttackSpriteSheetUrl(regeneratedSheetUrl);
      } else if (type === "idle") {
        setIdleSpriteSheetUrl(regeneratedSheetUrl);
      } else if (type === "cheer") {
        setCheerSpriteSheetUrl(regeneratedSheetUrl);
      }

      // Keep other animations intact: only remove background for the regenerated sheet.
      const bgResponse = await fetch("/api/remove-background", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ imageUrl: regeneratedSheetUrl }),
      });
      const bgData = await bgResponse.json();

      if (!bgResponse.ok) {
        throw new Error(bgData.error || `Failed to remove ${SPRITE_LABELS[type]} background`);
      }

      applySingleBgRemovalResult(type, bgData);
    } catch (err) {
      setError(err instanceof Error ? err.message : `Failed to regenerate ${type} sprite sheet`);
    } finally {
      setRegeneratingSpriteSheet(null);
    }
  };

  const removeBackground = async () => {
    if (selectedSpriteTypes.length === 0) {
      setError("Select at least one sprite sheet type.");
      return;
    }

    const missingSprite = selectedSpriteTypes.find((type) => !spriteSheetUrlsByType[type]);
    if (missingSprite) {
      setError(`Missing generated sprite sheet: ${SPRITE_LABELS[missingSprite]}.`);
      return;
    }

    setError(null);
    setIsRemovingBg(true);

    try {
      const bgRemovedSheets = await Promise.all(
        selectedSpriteTypes.map(async (type) => {
          const imageUrl = spriteSheetUrlsByType[type];
          if (!imageUrl) {
            throw new Error(`Missing generated sprite sheet: ${SPRITE_LABELS[type]}.`);
          }

          const response = await fetch("/api/remove-background", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ imageUrl }),
          });
          const data = await response.json();

          if (!response.ok) {
            throw new Error(data.error || `Failed to remove ${SPRITE_LABELS[type]} background`);
          }

          return {
            type,
            data: data as { imageUrl: string; width: number; height: number },
          };
        })
      );

      for (const item of bgRemovedSheets) {
        applySingleBgRemovalResult(item.type, item.data);
      }

      markCompletedSteps(2);
      setCurrentStep(3);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to remove background");
    } finally {
      setIsRemovingBg(false);
    }
  };

  const generateBackground = async () => {
    if (!characterImageUrl) return;

    setError(null);
    setIsGeneratingBackground(true);

    try {
      const response = await fetch("/api/generate-background", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          characterImageUrl,
          characterPrompt: characterPrompt || "game character",
          stylePreset,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Failed to generate background");
      }

      setCustomBackgroundLayers({
        layer1Url: data.layer1Url,
        layer2Url: data.layer2Url,
        layer3Url: data.layer3Url,
      });
      setBackgroundMode("custom");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to generate background");
    } finally {
      setIsGeneratingBackground(false);
    }
  };

  const [regeneratingLayer, setRegeneratingLayer] = useState<number | null>(null);

  const regenerateBackgroundLayer = async (layerNumber: 1 | 2 | 3) => {
    if (!characterImageUrl || !customBackgroundLayers.layer1Url) return;

    setError(null);
    setRegeneratingLayer(layerNumber);

    try {
      const response = await fetch("/api/generate-background", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          characterImageUrl,
          characterPrompt: characterPrompt || "game character",
          stylePreset,
          regenerateLayer: layerNumber,
          existingLayers: customBackgroundLayers,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Failed to regenerate layer");
      }

      setCustomBackgroundLayers({
        layer1Url: data.layer1Url,
        layer2Url: data.layer2Url,
        layer3Url: data.layer3Url,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to regenerate layer");
    } finally {
      setRegeneratingLayer(null);
    }
  };

  const extractWalkFrames = useCallback(async () => {
    if (!walkBgRemovedUrl) return;

    const img = new Image();
    img.crossOrigin = "anonymous";
    
    img.onload = () => {
      const frames: Frame[] = [];
      const colPositions = [0, ...walkVerticalDividers, 100];
      const rowPositions = [0, ...walkHorizontalDividers, 100];

      for (let row = 0; row < rowPositions.length - 1; row++) {
        const startY = Math.round((rowPositions[row] / 100) * img.height);
        const endY = Math.round((rowPositions[row + 1] / 100) * img.height);
        const frameHeight = endY - startY;

        for (let col = 0; col < colPositions.length - 1; col++) {
          const startX = Math.round((colPositions[col] / 100) * img.width);
          const endX = Math.round((colPositions[col + 1] / 100) * img.width);
          const frameWidth = endX - startX;

          const canvas = document.createElement("canvas");
          canvas.width = frameWidth;
          canvas.height = frameHeight;
          const ctx = canvas.getContext("2d");

          if (ctx) {
            ctx.drawImage(img, startX, startY, frameWidth, frameHeight, 0, 0, frameWidth, frameHeight);
            const contentBounds = getContentBounds(ctx, frameWidth, frameHeight);
            frames.push({
              dataUrl: canvas.toDataURL("image/png"),
              x: startX,
              y: startY,
              width: frameWidth,
              height: frameHeight,
              contentBounds,
            });
          }
        }
      }

      setWalkExtractedFrames(frames);
    };

    img.src = walkBgRemovedUrl;
  }, [walkBgRemovedUrl, walkVerticalDividers, walkHorizontalDividers]);

  const extractJumpFrames = useCallback(async () => {
    if (!jumpBgRemovedUrl) return;

    const img = new Image();
    img.crossOrigin = "anonymous";
    
    img.onload = () => {
      const frames: Frame[] = [];
      const colPositions = [0, ...jumpVerticalDividers, 100];
      const rowPositions = [0, ...jumpHorizontalDividers, 100];

      for (let row = 0; row < rowPositions.length - 1; row++) {
        const startY = Math.round((rowPositions[row] / 100) * img.height);
        const endY = Math.round((rowPositions[row + 1] / 100) * img.height);
        const frameHeight = endY - startY;

        for (let col = 0; col < colPositions.length - 1; col++) {
          const startX = Math.round((colPositions[col] / 100) * img.width);
          const endX = Math.round((colPositions[col + 1] / 100) * img.width);
          const frameWidth = endX - startX;

          const canvas = document.createElement("canvas");
          canvas.width = frameWidth;
          canvas.height = frameHeight;
          const ctx = canvas.getContext("2d");

          if (ctx) {
            ctx.drawImage(img, startX, startY, frameWidth, frameHeight, 0, 0, frameWidth, frameHeight);
            const contentBounds = getContentBounds(ctx, frameWidth, frameHeight);
            frames.push({
              dataUrl: canvas.toDataURL("image/png"),
              x: startX,
              y: startY,
              width: frameWidth,
              height: frameHeight,
              contentBounds,
            });
          }
        }
      }

      setJumpExtractedFrames(frames);
    };

    img.src = jumpBgRemovedUrl;
  }, [jumpBgRemovedUrl, jumpVerticalDividers, jumpHorizontalDividers]);

  const extractAttackFrames = useCallback(async () => {
    if (!attackBgRemovedUrl) return;

    const img = new Image();
    img.crossOrigin = "anonymous";
    
    img.onload = () => {
      const frames: Frame[] = [];
      const colPositions = [0, ...attackVerticalDividers, 100];
      const rowPositions = [0, ...attackHorizontalDividers, 100];

      for (let row = 0; row < rowPositions.length - 1; row++) {
        const startY = Math.round((rowPositions[row] / 100) * img.height);
        const endY = Math.round((rowPositions[row + 1] / 100) * img.height);
        const frameHeight = endY - startY;

        for (let col = 0; col < colPositions.length - 1; col++) {
          const startX = Math.round((colPositions[col] / 100) * img.width);
          const endX = Math.round((colPositions[col + 1] / 100) * img.width);
          const frameWidth = endX - startX;

          const canvas = document.createElement("canvas");
          canvas.width = frameWidth;
          canvas.height = frameHeight;
          const ctx = canvas.getContext("2d");

          if (ctx) {
            ctx.drawImage(img, startX, startY, frameWidth, frameHeight, 0, 0, frameWidth, frameHeight);
            const contentBounds = getContentBounds(ctx, frameWidth, frameHeight);
            frames.push({
              dataUrl: canvas.toDataURL("image/png"),
              x: startX,
              y: startY,
              width: frameWidth,
              height: frameHeight,
              contentBounds,
            });
          }
        }
      }

      setAttackExtractedFrames(frames);
    };

    img.src = attackBgRemovedUrl;
  }, [attackBgRemovedUrl, attackVerticalDividers, attackHorizontalDividers]);

  const extractIdleFrames = useCallback(async () => {
    if (!idleBgRemovedUrl) return;

    const img = new Image();
    img.crossOrigin = "anonymous";
    
    img.onload = () => {
      const frames: Frame[] = [];
      const colPositions = [0, ...idleVerticalDividers, 100];
      const rowPositions = [0, ...idleHorizontalDividers, 100];

      for (let row = 0; row < rowPositions.length - 1; row++) {
        const startY = Math.round((rowPositions[row] / 100) * img.height);
        const endY = Math.round((rowPositions[row + 1] / 100) * img.height);
        const frameHeight = endY - startY;

        for (let col = 0; col < colPositions.length - 1; col++) {
          const startX = Math.round((colPositions[col] / 100) * img.width);
          const endX = Math.round((colPositions[col + 1] / 100) * img.width);
          const frameWidth = endX - startX;

          const canvas = document.createElement("canvas");
          canvas.width = frameWidth;
          canvas.height = frameHeight;
          const ctx = canvas.getContext("2d");

          if (ctx) {
            ctx.drawImage(img, startX, startY, frameWidth, frameHeight, 0, 0, frameWidth, frameHeight);
            const contentBounds = getContentBounds(ctx, frameWidth, frameHeight);
            frames.push({
              dataUrl: canvas.toDataURL("image/png"),
              x: startX,
              y: startY,
              width: frameWidth,
              height: frameHeight,
              contentBounds,
            });
          }
        }
      }

      setIdleExtractedFrames(frames);
    };

    img.src = idleBgRemovedUrl;
  }, [idleBgRemovedUrl, idleVerticalDividers, idleHorizontalDividers]);

  const extractCheerFrames = useCallback(async () => {
    if (!cheerBgRemovedUrl) return;

    const img = new Image();
    img.crossOrigin = "anonymous";

    img.onload = () => {
      const frames: Frame[] = [];
      const colPositions = [0, ...cheerVerticalDividers, 100];
      const rowPositions = [0, ...cheerHorizontalDividers, 100];

      for (let row = 0; row < rowPositions.length - 1; row++) {
        const startY = Math.round((rowPositions[row] / 100) * img.height);
        const endY = Math.round((rowPositions[row + 1] / 100) * img.height);
        const frameHeight = endY - startY;

        for (let col = 0; col < colPositions.length - 1; col++) {
          const startX = Math.round((colPositions[col] / 100) * img.width);
          const endX = Math.round((colPositions[col + 1] / 100) * img.width);
          const frameWidth = endX - startX;

          const canvas = document.createElement("canvas");
          canvas.width = frameWidth;
          canvas.height = frameHeight;
          const ctx = canvas.getContext("2d");

          if (ctx) {
            ctx.drawImage(img, startX, startY, frameWidth, frameHeight, 0, 0, frameWidth, frameHeight);
            const contentBounds = getContentBounds(ctx, frameWidth, frameHeight);
            frames.push({
              dataUrl: canvas.toDataURL("image/png"),
              x: startX,
              y: startY,
              width: frameWidth,
              height: frameHeight,
              contentBounds,
            });
          }
        }
      }

      setCheerExtractedFrames(frames);
    };

    img.src = cheerBgRemovedUrl;
  }, [cheerBgRemovedUrl, cheerVerticalDividers, cheerHorizontalDividers]);

  // Walk vertical divider drag handling
  const handleWalkVerticalDividerDrag = (index: number, e: React.MouseEvent) => {
    e.preventDefault();
    const imgRect = walkSpriteSheetRef.current?.getBoundingClientRect();
    if (!imgRect) return;

    const handleMouseMove = (moveEvent: MouseEvent) => {
      const relativeX = moveEvent.clientX - imgRect.left;
      const percentage = Math.max(0, Math.min(100, (relativeX / imgRect.width) * 100));

      const newPositions = [...walkVerticalDividers];
      const minPos = index > 0 ? newPositions[index - 1] + 2 : 2;
      const maxPos = index < newPositions.length - 1 ? newPositions[index + 1] - 2 : 98;
      newPositions[index] = Math.max(minPos, Math.min(maxPos, percentage));
      setWalkVerticalDividers(newPositions);
    };

    const handleMouseUp = () => {
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
    };

    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);
  };

  // Walk horizontal divider drag handling
  const handleWalkHorizontalDividerDrag = (index: number, e: React.MouseEvent) => {
    e.preventDefault();
    const imgRect = walkSpriteSheetRef.current?.getBoundingClientRect();
    if (!imgRect) return;

    const handleMouseMove = (moveEvent: MouseEvent) => {
      const relativeY = moveEvent.clientY - imgRect.top;
      const percentage = Math.max(0, Math.min(100, (relativeY / imgRect.height) * 100));

      const newPositions = [...walkHorizontalDividers];
      const minPos = index > 0 ? newPositions[index - 1] + 2 : 2;
      const maxPos = index < newPositions.length - 1 ? newPositions[index + 1] - 2 : 98;
      newPositions[index] = Math.max(minPos, Math.min(maxPos, percentage));
      setWalkHorizontalDividers(newPositions);
    };

    const handleMouseUp = () => {
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
    };

    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);
  };

  // Jump vertical divider drag handling
  const handleJumpVerticalDividerDrag = (index: number, e: React.MouseEvent) => {
    e.preventDefault();
    const imgRect = jumpSpriteSheetRef.current?.getBoundingClientRect();
    if (!imgRect) return;

    const handleMouseMove = (moveEvent: MouseEvent) => {
      const relativeX = moveEvent.clientX - imgRect.left;
      const percentage = Math.max(0, Math.min(100, (relativeX / imgRect.width) * 100));

      const newPositions = [...jumpVerticalDividers];
      const minPos = index > 0 ? newPositions[index - 1] + 2 : 2;
      const maxPos = index < newPositions.length - 1 ? newPositions[index + 1] - 2 : 98;
      newPositions[index] = Math.max(minPos, Math.min(maxPos, percentage));
      setJumpVerticalDividers(newPositions);
    };

    const handleMouseUp = () => {
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
    };

    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);
  };

  // Jump horizontal divider drag handling
  const handleJumpHorizontalDividerDrag = (index: number, e: React.MouseEvent) => {
    e.preventDefault();
    const imgRect = jumpSpriteSheetRef.current?.getBoundingClientRect();
    if (!imgRect) return;

    const handleMouseMove = (moveEvent: MouseEvent) => {
      const relativeY = moveEvent.clientY - imgRect.top;
      const percentage = Math.max(0, Math.min(100, (relativeY / imgRect.height) * 100));

      const newPositions = [...jumpHorizontalDividers];
      const minPos = index > 0 ? newPositions[index - 1] + 2 : 2;
      const maxPos = index < newPositions.length - 1 ? newPositions[index + 1] - 2 : 98;
      newPositions[index] = Math.max(minPos, Math.min(maxPos, percentage));
      setJumpHorizontalDividers(newPositions);
    };

    const handleMouseUp = () => {
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
    };

    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);
  };

  // Attack vertical divider drag handling
  const handleAttackVerticalDividerDrag = (index: number, e: React.MouseEvent) => {
    e.preventDefault();
    const imgRect = attackSpriteSheetRef.current?.getBoundingClientRect();
    if (!imgRect) return;

    const handleMouseMove = (moveEvent: MouseEvent) => {
      const relativeX = moveEvent.clientX - imgRect.left;
      const percentage = Math.max(0, Math.min(100, (relativeX / imgRect.width) * 100));

      const newPositions = [...attackVerticalDividers];
      const minPos = index > 0 ? newPositions[index - 1] + 2 : 2;
      const maxPos = index < newPositions.length - 1 ? newPositions[index + 1] - 2 : 98;
      newPositions[index] = Math.max(minPos, Math.min(maxPos, percentage));
      setAttackVerticalDividers(newPositions);
    };

    const handleMouseUp = () => {
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
    };

    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);
  };

  // Attack horizontal divider drag handling
  const handleAttackHorizontalDividerDrag = (index: number, e: React.MouseEvent) => {
    e.preventDefault();
    const imgRect = attackSpriteSheetRef.current?.getBoundingClientRect();
    if (!imgRect) return;

    const handleMouseMove = (moveEvent: MouseEvent) => {
      const relativeY = moveEvent.clientY - imgRect.top;
      const percentage = Math.max(0, Math.min(100, (relativeY / imgRect.height) * 100));

      const newPositions = [...attackHorizontalDividers];
      const minPos = index > 0 ? newPositions[index - 1] + 2 : 2;
      const maxPos = index < newPositions.length - 1 ? newPositions[index + 1] - 2 : 98;
      newPositions[index] = Math.max(minPos, Math.min(maxPos, percentage));
      setAttackHorizontalDividers(newPositions);
    };

    const handleMouseUp = () => {
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
    };

    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);
  };

  // Idle vertical divider drag handling
  const handleIdleVerticalDividerDrag = (index: number, e: React.MouseEvent) => {
    e.preventDefault();
    const imgRect = idleSpriteSheetRef.current?.getBoundingClientRect();
    if (!imgRect) return;

    const handleMouseMove = (moveEvent: MouseEvent) => {
      const relativeX = moveEvent.clientX - imgRect.left;
      const percentage = Math.max(0, Math.min(100, (relativeX / imgRect.width) * 100));

      const newPositions = [...idleVerticalDividers];
      const minPos = index > 0 ? newPositions[index - 1] + 2 : 2;
      const maxPos = index < newPositions.length - 1 ? newPositions[index + 1] - 2 : 98;
      newPositions[index] = Math.max(minPos, Math.min(maxPos, percentage));
      setIdleVerticalDividers(newPositions);
    };

    const handleMouseUp = () => {
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
    };

    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);
  };

  // Idle horizontal divider drag handling
  const handleIdleHorizontalDividerDrag = (index: number, e: React.MouseEvent) => {
    e.preventDefault();
    const imgRect = idleSpriteSheetRef.current?.getBoundingClientRect();
    if (!imgRect) return;

    const handleMouseMove = (moveEvent: MouseEvent) => {
      const relativeY = moveEvent.clientY - imgRect.top;
      const percentage = Math.max(0, Math.min(100, (relativeY / imgRect.height) * 100));

      const newPositions = [...idleHorizontalDividers];
      const minPos = index > 0 ? newPositions[index - 1] + 2 : 2;
      const maxPos = index < newPositions.length - 1 ? newPositions[index + 1] - 2 : 98;
      newPositions[index] = Math.max(minPos, Math.min(maxPos, percentage));
      setIdleHorizontalDividers(newPositions);
    };

    const handleMouseUp = () => {
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
    };

    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);
  };

  // Cheer vertical divider drag handling
  const handleCheerVerticalDividerDrag = (index: number, e: React.MouseEvent) => {
    e.preventDefault();
    const imgRect = cheerSpriteSheetRef.current?.getBoundingClientRect();
    if (!imgRect) return;

    const handleMouseMove = (moveEvent: MouseEvent) => {
      const relativeX = moveEvent.clientX - imgRect.left;
      const percentage = Math.max(0, Math.min(100, (relativeX / imgRect.width) * 100));

      const newPositions = [...cheerVerticalDividers];
      const minPos = index > 0 ? newPositions[index - 1] + 2 : 2;
      const maxPos = index < newPositions.length - 1 ? newPositions[index + 1] - 2 : 98;
      newPositions[index] = Math.max(minPos, Math.min(maxPos, percentage));
      setCheerVerticalDividers(newPositions);
    };

    const handleMouseUp = () => {
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
    };

    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);
  };

  // Cheer horizontal divider drag handling
  const handleCheerHorizontalDividerDrag = (index: number, e: React.MouseEvent) => {
    e.preventDefault();
    const imgRect = cheerSpriteSheetRef.current?.getBoundingClientRect();
    if (!imgRect) return;

    const handleMouseMove = (moveEvent: MouseEvent) => {
      const relativeY = moveEvent.clientY - imgRect.top;
      const percentage = Math.max(0, Math.min(100, (relativeY / imgRect.height) * 100));

      const newPositions = [...cheerHorizontalDividers];
      const minPos = index > 0 ? newPositions[index - 1] + 2 : 2;
      const maxPos = index < newPositions.length - 1 ? newPositions[index + 1] - 2 : 98;
      newPositions[index] = Math.max(minPos, Math.min(maxPos, percentage));
      setCheerHorizontalDividers(newPositions);
    };

    const handleMouseUp = () => {
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
    };

    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);
  };

  // Export functions
  const exportWalkSpriteSheet = () => {
    if (!walkBgRemovedUrl) return;
    const link = document.createElement("a");
    link.href = walkBgRemovedUrl;
    link.download = "walk-sprite-sheet.png";
    link.click();
  };

  const exportJumpSpriteSheet = () => {
    if (!jumpBgRemovedUrl) return;
    const link = document.createElement("a");
    link.href = jumpBgRemovedUrl;
    link.download = "jump-sprite-sheet.png";
    link.click();
  };

  const exportAttackSpriteSheet = () => {
    if (!attackBgRemovedUrl) return;
    const link = document.createElement("a");
    link.href = attackBgRemovedUrl;
    link.download = "attack-sprite-sheet.png";
    link.click();
  };

  const exportIdleSpriteSheet = () => {
    if (!idleBgRemovedUrl) return;
    const link = document.createElement("a");
    link.href = idleBgRemovedUrl;
    link.download = "idle-sprite-sheet.png";
    link.click();
  };

  const exportCheerSpriteSheet = () => {
    if (!cheerBgRemovedUrl) return;
    const link = document.createElement("a");
    link.href = cheerBgRemovedUrl;
    link.download = "cheer-sprite-sheet.png";
    link.click();
  };

  const exportAllFrames = () => {
    const exportFrames = (type: SpriteKind, frames: Frame[]) => {
      frames.forEach((frame, index) => {
        const link = document.createElement("a");
        link.href = frame.dataUrl;
        link.download = `${type}-frame-${index + 1}.png`;
        link.click();
      });
    };

    if (selectedSpriteSet.has("walk")) exportFrames("walk", walkExtractedFrames);
    if (selectedSpriteSet.has("jump")) exportFrames("jump", jumpExtractedFrames);
    if (selectedSpriteSet.has("attack")) exportFrames("attack", attackExtractedFrames);
    if (selectedSpriteSet.has("idle")) exportFrames("idle", idleExtractedFrames);
    if (selectedSpriteSet.has("cheer")) exportFrames("cheer", cheerExtractedFrames);
  };

  const proceedToFrameExtraction = () => {
    if (selectedSpriteTypes.length > 0) {
      setActiveSheet(selectedSpriteTypes[0]);
    }
    markCompletedSteps(3);
    setCurrentStep(4);
  };

  const dataUrlToBlob = async (dataUrl: string): Promise<Blob> => {
    const response = await fetch(dataUrl);
    return response.blob();
  };

  const blobToDataUrl = (blob: Blob): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error("Failed to read blob as data URL."));
      reader.readAsDataURL(blob);
    });

  const buildFrameFromDataUrl = async (dataUrl: string): Promise<Frame> => {
    const img = new Image();
    img.src = dataUrl;
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error("Failed to load frame image from ZIP."));
    });

    const canvas = document.createElement("canvas");
    canvas.width = img.width;
    canvas.height = img.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("Failed to prepare canvas for imported frame.");
    }

    ctx.drawImage(img, 0, 0);
    const contentBounds = getContentBounds(ctx, img.width, img.height);

    return {
      dataUrl,
      x: 0,
      y: 0,
      width: img.width,
      height: img.height,
      contentBounds,
    };
  };

  const importZipProject = async (file: File) => {
    setError(null);
    setIsImportingZip(true);

    try {
      const zip = await JSZip.loadAsync(file);

      const loadFrameList = async (animationName: SpriteKind) => {
        const regex = new RegExp(`^frames/${animationName}/${animationName}_frame_\\d+\\.png$`);
        const frameFiles = zip
          .file(regex)
          .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

        const frames: Frame[] = [];
        for (const frameFile of frameFiles) {
          const frameBlob = await frameFile.async("blob");
          const frameDataUrl = await blobToDataUrl(frameBlob);
          frames.push(await buildFrameFromDataUrl(frameDataUrl));
        }
        return frames;
      };

      const [walkFrames, jumpFrames, attackFrames, idleFrames, cheerFrames] = await Promise.all([
        loadFrameList("walk"),
        loadFrameList("jump"),
        loadFrameList("attack"),
        loadFrameList("idle"),
        loadFrameList("cheer"),
      ]);

      const loadOptionalImageDataUrl = async (paths: string[]) => {
        for (const path of paths) {
          const fileEntry = zip.file(path);
          if (fileEntry) {
            const imageBlob = await fileEntry.async("blob");
            return blobToDataUrl(imageBlob);
          }
        }
        return null;
      };

      const [walkSheet, jumpSheet, attackSheet, idleSheet, cheerSheet] = await Promise.all([
        loadOptionalImageDataUrl(["original_bg_removed/walk_bg_removed_uncut.png", "sheets/walk_sheet.png"]),
        loadOptionalImageDataUrl(["original_bg_removed/jump_bg_removed_uncut.png", "sheets/jump_sheet.png"]),
        loadOptionalImageDataUrl(["original_bg_removed/attack_bg_removed_uncut.png", "sheets/attack_sheet.png"]),
        loadOptionalImageDataUrl(["original_bg_removed/idle_bg_removed_uncut.png", "sheets/idle_sheet.png"]),
        loadOptionalImageDataUrl(["original_bg_removed/cheer_bg_removed_uncut.png", "sheets/cheer_sheet.png"]),
      ]);

      const loadDims = async (dataUrl: string | null) => {
        if (!dataUrl) return { width: 0, height: 0 };
        const img = new Image();
        img.src = dataUrl;
        await new Promise<void>((resolve, reject) => {
          img.onload = () => resolve();
          img.onerror = () => reject(new Error("Failed to read imported sprite sheet dimensions."));
        });
        return { width: img.width, height: img.height };
      };

      const [walkDims, jumpDims, attackDims, idleDims, cheerDims] = await Promise.all([
        loadDims(walkSheet),
        loadDims(jumpSheet),
        loadDims(attackSheet),
        loadDims(idleSheet),
        loadDims(cheerSheet),
      ]);

      setWalkExtractedFrames(walkFrames);
      setJumpExtractedFrames(jumpFrames);
      setAttackExtractedFrames(attackFrames);
      setIdleExtractedFrames(idleFrames);
      setCheerExtractedFrames(cheerFrames);

      setWalkBgRemovedUrl(walkSheet);
      setJumpBgRemovedUrl(jumpSheet);
      setAttackBgRemovedUrl(attackSheet);
      setIdleBgRemovedUrl(idleSheet);
      setCheerBgRemovedUrl(cheerSheet);

      setWalkSpriteSheetUrl(walkSheet);
      setJumpSpriteSheetUrl(jumpSheet);
      setAttackSpriteSheetUrl(attackSheet);
      setIdleSpriteSheetUrl(idleSheet);
      setCheerSpriteSheetUrl(cheerSheet);
      setCharacterImageUrl(walkSheet || jumpSheet || attackSheet || idleSheet || cheerSheet);

      setWalkSpriteSheetDimensions(walkDims);
      setJumpSpriteSheetDimensions(jumpDims);
      setAttackSpriteSheetDimensions(attackDims);
      setIdleSpriteSheetDimensions(idleDims);
      setCheerSpriteSheetDimensions(cheerDims);

      const manifestEntry = zip.file("manifest.json");
      if (manifestEntry) {
        try {
          const manifestText = await manifestEntry.async("string");
          const manifest = JSON.parse(manifestText) as { stylePreset?: string; gifFps?: number };
          if (
            manifest.stylePreset &&
            Object.prototype.hasOwnProperty.call(STYLE_PRESETS, manifest.stylePreset)
          ) {
            setStylePreset(manifest.stylePreset as StylePreset);
          }
          if (typeof manifest.gifFps === "number" && Number.isFinite(manifest.gifFps)) {
            setFps(Math.max(1, Math.min(24, Math.round(manifest.gifFps))));
          }
        } catch {
          // Ignore malformed manifest and continue with imported frames.
        }
      }

      const importedSpriteTypes = SPRITE_KINDS.filter((type) => {
        if (type === "walk") return walkFrames.length > 0 || Boolean(walkSheet);
        if (type === "jump") return jumpFrames.length > 0 || Boolean(jumpSheet);
        if (type === "attack") return attackFrames.length > 0 || Boolean(attackSheet);
        if (type === "idle") return idleFrames.length > 0 || Boolean(idleSheet);
        return cheerFrames.length > 0 || Boolean(cheerSheet);
      });

      if (importedSpriteTypes.length === 0) {
        throw new Error("ZIP import failed: no supported sprite sheets were found.");
      }

      setSelectedSpriteTypes(importedSpriteTypes);
      setActiveSheet(importedSpriteTypes[0]);

      markCompletedSteps(1, 2, 3, 4);
      setCurrentStep(4);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to import ZIP.");
    } finally {
      setIsImportingZip(false);
    }
  };

  const fetchUrlToBlob = async (url: string): Promise<Blob> => {
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`Failed to download image: ${url}`);
    }
    return response.blob();
  };

  const addFramesToZip = async (
    zip: JSZip,
    animationName: SpriteKind,
    frames: Frame[]
  ) => {
    const frameFolder = zip.folder(`frames/${animationName}`);
    if (!frameFolder) return;

    const totalDigits = Math.max(3, String(frames.length).length);

    for (let i = 0; i < frames.length; i++) {
      const frameIndex = String(i + 1).padStart(totalDigits, "0");
      const frameBlob = await dataUrlToBlob(frames[i].dataUrl);
      frameFolder.file(`${animationName}_frame_${frameIndex}.png`, frameBlob);
    }
  };

  const loadImage = (src: string): Promise<HTMLImageElement> =>
    new Promise((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error(`Failed to load image: ${src}`));
      img.src = src;
    });

  const createGifFromFrames = async (frames: Frame[], exportFps: number): Promise<Blob> => {
    if (frames.length === 0) {
      throw new Error("No frames available for GIF export.");
    }

    const images = await Promise.all(frames.map((frame) => loadImage(frame.dataUrl)));
    const width = Math.max(...images.map((img) => img.naturalWidth || img.width));
    const height = Math.max(...images.map((img) => img.naturalHeight || img.height));
    const delay = Math.max(20, Math.round(1000 / Math.max(1, exportFps)));

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("Failed to initialize GIF canvas.");
    }

    const gif = GIFEncoder();

    for (const image of images) {
      ctx.clearRect(0, 0, width, height);
      const drawX = Math.floor((width - image.width) / 2);
      const drawY = Math.floor((height - image.height) / 2);
      ctx.drawImage(image, drawX, drawY);

      const imageData = ctx.getImageData(0, 0, width, height);
      const palette = quantize(imageData.data, 256, {
        format: "rgba4444",
        oneBitAlpha: true,
      });
      const index = applyPalette(imageData.data, palette, "rgba4444");
      const transparentIndex = palette.findIndex((color) => color[3] === 0);

      gif.writeFrame(index, width, height, {
        palette,
        delay,
        repeat: 0,
        dispose: 2,
        transparent: transparentIndex >= 0,
        transparentIndex: transparentIndex >= 0 ? transparentIndex : 0,
      });
    }

    gif.finish();
    const bytes = gif.bytes();
    const arrayBuffer = bytes.buffer.slice(
      bytes.byteOffset,
      bytes.byteOffset + bytes.byteLength
    ) as ArrayBuffer;
    return new Blob([arrayBuffer], { type: "image/gif" });
  };

  const downloadAllAsZip = async () => {
    if (!hasAllSelectedBgRemovedSheets || !hasAllSelectedExtractedFrames) {
      setError("Generate and extract all selected sprite sheets first.");
      return;
    }

    setError(null);
    setIsExportingZip(true);

    try {
      const zip = new JSZip();

      const sheetsFolder = zip.folder("sheets");
      if (!sheetsFolder) {
        throw new Error("Failed to initialize ZIP folder.");
      }
      const originalBgRemovedFolder = zip.folder("original_bg_removed");
      if (!originalBgRemovedFolder) {
        throw new Error("Failed to initialize ZIP folder.");
      }
      const animationsFolder = zip.folder("animations");
      if (!animationsFolder) {
        throw new Error("Failed to initialize ZIP folder.");
      }

      const selectedSheets = await Promise.all(
        selectedSpriteTypes.map(async (type) => {
          const url = bgRemovedUrlsByType[type];
          if (!url) {
            throw new Error(`Missing background-removed sprite sheet for ${SPRITE_LABELS[type]}.`);
          }
          return { type, blob: await fetchUrlToBlob(url) };
        })
      );

      for (const item of selectedSheets) {
        sheetsFolder.file(`${item.type}_sheet.png`, item.blob);
        originalBgRemovedFolder.file(`${item.type}_bg_removed_uncut.png`, item.blob);
      }

      for (const type of selectedSpriteTypes) {
        await addFramesToZip(zip, type, extractedFramesByType[type]);
      }

      const animationGifs = await Promise.all(
        selectedSpriteTypes.map(async (type) => ({
          type,
          blob: await createGifFromFrames(extractedFramesByType[type], fps),
        }))
      );

      for (const animation of animationGifs) {
        animationsFolder.file(`${animation.type}.gif`, animation.blob);
      }

      const animationCounts: Partial<Record<SpriteKind, number>> = {};
      for (const type of selectedSpriteTypes) {
        animationCounts[type] = extractedFramesByType[type].length;
      }

      const manifest = {
        createdAt: new Date().toISOString(),
        stylePreset,
        gifFps: fps,
        selectedSpriteTypes,
        animations: animationCounts,
      };
      zip.file("manifest.json", JSON.stringify(manifest, null, 2));

      const zipBlob = await zip.generateAsync({ type: "blob" });
      const url = URL.createObjectURL(zipBlob);
      const link = document.createElement("a");
      const now = new Date();
      const timestamp =
        `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}` +
        `_${String(now.getHours()).padStart(2, "0")}${String(now.getMinutes()).padStart(2, "0")}${String(now.getSeconds()).padStart(2, "0")}`;
      link.href = url;
      link.download = `sprite_export_${timestamp}.zip`;
      link.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to export ZIP.");
    } finally {
      setIsExportingZip(false);
    }
  };

  const proceedToSandbox = () => {
    markCompletedSteps(4, 5);
    setCurrentStep(6);
  };

  return (
    <main className="container">
      <header className="header">
        <div className="header-logo">
          <FalLogo size={36} />
          <h1>Sprite Sheet Creator</h1>
        </div>
        <p>Create sprite sheets in multiple visual styles using fal.ai</p>
      </header>

      {/* Steps indicator */}
      <div className="steps-indicator">
        {[1, 2, 3, 4, 5].map((displayStep) => {
          // Map display step 5 to internal step 6 (sandbox)
          const internalStep = displayStep === 5 ? 6 : displayStep;
          return (
            <div
              key={displayStep}
              className={`step-dot ${currentStep === internalStep ? "active" : ""} ${
                completedSteps.has(internalStep) ? "completed" : ""
              }`}
            />
          );
        })}
      </div>

      {error && <div className="error-message">{error}</div>}

      {/* Step 1: Generate Character */}
      {currentStep === 1 && (
        <div className="step-container">
          <h2 className="step-title">
            <span className="step-number">1</span>
            Generate Character
          </h2>

          {/* Input mode tabs */}
          <div style={{ display: "flex", gap: "0.5rem", marginBottom: "1rem" }}>
            <button
              className={`btn ${characterInputMode === "text" ? "btn-primary" : "btn-secondary"}`}
              onClick={() => setCharacterInputMode("text")}
            >
              Text Prompt
            </button>
            <button
              className={`btn ${characterInputMode === "image" ? "btn-primary" : "btn-secondary"}`}
              onClick={() => setCharacterInputMode("image")}
            >
              From Image
            </button>
          </div>

          <div className="input-group" style={{ marginBottom: "1rem" }}>
            <label htmlFor="stylePreset">Visual Style</label>
            <select
              id="stylePreset"
              className="text-input"
              value={stylePreset}
              onChange={(e) => setStylePreset(e.target.value as StylePreset)}
            >
              {stylePresetEntries.map(([key, config]) => (
                <option key={key} value={key}>
                  {config.label}
                </option>
              ))}
            </select>
          </div>

          <div className="input-group" style={{ marginBottom: "1rem" }}>
            <label>Sprite Sheet Layout</label>
            <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", flexWrap: "wrap" }}>
              <label htmlFor="spriteGridCols" style={{ margin: 0 }}>Columns</label>
              <input
                id="spriteGridCols"
                type="number"
                className="frame-count-input"
                min={1}
                max={8}
                value={spriteGridCols}
                onChange={(e) => setSpriteGridCols(Math.max(1, Math.min(8, parseInt(e.target.value) || 2)))}
              />
              <label htmlFor="spriteGridRows" style={{ margin: 0 }}>Rows</label>
              <input
                id="spriteGridRows"
                type="number"
                className="frame-count-input"
                min={1}
                max={8}
                value={spriteGridRows}
                onChange={(e) => setSpriteGridRows(Math.max(1, Math.min(8, parseInt(e.target.value) || 2)))}
              />
              <span style={{ color: "var(--text-tertiary)", fontSize: "0.875rem" }}>
                ({spriteGridCols * spriteGridRows} frames per animation)
              </span>
            </div>
          </div>

          <div className="input-group" style={{ marginBottom: "1rem" }}>
            <label>Sprite Sheet Types</label>
            <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", flexWrap: "wrap" }}>
              {SPRITE_KINDS.map((type) => (
                <label
                  key={type}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "0.35rem",
                    padding: "0.35rem 0.6rem",
                    border: "1px solid var(--border-color)",
                    borderRadius: "6px",
                    background: selectedSpriteSet.has(type) ? "var(--bg-tertiary)" : "var(--bg-secondary)",
                    cursor: "pointer",
                    userSelect: "none",
                  }}
                >
                  <input
                    type="checkbox"
                    checked={selectedSpriteSet.has(type)}
                    onChange={() => toggleSpriteSelection(type)}
                  />
                  <span style={{ fontSize: "0.85rem" }}>{SPRITE_LABELS[type]}</span>
                </label>
              ))}
            </div>
            <div style={{ marginTop: "0.35rem", color: "var(--text-tertiary)", fontSize: "0.8rem" }}>
              Selected: {selectedSpriteLabelList || "None"}
            </div>
          </div>

          <div className="input-group" style={{ marginBottom: "1rem" }}>
            <label>Continue From Previous Export</label>
            <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", flexWrap: "wrap" }}>
              <label htmlFor="zipImport" className="btn btn-secondary" style={{ cursor: "pointer" }}>
                {isImportingZip ? "Importing ZIP..." : "Import ZIP"}
              </label>
              <input
                id="zipImport"
                type="file"
                accept=".zip,application/zip"
                style={{ display: "none" }}
                disabled={isImportingZip}
                onChange={async (e) => {
                  const inputEl = e.currentTarget;
                  const file = inputEl.files?.[0];
                  if (file) {
                    await importZipProject(file);
                    inputEl.value = "";
                  }
                }}
              />
              <span style={{ color: "var(--text-tertiary)", fontSize: "0.875rem" }}>
                Load a previously exported ZIP and continue from frame extraction.
              </span>
            </div>
          </div>

          {characterInputMode === "text" ? (
            <div className="input-group">
              <label htmlFor="prompt">Character Prompt</label>
              <textarea
                id="prompt"
                className="text-input"
                rows={3}
                spellCheck={false}
                placeholder="Describe your character (e.g., 'cute hedgehog with orange tie, friendly mascot')"
                value={characterPrompt}
                onChange={(e) => setCharacterPrompt(e.target.value)}
              />
            </div>
          ) : (
            <>
              <div className="input-group">
                <label>Upload Image</label>
                {!inputImageUrl ? (
                  <label
                    htmlFor="imageUpload"
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      alignItems: "center",
                      justifyContent: "center",
                      padding: "2rem",
                      border: "2px dashed var(--border-color)",
                      borderRadius: "8px",
                      cursor: "pointer",
                      transition: "border-color 0.2s, background 0.2s",
                      background: "var(--bg-secondary)",
                    }}
                    onMouseOver={(e) => {
                      e.currentTarget.style.borderColor = "var(--accent-color)";
                      e.currentTarget.style.background = "var(--bg-tertiary)";
                    }}
                    onMouseOut={(e) => {
                      e.currentTarget.style.borderColor = "var(--border-color)";
                      e.currentTarget.style.background = "var(--bg-secondary)";
                    }}
                  >
                    <svg
                      width="48"
                      height="48"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      style={{ color: "var(--text-tertiary)", marginBottom: "0.75rem" }}
                    >
                      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                      <polyline points="17 8 12 3 7 8" />
                      <line x1="12" y1="3" x2="12" y2="15" />
                    </svg>
                    <span style={{ color: "var(--text-secondary)", fontSize: "0.95rem" }}>
                      Click to upload an image
                    </span>
                    <span style={{ color: "var(--text-tertiary)", fontSize: "0.8rem", marginTop: "0.25rem" }}>
                      PNG, JPG, WEBP supported
                    </span>
                    <input
                      id="imageUpload"
                      type="file"
                      accept="image/*"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) {
                          const reader = new FileReader();
                          reader.onload = (event) => {
                            setInputImageUrl(event.target?.result as string);
                          };
                          reader.readAsDataURL(file);
                        }
                      }}
                      style={{ display: "none" }}
                    />
                  </label>
                ) : (
                  <div
                    style={{
                      position: "relative",
                      display: "inline-block",
                      padding: "1rem",
                      border: "2px solid var(--border-color)",
                      borderRadius: "8px",
                      background: "var(--bg-secondary)",
                    }}
                  >
                    <img
                      src={inputImageUrl}
                      alt="Uploaded preview"
                      style={{ maxWidth: "250px", maxHeight: "250px", borderRadius: "4px", display: "block" }}
                    />
                    <button
                      onClick={() => setInputImageUrl("")}
                      style={{
                        position: "absolute",
                        top: "0.5rem",
                        right: "0.5rem",
                        width: "28px",
                        height: "28px",
                        borderRadius: "50%",
                        border: "none",
                        background: "var(--bg-primary)",
                        color: "var(--text-secondary)",
                        cursor: "pointer",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        fontSize: "1.2rem",
                        lineHeight: 1,
                      }}
                      title="Remove image"
                    >
                      ×
                    </button>
                  </div>
                )}
              </div>
              <div className="input-group" style={{ marginTop: "1rem" }}>
                <label htmlFor="promptOptional">Additional Instructions (optional)</label>
                <textarea
                  id="promptOptional"
                  className="text-input"
                  rows={2}
                  spellCheck={false}
                  placeholder="Optional extra instructions for this style..."
                  value={characterPrompt}
                  onChange={(e) => setCharacterPrompt(e.target.value)}
                />
              </div>
            </>
          )}

          <div className="button-group">
            <button
              className="btn btn-primary"
              onClick={generateCharacter}
              disabled={
                isGeneratingCharacter ||
                (characterInputMode === "text" && !characterPrompt.trim()) ||
                (characterInputMode === "image" && !inputImageUrl.trim())
              }
            >
              {isGeneratingCharacter
                ? "Generating..."
                : characterInputMode === "image"
                ? stylePreset === "preserve-original"
                  ? "Use Original Style"
                  : `Convert to ${currentStyle.label}`
                : "Generate Character"}
            </button>
          </div>

          {isGeneratingCharacter && (
            <div className="loading">
              <FalSpinner />
              <span className="loading-text">
                {characterInputMode === "image"
                  ? stylePreset === "preserve-original"
                    ? "Keeping original image style..."
                    : `Converting to ${currentStyle.label}...`
                  : "Generating your character..."}
              </span>
            </div>
          )}

          {step1ReferenceImageUrl && (
            <>
              <div className="image-preview">
                <img
                  src={step1ReferenceImageUrl}
                  alt={characterImageUrl ? "Generated character" : "Reference character image"}
                />
              </div>

              <div className="button-group">
                {characterImageUrl && (
                  <button
                    className="btn btn-secondary"
                    onClick={generateCharacter}
                    disabled={isGeneratingCharacter}
                  >
                    Regenerate
                  </button>
                )}
                <button
                  className="btn btn-success"
                  onClick={generateSpriteSheet}
                  disabled={isGeneratingSpriteSheet || selectedSpriteTypes.length === 0}
                >
                  {isGeneratingSpriteSheet
                    ? "Creating Sprite Sheets..."
                    : `Generate ${selectedSpriteTypes.length} Selected Sheet${selectedSpriteTypes.length > 1 ? "s" : ""} →`}
                </button>
              </div>

              {isGeneratingSpriteSheet && (
                <div className="loading">
                  <FalSpinner />
                  <span className="loading-text">Creating selected sprite sheets...</span>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* Step 2: Sprite Sheets Generated */}
      {currentStep === 2 && (
        <div className="step-container">
          <h2 className="step-title">
            <span className="step-number">2</span>
            Sprite Sheets Generated
          </h2>

          <p className="description-text">
            Selected sprite sheets ({selectedSpriteLabelList}) have been generated. If poses don&apos;t look right, try regenerating.
          </p>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: "1rem", marginBottom: "1rem" }}>
            {selectedSpriteSet.has("walk") && (
            <div>
              <h4 style={{ marginBottom: "0.5rem", color: "var(--text-secondary)", fontSize: "0.85rem" }}>
                Walk ({spriteGridCols * spriteGridRows} frames)
              </h4>
              {walkSpriteSheetUrl && (
                <div className="image-preview" style={{ margin: 0, opacity: regeneratingSpriteSheet === "walk" ? 0.5 : 1 }}>
                  <img src={walkSpriteSheetUrl} alt="Walk sprite sheet" />
                </div>
              )}
              <button
                className="btn btn-secondary"
                onClick={() => regenerateSpriteSheet("walk")}
                disabled={isGeneratingSpriteSheet || regeneratingSpriteSheet !== null || isRemovingBg}
                style={{ fontSize: "0.75rem", padding: "0.25rem 0.5rem", marginTop: "0.5rem", width: "100%" }}
              >
                {regeneratingSpriteSheet === "walk" ? "Regenerating..." : "Regen Walk"}
              </button>
            </div>
            )}
            {selectedSpriteSet.has("jump") && (
            <div>
              <h4 style={{ marginBottom: "0.5rem", color: "var(--text-secondary)", fontSize: "0.85rem" }}>
                Jump ({spriteGridCols * spriteGridRows} frames)
              </h4>
              {jumpSpriteSheetUrl && (
                <div className="image-preview" style={{ margin: 0, opacity: regeneratingSpriteSheet === "jump" ? 0.5 : 1 }}>
                  <img src={jumpSpriteSheetUrl} alt="Jump sprite sheet" />
                </div>
              )}
              <button
                className="btn btn-secondary"
                onClick={() => regenerateSpriteSheet("jump")}
                disabled={isGeneratingSpriteSheet || regeneratingSpriteSheet !== null || isRemovingBg}
                style={{ fontSize: "0.75rem", padding: "0.25rem 0.5rem", marginTop: "0.5rem", width: "100%" }}
              >
                {regeneratingSpriteSheet === "jump" ? "Regenerating..." : "Regen Jump"}
              </button>
            </div>
            )}
            {selectedSpriteSet.has("attack") && (
            <div>
              <h4 style={{ marginBottom: "0.5rem", color: "var(--text-secondary)", fontSize: "0.85rem" }}>
                Attack ({spriteGridCols * spriteGridRows} frames)
              </h4>
              {attackSpriteSheetUrl && (
                <div className="image-preview" style={{ margin: 0, opacity: regeneratingSpriteSheet === "attack" ? 0.5 : 1 }}>
                  <img src={attackSpriteSheetUrl} alt="Attack sprite sheet" />
                </div>
              )}
              <button
                className="btn btn-secondary"
                onClick={() => regenerateSpriteSheet("attack")}
                disabled={isGeneratingSpriteSheet || regeneratingSpriteSheet !== null || isRemovingBg}
                style={{ fontSize: "0.75rem", padding: "0.25rem 0.5rem", marginTop: "0.5rem", width: "100%" }}
              >
                {regeneratingSpriteSheet === "attack" ? "Regenerating..." : "Regen Attack"}
              </button>
            </div>
            )}
            {selectedSpriteSet.has("idle") && (
            <div>
              <h4 style={{ marginBottom: "0.5rem", color: "var(--text-secondary)", fontSize: "0.85rem" }}>
                Phone Wait ({spriteGridCols * spriteGridRows} frames)
              </h4>
              {idleSpriteSheetUrl && (
                <div className="image-preview" style={{ margin: 0, opacity: regeneratingSpriteSheet === "idle" ? 0.5 : 1 }}>
                  <img src={idleSpriteSheetUrl} alt="Phone wait sprite sheet" />
                </div>
              )}
              <button
                className="btn btn-secondary"
                onClick={() => regenerateSpriteSheet("idle")}
                disabled={isGeneratingSpriteSheet || regeneratingSpriteSheet !== null || isRemovingBg}
                style={{ fontSize: "0.75rem", padding: "0.25rem 0.5rem", marginTop: "0.5rem", width: "100%" }}
              >
                {regeneratingSpriteSheet === "idle" ? "Regenerating..." : "Regen Phone Wait"}
              </button>
            </div>
            )}
            {selectedSpriteSet.has("cheer") && (
            <div>
              <h4 style={{ marginBottom: "0.5rem", color: "var(--text-secondary)", fontSize: "0.85rem" }}>
                Phone Call ({spriteGridCols * spriteGridRows} frames)
              </h4>
              {cheerSpriteSheetUrl && (
                <div className="image-preview" style={{ margin: 0, opacity: regeneratingSpriteSheet === "cheer" ? 0.5 : 1 }}>
                  <img src={cheerSpriteSheetUrl} alt="Phone call sprite sheet" />
                </div>
              )}
              <button
                className="btn btn-secondary"
                onClick={() => regenerateSpriteSheet("cheer")}
                disabled={isGeneratingSpriteSheet || regeneratingSpriteSheet !== null || isRemovingBg}
                style={{ fontSize: "0.75rem", padding: "0.25rem 0.5rem", marginTop: "0.5rem", width: "100%" }}
              >
                {regeneratingSpriteSheet === "cheer" ? "Regenerating..." : "Regen Phone Call"}
              </button>
            </div>
            )}
          </div>

          {(isGeneratingSpriteSheet || regeneratingSpriteSheet) && (
            <div className="loading">
              <FalSpinner />
              <span className="loading-text">
                {isGeneratingSpriteSheet
                  ? "Regenerating selected sprite sheets..."
                  : regeneratingSpriteSheet
                  ? `Regenerating ${SPRITE_LABELS[regeneratingSpriteSheet]} sprite sheet...`
                  : "Regenerating sprite sheet..."}
              </span>
            </div>
          )}

          <div className="button-group">
            <button className="btn btn-secondary" onClick={() => setCurrentStep(1)}>
              ← Back to Character
            </button>
            <button
              className="btn btn-secondary"
              onClick={generateSpriteSheet}
              disabled={isGeneratingSpriteSheet || isRemovingBg || selectedSpriteTypes.length === 0}
            >
              Regenerate Selected
            </button>
            <button
              className="btn btn-success"
              onClick={removeBackground}
              disabled={isRemovingBg || isGeneratingSpriteSheet || !hasAllSelectedSpriteSheets}
            >
              {isRemovingBg ? "Removing Backgrounds..." : "Remove Backgrounds →"}
            </button>
          </div>

          {isRemovingBg && (
            <div className="loading">
              <FalSpinner />
              <span className="loading-text">Removing backgrounds from selected sheets...</span>
            </div>
          )}
        </div>
      )}

      {/* Step 3: Background Removed */}
      {currentStep === 3 && (
        <div className="step-container">
          <h2 className="step-title">
            <span className="step-number">3</span>
            Backgrounds Removed
          </h2>

          <p className="description-text">
            Backgrounds have been removed for selected sprite types. Now let&apos;s extract the individual frames.
          </p>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: "1rem", marginBottom: "1rem" }}>
            {selectedSpriteSet.has("walk") && (
            <div>
              <h4 style={{ marginBottom: "0.5rem", color: "var(--text-secondary)", fontSize: "0.85rem" }}>Walk Cycle</h4>
              {walkBgRemovedUrl && (
                <div className="image-preview" style={{ margin: 0 }}>
                  <img src={walkBgRemovedUrl} alt="Walk sprite sheet with background removed" />
                </div>
              )}
            </div>
            )}
            {selectedSpriteSet.has("jump") && (
            <div>
              <h4 style={{ marginBottom: "0.5rem", color: "var(--text-secondary)", fontSize: "0.85rem" }}>Jump</h4>
              {jumpBgRemovedUrl && (
                <div className="image-preview" style={{ margin: 0 }}>
                  <img src={jumpBgRemovedUrl} alt="Jump sprite sheet with background removed" />
                </div>
              )}
            </div>
            )}
            {selectedSpriteSet.has("attack") && (
            <div>
              <h4 style={{ marginBottom: "0.5rem", color: "var(--text-secondary)", fontSize: "0.85rem" }}>Attack</h4>
              {attackBgRemovedUrl && (
                <div className="image-preview" style={{ margin: 0 }}>
                  <img src={attackBgRemovedUrl} alt="Attack sprite sheet with background removed" />
                </div>
              )}
            </div>
            )}
            {selectedSpriteSet.has("idle") && (
            <div>
              <h4 style={{ marginBottom: "0.5rem", color: "var(--text-secondary)", fontSize: "0.85rem" }}>Phone Wait</h4>
              {idleBgRemovedUrl && (
                <div className="image-preview" style={{ margin: 0 }}>
                  <img src={idleBgRemovedUrl} alt="Phone wait sprite sheet with background removed" />
                </div>
              )}
            </div>
            )}
            {selectedSpriteSet.has("cheer") && (
            <div>
              <h4 style={{ marginBottom: "0.5rem", color: "var(--text-secondary)", fontSize: "0.85rem" }}>Phone Call</h4>
              {cheerBgRemovedUrl && (
                <div className="image-preview" style={{ margin: 0 }}>
                  <img src={cheerBgRemovedUrl} alt="Phone call sprite sheet with background removed" />
                </div>
              )}
            </div>
            )}
          </div>

          <div className="button-group">
            <button className="btn btn-secondary" onClick={() => setCurrentStep(2)}>
              ← Back
            </button>
            <button className="btn btn-success" onClick={proceedToFrameExtraction}>
              Extract Frames →
            </button>
          </div>
        </div>
      )}

      {/* Step 4: Frame Extraction */}
      {currentStep === 4 && (
        <div className="step-container">
          <h2 className="step-title">
            <span className="step-number">4</span>
            Extract Frames
          </h2>

          <p className="description-text">
            Drag the dividers to adjust frame boundaries. Purple = columns, pink = rows.
          </p>

          {/* Tab buttons */}
          <div style={{ display: "flex", gap: "0.5rem", marginBottom: "1rem" }}>
            {selectedSpriteSet.has("walk") && (
            <button
              className={`btn ${activeSheet === "walk" ? "btn-primary" : "btn-secondary"}`}
              onClick={() => setActiveSheet("walk")}
            >
              Walk Cycle
            </button>
            )}
            {selectedSpriteSet.has("jump") && (
            <button
              className={`btn ${activeSheet === "jump" ? "btn-primary" : "btn-secondary"}`}
              onClick={() => setActiveSheet("jump")}
            >
              Jump
            </button>
            )}
            {selectedSpriteSet.has("attack") && (
            <button
              className={`btn ${activeSheet === "attack" ? "btn-primary" : "btn-secondary"}`}
              onClick={() => setActiveSheet("attack")}
            >
              Attack
            </button>
            )}
            {selectedSpriteSet.has("idle") && (
            <button
              className={`btn ${activeSheet === "idle" ? "btn-primary" : "btn-secondary"}`}
              onClick={() => setActiveSheet("idle")}
            >
              Phone Wait
            </button>
            )}
            {selectedSpriteSet.has("cheer") && (
            <button
              className={`btn ${activeSheet === "cheer" ? "btn-primary" : "btn-secondary"}`}
              onClick={() => setActiveSheet("cheer")}
            >
              Phone Call
            </button>
            )}
          </div>

          {/* Walk frame extraction */}
          {selectedSpriteSet.has("walk") && activeSheet === "walk" && (
            <>
              <div className="frame-controls">
                <label htmlFor="walkGridCols">Columns:</label>
                <input
                  id="walkGridCols"
                  type="number"
                  className="frame-count-input"
                  min={1}
                  max={8}
                  value={walkGridCols}
                  onChange={(e) => setWalkGridCols(Math.max(1, Math.min(8, parseInt(e.target.value) || 3)))}
                />
                <label htmlFor="walkGridRows" style={{ marginLeft: "1rem" }}>Rows:</label>
                <input
                  id="walkGridRows"
                  type="number"
                  className="frame-count-input"
                  min={1}
                  max={8}
                  value={walkGridRows}
                  onChange={(e) => setWalkGridRows(Math.max(1, Math.min(8, parseInt(e.target.value) || 2)))}
                />
                <span style={{ marginLeft: "1rem", color: "var(--text-tertiary)", fontSize: "0.875rem" }}>
                  ({walkGridCols * walkGridRows} frames)
                </span>
              </div>

              {walkBgRemovedUrl && (
                <div className="frame-extractor" ref={containerRef}>
                  <div className="sprite-sheet-container">
                    <img
                      ref={walkSpriteSheetRef}
                      src={walkBgRemovedUrl}
                      alt="Walk sprite sheet"
                      onLoad={(e) => {
                        const img = e.target as HTMLImageElement;
                        setWalkSpriteSheetDimensions({ width: img.naturalWidth, height: img.naturalHeight });
                      }}
                    />
                    <div className="divider-overlay">
                      {walkVerticalDividers.map((pos, index) => (
                        <div
                          key={`wv-${index}`}
                          className="divider-line divider-vertical"
                          style={{ left: `${pos}%` }}
                          onMouseDown={(e) => handleWalkVerticalDividerDrag(index, e)}
                        />
                      ))}
                      {walkHorizontalDividers.map((pos, index) => (
                        <div
                          key={`wh-${index}`}
                          className="divider-line divider-horizontal"
                          style={{ top: `${pos}%` }}
                          onMouseDown={(e) => handleWalkHorizontalDividerDrag(index, e)}
                        />
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {walkExtractedFrames.length > 0 && (
                <div className="frames-preview">
                  {walkExtractedFrames.map((frame, index) => (
                    <div key={index} className="frame-thumb">
                      <img src={frame.dataUrl} alt={`Walk frame ${index + 1}`} />
                      <div className="frame-label">Walk {index + 1}</div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}

          {/* Jump frame extraction */}
          {selectedSpriteSet.has("jump") && activeSheet === "jump" && (
            <>
              <div className="frame-controls">
                <label htmlFor="jumpGridCols">Columns:</label>
                <input
                  id="jumpGridCols"
                  type="number"
                  className="frame-count-input"
                  min={1}
                  max={8}
                  value={jumpGridCols}
                  onChange={(e) => setJumpGridCols(Math.max(1, Math.min(8, parseInt(e.target.value) || 2)))}
                />
                <label htmlFor="jumpGridRows" style={{ marginLeft: "1rem" }}>Rows:</label>
                <input
                  id="jumpGridRows"
                  type="number"
                  className="frame-count-input"
                  min={1}
                  max={8}
                  value={jumpGridRows}
                  onChange={(e) => setJumpGridRows(Math.max(1, Math.min(8, parseInt(e.target.value) || 2)))}
                />
                <span style={{ marginLeft: "1rem", color: "var(--text-tertiary)", fontSize: "0.875rem" }}>
                  ({jumpGridCols * jumpGridRows} frames)
                </span>
              </div>

              {jumpBgRemovedUrl && (
                <div className="frame-extractor">
                  <div className="sprite-sheet-container">
                    <img
                      ref={jumpSpriteSheetRef}
                      src={jumpBgRemovedUrl}
                      alt="Jump sprite sheet"
                      onLoad={(e) => {
                        const img = e.target as HTMLImageElement;
                        setJumpSpriteSheetDimensions({ width: img.naturalWidth, height: img.naturalHeight });
                      }}
                    />
                    <div className="divider-overlay">
                      {jumpVerticalDividers.map((pos, index) => (
                        <div
                          key={`jv-${index}`}
                          className="divider-line divider-vertical"
                          style={{ left: `${pos}%` }}
                          onMouseDown={(e) => handleJumpVerticalDividerDrag(index, e)}
                        />
                      ))}
                      {jumpHorizontalDividers.map((pos, index) => (
                        <div
                          key={`jh-${index}`}
                          className="divider-line divider-horizontal"
                          style={{ top: `${pos}%` }}
                          onMouseDown={(e) => handleJumpHorizontalDividerDrag(index, e)}
                        />
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {jumpExtractedFrames.length > 0 && (
                <div className="frames-preview">
                  {jumpExtractedFrames.map((frame, index) => (
                    <div key={index} className="frame-thumb">
                      <img src={frame.dataUrl} alt={`Jump frame ${index + 1}`} />
                      <div className="frame-label">Jump {index + 1}</div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}

          {/* Attack frame extraction */}
          {selectedSpriteSet.has("attack") && activeSheet === "attack" && (
            <>
              <div className="frame-controls">
                <label htmlFor="attackGridCols">Columns:</label>
                <input
                  id="attackGridCols"
                  type="number"
                  className="frame-count-input"
                  min={1}
                  max={8}
                  value={attackGridCols}
                  onChange={(e) => setAttackGridCols(Math.max(1, Math.min(8, parseInt(e.target.value) || 2)))}
                />
                <label htmlFor="attackGridRows" style={{ marginLeft: "1rem" }}>Rows:</label>
                <input
                  id="attackGridRows"
                  type="number"
                  className="frame-count-input"
                  min={1}
                  max={8}
                  value={attackGridRows}
                  onChange={(e) => setAttackGridRows(Math.max(1, Math.min(8, parseInt(e.target.value) || 2)))}
                />
                <span style={{ marginLeft: "1rem", color: "var(--text-tertiary)", fontSize: "0.875rem" }}>
                  ({attackGridCols * attackGridRows} frames)
                </span>
              </div>

              {attackBgRemovedUrl && (
                <div className="frame-extractor">
                  <div className="sprite-sheet-container">
                    <img
                      ref={attackSpriteSheetRef}
                      src={attackBgRemovedUrl}
                      alt="Attack sprite sheet"
                      onLoad={(e) => {
                        const img = e.target as HTMLImageElement;
                        setAttackSpriteSheetDimensions({ width: img.naturalWidth, height: img.naturalHeight });
                      }}
                    />
                    <div className="divider-overlay">
                      {attackVerticalDividers.map((pos, index) => (
                        <div
                          key={`av-${index}`}
                          className="divider-line divider-vertical"
                          style={{ left: `${pos}%` }}
                          onMouseDown={(e) => handleAttackVerticalDividerDrag(index, e)}
                        />
                      ))}
                      {attackHorizontalDividers.map((pos, index) => (
                        <div
                          key={`ah-${index}`}
                          className="divider-line divider-horizontal"
                          style={{ top: `${pos}%` }}
                          onMouseDown={(e) => handleAttackHorizontalDividerDrag(index, e)}
                        />
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {attackExtractedFrames.length > 0 && (
                <div className="frames-preview">
                  {attackExtractedFrames.map((frame, index) => (
                    <div key={index} className="frame-thumb">
                      <img src={frame.dataUrl} alt={`Attack frame ${index + 1}`} />
                      <div className="frame-label">Attack {index + 1}</div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}

          {/* Phone wait frame extraction */}
          {selectedSpriteSet.has("idle") && activeSheet === "idle" && (
            <>
              <div className="frame-controls">
                <label htmlFor="idleGridCols">Columns:</label>
                <input
                  id="idleGridCols"
                  type="number"
                  className="frame-count-input"
                  min={1}
                  max={8}
                  value={idleGridCols}
                  onChange={(e) => setIdleGridCols(Math.max(1, Math.min(8, parseInt(e.target.value) || 2)))}
                />
                <label htmlFor="idleGridRows" style={{ marginLeft: "1rem" }}>Rows:</label>
                <input
                  id="idleGridRows"
                  type="number"
                  className="frame-count-input"
                  min={1}
                  max={8}
                  value={idleGridRows}
                  onChange={(e) => setIdleGridRows(Math.max(1, Math.min(8, parseInt(e.target.value) || 2)))}
                />
                <span style={{ marginLeft: "1rem", color: "var(--text-tertiary)", fontSize: "0.875rem" }}>
                  ({idleGridCols * idleGridRows} frames)
                </span>
              </div>

              {idleBgRemovedUrl && (
                <div className="frame-extractor">
                  <div className="sprite-sheet-container">
                    <img
                      ref={idleSpriteSheetRef}
                      src={idleBgRemovedUrl}
                      alt="Phone wait sprite sheet"
                      onLoad={(e) => {
                        const img = e.target as HTMLImageElement;
                        setIdleSpriteSheetDimensions({ width: img.naturalWidth, height: img.naturalHeight });
                      }}
                    />
                    <div className="divider-overlay">
                      {idleVerticalDividers.map((pos, index) => (
                        <div
                          key={`iv-${index}`}
                          className="divider-line divider-vertical"
                          style={{ left: `${pos}%` }}
                          onMouseDown={(e) => handleIdleVerticalDividerDrag(index, e)}
                        />
                      ))}
                      {idleHorizontalDividers.map((pos, index) => (
                        <div
                          key={`ih-${index}`}
                          className="divider-line divider-horizontal"
                          style={{ top: `${pos}%` }}
                          onMouseDown={(e) => handleIdleHorizontalDividerDrag(index, e)}
                        />
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {idleExtractedFrames.length > 0 && (
                <div className="frames-preview">
                  {idleExtractedFrames.map((frame, index) => (
                    <div key={index} className="frame-thumb">
                      <img src={frame.dataUrl} alt={`Phone wait frame ${index + 1}`} />
                      <div className="frame-label">Phone wait {index + 1}</div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}

          {/* Phone call frame extraction */}
          {selectedSpriteSet.has("cheer") && activeSheet === "cheer" && (
            <>
              <div className="frame-controls">
                <label htmlFor="cheerGridCols">Columns:</label>
                <input
                  id="cheerGridCols"
                  type="number"
                  className="frame-count-input"
                  min={1}
                  max={8}
                  value={cheerGridCols}
                  onChange={(e) => setCheerGridCols(Math.max(1, Math.min(8, parseInt(e.target.value) || 2)))}
                />
                <label htmlFor="cheerGridRows" style={{ marginLeft: "1rem" }}>Rows:</label>
                <input
                  id="cheerGridRows"
                  type="number"
                  className="frame-count-input"
                  min={1}
                  max={8}
                  value={cheerGridRows}
                  onChange={(e) => setCheerGridRows(Math.max(1, Math.min(8, parseInt(e.target.value) || 2)))}
                />
                <span style={{ marginLeft: "1rem", color: "var(--text-tertiary)", fontSize: "0.875rem" }}>
                  ({cheerGridCols * cheerGridRows} frames)
                </span>
              </div>

              {cheerBgRemovedUrl && (
                <div className="frame-extractor">
                  <div className="sprite-sheet-container">
                    <img
                      ref={cheerSpriteSheetRef}
                      src={cheerBgRemovedUrl}
                      alt="Phone call sprite sheet"
                      onLoad={(e) => {
                        const img = e.target as HTMLImageElement;
                        setCheerSpriteSheetDimensions({ width: img.naturalWidth, height: img.naturalHeight });
                      }}
                    />
                    <div className="divider-overlay">
                      {cheerVerticalDividers.map((pos, index) => (
                        <div
                          key={`cv-${index}`}
                          className="divider-line divider-vertical"
                          style={{ left: `${pos}%` }}
                          onMouseDown={(e) => handleCheerVerticalDividerDrag(index, e)}
                        />
                      ))}
                      {cheerHorizontalDividers.map((pos, index) => (
                        <div
                          key={`ch-${index}`}
                          className="divider-line divider-horizontal"
                          style={{ top: `${pos}%` }}
                          onMouseDown={(e) => handleCheerHorizontalDividerDrag(index, e)}
                        />
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {cheerExtractedFrames.length > 0 && (
                <div className="frames-preview">
                  {cheerExtractedFrames.map((frame, index) => (
                    <div key={index} className="frame-thumb">
                      <img src={frame.dataUrl} alt={`Phone call frame ${index + 1}`} />
                      <div className="frame-label">Phone call {index + 1}</div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}

          <div className="button-group">
            <button className="btn btn-secondary" onClick={() => setCurrentStep(3)}>
              ← Back
            </button>
            <button
              className="btn btn-primary"
              onClick={downloadAllAsZip}
              disabled={isExportingZip || !hasAllSelectedExtractedFrames}
            >
              {isExportingZip ? "Preparing ZIP..." : "Download All (ZIP)"}
            </button>
            <button
              className="btn btn-success"
              onClick={proceedToSandbox}
              disabled={!hasAllSelectedExtractedFrames}
            >
              Try in Sandbox →
            </button>
          </div>
        </div>
      )}

      {/* Step 5: Animation Preview & Export */}
      {currentStep === 5 && (
        <div className="step-container">
          <h2 className="step-title">
            <span className="step-number">5</span>
            Preview & Export
          </h2>

          <p className="description-text">Walk animation preview. Test both walk and jump in the sandbox!</p>

          <div className="animation-preview">
            <div className="animation-canvas-container">
              <canvas ref={canvasRef} className="animation-canvas" />
              <div className="direction-indicator">
                {direction === "right" ? "→ Walking Right" : "← Walking Left"}
              </div>
            </div>

            <div className="keyboard-hint">
              Hold <kbd>D</kbd> or <kbd>→</kbd> to walk right | Hold <kbd>A</kbd> or <kbd>←</kbd> to walk left | <kbd>Space</kbd> to stop
            </div>

            <div className="animation-controls">
              <button
                className={`btn ${isPlaying ? "btn-secondary" : "btn-primary"}`}
                onClick={() => setIsPlaying(!isPlaying)}
              >
                {isPlaying ? "Stop" : "Play"}
              </button>

              <div className="fps-control">
                <label>FPS: {fps}</label>
                <input
                  type="range"
                  className="fps-slider"
                  min={1}
                  max={24}
                  value={fps}
                  onChange={(e) => setFps(parseInt(e.target.value))}
                />
              </div>
            </div>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "1rem", margin: "1rem 0" }}>
            <div>
              <h4 style={{ marginBottom: "0.5rem", color: "var(--text-secondary)", fontSize: "0.85rem" }}>Walk Frames</h4>
              <div className="frames-preview" style={{ margin: 0, justifyContent: "flex-start" }}>
                {walkExtractedFrames.map((frame, index) => (
                  <div
                    key={index}
                    className={`frame-thumb ${currentFrameIndex === index ? "active" : ""}`}
                    onClick={() => setCurrentFrameIndex(index)}
                  >
                    <img src={frame.dataUrl} alt={`Walk ${index + 1}`} />
                    <div className="frame-label">{index + 1}</div>
                  </div>
                ))}
              </div>
            </div>
            <div>
              <h4 style={{ marginBottom: "0.5rem", color: "var(--text-secondary)", fontSize: "0.85rem" }}>Jump Frames</h4>
              <div className="frames-preview" style={{ margin: 0, justifyContent: "flex-start" }}>
                {jumpExtractedFrames.map((frame, index) => (
                  <div key={index} className="frame-thumb">
                    <img src={frame.dataUrl} alt={`Jump ${index + 1}`} />
                    <div className="frame-label">{index + 1}</div>
                  </div>
                ))}
              </div>
            </div>
            <div>
              <h4 style={{ marginBottom: "0.5rem", color: "var(--text-secondary)", fontSize: "0.85rem" }}>Attack Frames</h4>
              <div className="frames-preview" style={{ margin: 0, justifyContent: "flex-start" }}>
                {attackExtractedFrames.map((frame, index) => (
                  <div key={index} className="frame-thumb">
                    <img src={frame.dataUrl} alt={`Attack ${index + 1}`} />
                    <div className="frame-label">{index + 1}</div>
                  </div>
                ))}
              </div>
            </div>
            <div>
              <h4 style={{ marginBottom: "0.5rem", color: "var(--text-secondary)", fontSize: "0.85rem" }}>Phone Wait Frames</h4>
              <div className="frames-preview" style={{ margin: 0, justifyContent: "flex-start" }}>
                {idleExtractedFrames.map((frame, index) => (
                  <div key={index} className="frame-thumb">
                    <img src={frame.dataUrl} alt={`Idle ${index + 1}`} />
                    <div className="frame-label">{index + 1}</div>
                  </div>
                ))}
              </div>
            </div>
            <div>
              <h4 style={{ marginBottom: "0.5rem", color: "var(--text-secondary)", fontSize: "0.85rem" }}>Phone Call Frames</h4>
              <div className="frames-preview" style={{ margin: 0, justifyContent: "flex-start" }}>
                {cheerExtractedFrames.map((frame, index) => (
                  <div key={index} className="frame-thumb">
                    <img src={frame.dataUrl} alt={`Cheer ${index + 1}`} />
                    <div className="frame-label">{index + 1}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="export-section">
            <h3 style={{ marginBottom: "0.75rem" }}>Export</h3>
            <div className="export-options">
              {selectedSpriteSet.has("walk") && (
              <button className="btn btn-primary" onClick={exportWalkSpriteSheet}>
                Walk Sheet
              </button>
              )}
              {selectedSpriteSet.has("jump") && (
              <button className="btn btn-primary" onClick={exportJumpSpriteSheet}>
                Jump Sheet
              </button>
              )}
              {selectedSpriteSet.has("attack") && (
              <button className="btn btn-primary" onClick={exportAttackSpriteSheet}>
                Attack Sheet
              </button>
              )}
              {selectedSpriteSet.has("idle") && (
              <button className="btn btn-primary" onClick={exportIdleSpriteSheet}>
                Phone Wait Sheet
              </button>
              )}
              {selectedSpriteSet.has("cheer") && (
              <button className="btn btn-primary" onClick={exportCheerSpriteSheet}>
                Phone Call Sheet
              </button>
              )}
              <button className="btn btn-secondary" onClick={exportAllFrames}>
                All Frames
              </button>
            </div>
          </div>

          <div className="button-group" style={{ marginTop: "1.5rem" }}>
            <button className="btn btn-secondary" onClick={() => setCurrentStep(4)}>
              ← Back to Frame Extraction
            </button>
            <button
              className="btn btn-success"
              onClick={() => {
                markCompletedSteps(5);
                setCurrentStep(6);
              }}
            >
              Try in Sandbox →
            </button>
          </div>
        </div>
      )}

      {/* Step 6: Sandbox */}
      {currentStep === 6 && (
        <div className="step-container">
          <h2 className="step-title">
            <span className="step-number">5</span>
            Sandbox
          </h2>

          <p className="description-text">
            Walk, jump, attack, phone wait, and phone call with your character! Use the keyboard to control movement.
          </p>

          {/* Background mode tabs */}
          <div style={{ display: "flex", gap: "0.5rem", marginBottom: "1rem" }}>
            <button
              className={`btn ${backgroundMode === "default" ? "btn-primary" : "btn-secondary"}`}
              onClick={() => setBackgroundMode("default")}
            >
              Default Background
            </button>
            <button
              className={`btn ${backgroundMode === "custom" ? "btn-primary" : "btn-secondary"}`}
              onClick={() => setBackgroundMode("custom")}
            >
              Custom Background
            </button>
          </div>

          {/* Custom background generation UI */}
          {backgroundMode === "custom" && (
            <div style={{ marginBottom: "1rem", padding: "1rem", background: "var(--bg-secondary)", borderRadius: "8px" }}>
              {!customBackgroundLayers.layer1Url ? (
                <>
                  <p style={{ marginBottom: "0.75rem", color: "var(--text-secondary)", fontSize: "0.9rem" }}>
                    Generate a custom parallax background that matches your character&apos;s world.
                  </p>
                  <button
                    className="btn btn-success"
                    onClick={generateBackground}
                    disabled={isGeneratingBackground}
                  >
                    {isGeneratingBackground ? "Generating Background..." : "Generate Custom Background"}
                  </button>
                  {isGeneratingBackground && (
                    <div className="loading" style={{ marginTop: "1rem" }}>
                      <FalSpinner />
                      <span className="loading-text">Creating 3-layer parallax background (this may take a moment)...</span>
                    </div>
                  )}
                </>
              ) : (
                <>
                  <p style={{ marginBottom: "0.75rem", color: "var(--text-secondary)", fontSize: "0.9rem" }}>
                    Custom background generated! Click on a layer to regenerate just that one.
                  </p>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "0.5rem", marginBottom: "0.75rem" }}>
                    <div>
                      <div style={{ fontSize: "0.75rem", color: "var(--text-tertiary)", marginBottom: "0.25rem" }}>Layer 1 (Sky)</div>
                      <img src={customBackgroundLayers.layer1Url} alt="Background layer" style={{ width: "100%", borderRadius: "4px", opacity: regeneratingLayer === 1 ? 0.5 : 1 }} />
                      <button
                        className="btn btn-secondary"
                        onClick={() => regenerateBackgroundLayer(1)}
                        disabled={isGeneratingBackground || regeneratingLayer !== null}
                        style={{ fontSize: "0.75rem", padding: "0.25rem 0.5rem", marginTop: "0.25rem", width: "100%" }}
                      >
                        {regeneratingLayer === 1 ? "..." : "Regen"}
                      </button>
                    </div>
                    <div>
                      <div style={{ fontSize: "0.75rem", color: "var(--text-tertiary)", marginBottom: "0.25rem" }}>Layer 2 (Mid)</div>
                      <img src={customBackgroundLayers.layer2Url!} alt="Midground layer" style={{ width: "100%", borderRadius: "4px", background: "#333", opacity: regeneratingLayer === 2 ? 0.5 : 1 }} />
                      <button
                        className="btn btn-secondary"
                        onClick={() => regenerateBackgroundLayer(2)}
                        disabled={isGeneratingBackground || regeneratingLayer !== null}
                        style={{ fontSize: "0.75rem", padding: "0.25rem 0.5rem", marginTop: "0.25rem", width: "100%" }}
                      >
                        {regeneratingLayer === 2 ? "..." : "Regen"}
                      </button>
                    </div>
                    <div>
                      <div style={{ fontSize: "0.75rem", color: "var(--text-tertiary)", marginBottom: "0.25rem" }}>Layer 3 (Front)</div>
                      <img src={customBackgroundLayers.layer3Url!} alt="Foreground layer" style={{ width: "100%", borderRadius: "4px", background: "#333", opacity: regeneratingLayer === 3 ? 0.5 : 1 }} />
                      <button
                        className="btn btn-secondary"
                        onClick={() => regenerateBackgroundLayer(3)}
                        disabled={isGeneratingBackground || regeneratingLayer !== null}
                        style={{ fontSize: "0.75rem", padding: "0.25rem 0.5rem", marginTop: "0.25rem", width: "100%" }}
                      >
                        {regeneratingLayer === 3 ? "..." : "Regen"}
                      </button>
                    </div>
                  </div>
                  <button
                    className="btn btn-secondary"
                    onClick={generateBackground}
                    disabled={isGeneratingBackground || regeneratingLayer !== null}
                    style={{ fontSize: "0.85rem" }}
                  >
                    {isGeneratingBackground ? "Regenerating All..." : "Regenerate All Layers"}
                  </button>
                </>
              )}
            </div>
          )}

          <div className="sandbox-container">
            <Suspense fallback={
              <div className="loading">
                <FalSpinner />
                <span className="loading-text">Loading sandbox...</span>
              </div>
            }>
              <PixiSandbox
                walkFrames={walkExtractedFrames}
                jumpFrames={jumpExtractedFrames}
                attackFrames={attackExtractedFrames}
                idleFrames={idleExtractedFrames}
                cheerFrames={cheerExtractedFrames}
                fps={fps}
                customBackgroundLayers={backgroundMode === "custom" ? customBackgroundLayers : undefined}
                imageSmoothingEnabled={currentStyle.sandboxImageSmoothing}
                attackScaleBoost={currentStyle.attackScaleBoost}
              />
            </Suspense>
          </div>

          <div className="keyboard-hint" style={{ marginTop: "1rem" }}>
            <kbd>A</kbd>/<kbd>←</kbd> walk left | <kbd>D</kbd>/<kbd>→</kbd> walk right | <kbd>W</kbd>/<kbd>↑</kbd> jump | <kbd>J</kbd> attack | <kbd>H</kbd> phone call
          </div>

          <div className="animation-controls" style={{ marginTop: "1rem" }}>
            <div className="fps-control">
              <label>Animation Speed (FPS): {fps}</label>
              <input
                type="range"
                className="fps-slider"
                min={4}
                max={16}
                value={fps}
                onChange={(e) => setFps(parseInt(e.target.value))}
              />
            </div>
          </div>

          <div className="button-group" style={{ marginTop: "1.5rem" }}>
            <button className="btn btn-secondary" onClick={() => setCurrentStep(4)}>
              ← Back to Frame Extraction
            </button>
            <button className="btn btn-secondary" onClick={() => setCurrentStep(2)}>
              Back to Sprite Sheets
            </button>
            <button className="btn btn-secondary" onClick={() => {
              // Reset everything
              setCurrentStep(1);
              setCompletedSteps(new Set());
              setCharacterImageUrl(null);
              setWalkSpriteSheetUrl(null);
              setJumpSpriteSheetUrl(null);
              setAttackSpriteSheetUrl(null);
              setIdleSpriteSheetUrl(null);
              setCheerSpriteSheetUrl(null);
              setWalkBgRemovedUrl(null);
              setJumpBgRemovedUrl(null);
              setAttackBgRemovedUrl(null);
              setIdleBgRemovedUrl(null);
              setCheerBgRemovedUrl(null);
              setWalkExtractedFrames([]);
              setJumpExtractedFrames([]);
              setAttackExtractedFrames([]);
              setIdleExtractedFrames([]);
              setCheerExtractedFrames([]);
              setCharacterPrompt("");
              setInputImageUrl("");
              setCharacterInputMode("text");
              setSpriteGridCols(2);
              setSpriteGridRows(2);
              setSelectedSpriteTypes(SPRITE_KINDS);
              setActiveSheet("walk");
              setStylePreset(DEFAULT_STYLE_PRESET);
              setBackgroundMode("default");
              setCustomBackgroundLayers({ layer1Url: null, layer2Url: null, layer3Url: null });
            }}>
              Start New Sprite
            </button>
          </div>
        </div>
      )}
    </main>
  );
}
