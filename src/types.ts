export type PaperSource = {
  id: string;
  name: string;
  size: number;
  openedAt: string;
  objectUrl: string;
};

export type ReadingState = {
  currentPage: number;
  pageCount: number;
  scale: number;
  rotation: number;
  fitMode: "width" | "page" | "free";
  spreadMode: "single" | "double";
  flowMode: "paged" | "scroll";
};

export type AnnotationStyle = "highlight" | "underline" | "ink";
export type AnnotationKind = "area" | "text";

export type ToolMode = "annotate" | "select";

export type AnnotationRect = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type AnnotationPoint = Pick<AnnotationRect, "x" | "y">;

export type TextSelectionOverlayRect = AnnotationRect & {
  punctuation?: boolean;
  formula?: boolean;
  vertical?: boolean;
  lineLimits?: { top?: number; bottom?: number };
};

export type TextAnnotationRange = {
  start: number;
  end: number;
  text?: string;
};

export type PaperAnnotation = {
  id: string;
  paperKey: string;
  page: number;
  rect: AnnotationRect;
  rects?: AnnotationRect[];
  stroke?: AnnotationPoint[];
  textSelectionRects?: TextSelectionOverlayRect[];
  color: string;
  style: AnnotationStyle;
  kind: AnnotationKind;
  textRange?: TextAnnotationRange;
  hasNote: boolean;
  note: string;
  createdAt: string;
  updatedAt: string;
};

export type AnnotationTool = {
  color: string;
  style: Exclude<AnnotationStyle, "underline">;
  mode: ToolMode;
};

export type AssistantMode = "translate" | "explain" | "ask";

export type PaperSheetNote = {
  id: string;
  paperKey: string;
  page: number;
  title: string;
  content: string;
  height: number;
  createdAt: string;
  updatedAt: string;
};

export type CloudProvider = "gpt" | "gemini" | "deepseek" | "qwen";

export type AssistantSettings = {
  providerMode: "auto" | "local" | "cloud";
  sourceLanguage: string;
  targetLanguage: string;
};

export type AssistantHistoryItem = {
  id: string;
  mode: "translate" | "ask";
  page: number;
  text: string;
  question?: string;
  result: string;
  provider: "local" | "cloud";
  cloudProvider?: CloudProvider;
  source: "free" | "personal" | "local";
  createdAt: string;
};

export type DocumentSaveData = {
  version: number;
  paperKey: string;
  annotations: PaperAnnotation[];
  sheetNotes: PaperSheetNote[];
  assistantHistory?: AssistantHistoryItem[];
  reading?: Pick<ReadingState, "currentPage" | "scale" | "rotation" | "spreadMode" | "flowMode">;
  updatedAt: string;
};
