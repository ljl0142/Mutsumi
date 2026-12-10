import { forwardRef, useCallback, useEffect, useId, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createContext, useContext } from "react";
import type { CSSProperties, ReactNode, TextareaHTMLAttributes } from "react";
import {
  Bot,
  ChevronLeft,
  ChevronRight,
  Clipboard,
  Download,
  FileText,
  FolderOpen,
  GripHorizontal,
  Highlighter,
  Languages,
  MessageSquarePlus,
  MousePointer2,
  NotebookPen,
  Palette,
  PanelLeftClose,
  PanelRightClose,
  Pencil,
  RotateCw,
  Search,
  Settings2,
  SlidersHorizontal,
  Trash2,
  X,
  ZoomIn,
  ZoomOut
} from "lucide-react";
import appIconUrl from "../build/icon.png";
import { version as appVersion } from "../package.json";
import { aboutInfo } from "./aboutInfo";
import { inkBounds, InkStroke, rotateInkPoint } from "./InkStroke";
import { collectMathSelectionUnits, displayMathAtPoint, findFractionBar, mathDragRange, rejoinDetachedScripts } from "./pdfMathSelection";
import type { MathSelectionUnit } from "./pdfMathSelection";
import { pdfjsLib } from "./pdfWorker";
import { appBridge, getPaperKey, storage } from "./storage";
import { planTranslation } from "./translationDirection";
import type { TranslationDirection } from "./translationDirection";
import type {
  AnnotationKind,
  AnnotationPoint,
  AnnotationRect,
  AnnotationStyle,
  AnnotationTool,
  AssistantSettings,
  AssistantHistoryItem,
  CloudProvider,
  DocumentSaveData,
  PaperAnnotation,
  PaperSheetNote,
  PaperSource,
  ReadingState,
  TextAnnotationRange,
  TextSelectionOverlayRect
} from "./types";

type PdfDocument = Awaited<ReturnType<typeof pdfjsLib.getDocument>["promise"]>;

const initialReadingState: ReadingState = {
  currentPage: 1,
  pageCount: 0,
  scale: 1.15,
  rotation: 0,
  fitMode: "free",
  spreadMode: "single",
  flowMode: "paged"
};

function clampPage(page: number, pageCount: number) {
  return Math.min(Math.max(page, 1), Math.max(pageCount, 1));
}

function normalizeDisplayPage(page: number, state: ReadingState) {
  const clamped = clampPage(page, state.pageCount);
  return state.flowMode === "paged" && state.spreadMode === "double" && clamped % 2 === 0 ? clamped - 1 : clamped;
}

function clampReadingScale(scale: number) {
  return Math.min(2.5, Math.max(0.5, scale));
}

const viewPreferencesStorageKey = "mutsumi:view-preferences";

type ViewPreferences = Pick<ReadingState, "spreadMode" | "flowMode">;

function loadViewPreferences(): ViewPreferences {
  try {
    const saved = JSON.parse(window.localStorage.getItem(viewPreferencesStorageKey) ?? "null") as Partial<ViewPreferences> | null;
    return {
      spreadMode: saved?.spreadMode === "double" ? "double" : "single",
      flowMode: saved?.flowMode === "scroll" ? "scroll" : "paged"
    };
  } catch {
    return {
      spreadMode: initialReadingState.spreadMode,
      flowMode: initialReadingState.flowMode
    };
  }
}

function saveViewPreferences(preferences: ViewPreferences) {
  window.localStorage.setItem(viewPreferencesStorageKey, JSON.stringify(preferences));
}

const defaultTool: AnnotationTool = {
  color: "#f8d85a",
  style: "highlight",
  mode: "select"
};

const desktopReferenceSize = {
  width: 1440,
  height: 900
};

const toolColors = ["#f8d85a", "#9be7c0", "#8ec5ff", "#ffb1c8", "#c8b6ff"];

type TextSelectionState = {
  text: string;
  translationText?: string;
  page: number;
  position: { left: number; top: number };
  rects?: AnnotationRect[];
  overlayRects?: TextSelectionOverlayRect[];
  range?: TextAnnotationRange;
};

type AnnotationGeometry = {
  rect: AnnotationRect;
  rects?: AnnotationRect[];
  stroke?: AnnotationPoint[];
  textSelectionRects?: TextSelectionOverlayRect[];
};

type AnnotationDrag = {
  pointerId: number;
  start: AnnotationPoint;
  stroke?: AnnotationPoint[];
};

const appThemes = [
  { id: "default", label: "defaultTheme" },
  { id: "rose", label: "roseTheme" },
  { id: "summer-night", label: "summerNightTheme" },
  { id: "morning-gold", label: "morningGoldTheme" },
  { id: "pine", label: "pineTheme" }
] as const;

type AppTheme = (typeof appThemes)[number]["id"];
type AppLanguage = "zh" | "en";
type FreeQuota = { month: string; used: number; limit: number; remaining: number };

const appLanguageStorageKey = "mutsumi:app-language";
const appThemeStorageKey = "mutsumi:app-theme";

function loadAppTheme(): AppTheme {
  const saved = document.documentElement.dataset.theme;
  return appThemes.find(({ id }) => id === saved)?.id ?? "default";
}

function loadAppLanguage(): AppLanguage {
  const saved = window.localStorage.getItem(appLanguageStorageKey);
  return saved === "en" ? "en" : "zh";
}

type TranslationParams = Record<string, string | number>;

const englishTranslations: Record<string, string> = {
  settings: "Settings",
  openPdf: "Open PDF",
  exportPdf: "Export PDF",
  previousPage: "Previous page",
  pageNumber: "Page number",
  nextPage: "Next page",
  zoomOut: "Zoom out",
  zoomIn: "Zoom in",
  rotate: "Rotate",
  viewMode: "View mode",
  pages: "Pages",
  singlePage: "Single",
  doublePage: "Double",
  navigation: "Navigation",
  paged: "Paged",
  scroll: "Scroll",
  annotationToolbar: "Annotation toolbar",
  annotationColor: "Annotation color {color}",
  highlight: "Highlight",
  highlighter: "Highlighter",
  doodle: "Doodle",
  underline: "Underline",
  select: "Select",
  toggleToolsPanel: "Toggle tools panel",
  thumbnails: "Thumbnails",
  searchDocument: "Search document",
  translateAndAsk: "Translate and ask",
  toggleNotesPanel: "Toggle notes panel",
  page: "Page {page}",
  pageNotes: "Notes on page {page}",
  itemCount: "{count} items",
  noteHint: "Click the small icon at the lower right of a highlight to create a note here.",
  deleteNote: "Delete note",
  notePlaceholder: "Record your understanding, questions, or derivations as if writing in the margin",
  openPdfHeading: "Open a PDF to start reading",
  openPdfDescription: "Drag a file into the window or choose one locally. Files are processed only on this device.",
  choosePdf: "Choose PDF",
  loading: "Loading...",
  linkedNote: "Linked to note {index} in the right panel",
  annotationWithoutNote: "Annotation without a note",
  addNote: "Add note",
  addOrOpenNote: "Add or open note",
  note: "Note",
  deleteAnnotation: "Delete annotation",
  delete: "Delete",
  changeColor: "Change color",
  openNoteSheet: "Open note sheet",
  manageNoteSheets: "Manage note sheets",
  currentPageSheets: "Note sheets on current page",
  allNoteSheets: "All note sheets",
  noteSheetManager: "Note sheet manager",
  noteSheetManagerDescription: "Browse and edit all note sheets in this document",
  noteSheetDetail: "Note sheet detail",
  noNoteSheets: "No note sheets yet",
  jumpToNoteSheet: "Jump to page",
  noteSheetUpdated: "Updated {time}",
  collapseNoteSheet: "Collapse note sheet",
  emptyNoteSheet: "No note sheet yet. Click Add to record derivations, code, or formulas.",
  resizeNoteSheet: "Drag to resize the note sheet",
  deleteNoteSheet: "Delete note sheet",
  copy: "Copy",
  translate: "Translate",
  ask: "Ask",
  closeSettings: "Close settings",
  aboutMumi: "About Mumi",
  softwareName: "Full software name",
  softwareVersion: "Version",
  developerName: "Developer",
  copyrightHolder: "Copyright holder",
  theme: "Theme",
  defaultTheme: "Default (Light)",
  roseTheme: "Freshwater Rose",
  summerNightTheme: "Cool Summer Night",
  morningGoldTheme: "Golden Morning Mist",
  pineTheme: "Mountain Pine",
  language: "Language",
  chooseLanguage: "Choose the interface language",
  interfaceLanguage: "Interface language",
  aiAssistant: "AI assistant",
  freeQuotaDescription: "Cloud translation and questions use this quota",
  freeQuota: "Mumi free quota",
  freeQuotaRemaining: "{remaining} of {limit} requests remaining this month",
  freeQuotaUnavailable: "Free quota is currently unavailable",
  dataDirectory: "Data directory",
  dataDirectoryDescription: "Choose where Mumi stores notes, settings, models, and cache",
  currentLocation: "Current location",
  usingDefaultLocation: "Default location",
  usingCustomLocation: "Custom location",
  chooseLocation: "Choose location",
  migrateData: "Migrate existing data",
  restartToApply: "Mumi will restart to apply the new location",
  updatingLocation: "Updating...",
  dataDirectorySaved: "Data location updated. Restarting Mumi...",
  dataDirectoryUnavailable: "This build cannot change the data directory yet.",
  selectDirectoryFailed: "Could not change the data directory.",
  nestedDataDirectoryError: "Please choose a folder outside the current data directory.",
  aiEmpty: "Select text and click Translate or Ask to show its context here.",
  sourcePage: "Source: page {page}",
  questionPlaceholder: "Enter your question",
  mode: "Mode",
  automatic: "Auto",
  cloud: "Cloud",
  local: "Local",
  processing: "Processing...",
  translationResult: "Translation",
  answer: "Answer",
  recentQueries: "Recent queries",
  noRecentQueries: "No recent queries yet",
  collapseHistory: "Collapse",
  clearHistory: "Clear",
  deleteHistory: "Delete",
  ownApi: "Own API",
  freeQuotaSource: "Free quota",
  localSource: "Local",
  askedQuestion: "Question",
  autoModelHint: "Auto mode uses the free quota first and falls back to local translation.",
  thumbnailEmpty: "Open a PDF to show page thumbnails.",
  searchText: "Search text",
  indexing: "Building search index...",
  searchResults: "{count} results",
  searchPrompt: "Enter keywords to search",
  addNoteSheet: "Add note sheet",
  add: "Add",
  selectPdfError: "Please choose a PDF file.",
  loadPdfError: "Could not load this PDF. Please try another file.",
  enterQuestionError: "Please enter a question.",
  localModelNotice: "The local model may take longer to load the first time.",
  cloudQuestionRequired: "Questions require an available cloud model.",
  localTranslationUnavailable: "Local translation is not available in this environment.",
  translationLanguageUnsupported: "Translation only supports Chinese and English at the moment.",
  translationLanguageUndetermined: "Could not identify the language. Select a longer passage in Chinese or English.",
  cloudUnavailable: "No cloud model channel is available in this environment.",
  genericFailure: "Processing failed.",
  freeQuotaExhausted: "Your Mumi free quota has been used up for this month.",
  freeServiceUnavailable: "The Mumi AI service is temporarily unavailable. Please try again later.",
  noteSheetTitle: "Page {page} note sheet {index}"
};

const chineseTranslations: Record<string, string> = {
  settings: "设置", openPdf: "打开 PDF", exportPdf: "导出 PDF",
  previousPage: "上一页", pageNumber: "页码", nextPage: "下一页", zoomOut: "缩小", zoomIn: "放大", rotate: "旋转",
  viewMode: "显示方式", pages: "页数", singlePage: "单页", doublePage: "双页", navigation: "方式", paged: "翻页", scroll: "滚动",
  annotationToolbar: "标注工具栏", annotationColor: "标注颜色 {color}", highlight: "高亮", highlighter: "荧光笔", doodle: "涂鸦", underline: "下划线", select: "选择",
  toggleToolsPanel: "切换功能栏", thumbnails: "缩略图", searchDocument: "文内搜索", translateAndAsk: "翻译与提问",
  toggleNotesPanel: "切换注释栏", page: "第 {page} 页", pageNotes: "第 {page} 页注释", itemCount: "{count} 条",
  noteHint: "标注后点击右下角小图标，在这里新建注释", deleteNote: "删除注释",
  notePlaceholder: "像写在纸页旁边一样记录你的理解、疑问或推导", openPdfHeading: "打开一篇PDF",
  openPdfDescription: "支持拖拽到窗口，也可以从本地选择", choosePdf: "选择文件", loading: "正在加载...",
  linkedNote: "对应右侧第 {index} 条注释", annotationWithoutNote: "未添加注释的标注", addNote: "添加注释",
  addOrOpenNote: "添加或打开注释", note: "注释", deleteAnnotation: "删除标注", delete: "删除", changeColor: "更改颜色",
  openNoteSheet: "打开笔记纸", manageNoteSheets: "管理笔记纸", currentPageSheets: "当前页笔记纸", allNoteSheets: "全部笔记纸",
  noteSheetManager: "笔记纸管理", noteSheetManagerDescription: "查看和编辑当前文档中的所有笔记纸", noteSheetDetail: "笔记纸详情",
  noNoteSheets: "还没有笔记纸", jumpToNoteSheet: "跳转到页面", noteSheetUpdated: "更新于 {time}", collapseNoteSheet: "收起笔记纸",
  emptyNoteSheet: "还没有笔记纸。点击添加，记录推导、代码或公式", resizeNoteSheet: "拖拽调整笔记纸高度",
  deleteNoteSheet: "删除笔记纸", copy: "复制", translate: "翻译", ask: "提问",
  closeSettings: "关闭设置", theme: "主题", defaultTheme: "默认（浅色）", roseTheme: "淡水玫瑰",
  aboutMumi: "关于 Mumi", softwareName: "软件全称", softwareVersion: "版本",
  developerName: "开发者", copyrightHolder: "著作权人",
  summerNightTheme: "夏夜冷梦", morningGoldTheme: "晨雾凝金", pineTheme: "青山松柏", language: "语言",
  chooseLanguage: "选择界面语言", interfaceLanguage: "界面语言", aiAssistant: "AI 助手", freeQuotaDescription: "云端翻译和提问使用此额度",
  freeQuota: "免费额度", freeQuotaRemaining: "本月剩余 {remaining} / {limit} 次", freeQuotaUnavailable: "暂不可用",
  dataDirectory: "数据目录",
  dataDirectoryDescription: "选择 Mumi 保存注释、设置、模型和缓存的位置",
  currentLocation: "当前位置",
  usingDefaultLocation: "默认位置",
  usingCustomLocation: "自定义位置",
  chooseLocation: "选择位置",
  migrateData: "迁移现有数据",
  restartToApply: "更改后 Mumi 会自动重启生效",
  updatingLocation: "正在更新...",
  dataDirectorySaved: "数据目录已更新，正在重启...",
  dataDirectoryUnavailable: "当前版本暂不支持修改数据目录",
  selectDirectoryFailed: "修改数据目录失败",
  nestedDataDirectoryError: "请选择当前数据目录之外的文件夹",
  aiEmpty: "选中文本后点击翻译或提问，这里会显示上下文。", sourcePage: "来源：第 {page} 页",
  questionPlaceholder: "输入你想追问的问题", mode: "模式", automatic: "自动", cloud: "云端", local: "本地",
  processing: "处理中...", translationResult: "翻译结果", answer: "回答",
  recentQueries: "最近查询", noRecentQueries: "还没有查询记录", collapseHistory: "收起", clearHistory: "清空", deleteHistory: "删除",
  ownApi: "自有 API", freeQuotaSource: "免费额度", localSource: "本地", askedQuestion: "问题",
  autoModelHint: "自动模式优先使用免费额度，云端不可用时尝试本地翻译。",
  thumbnailEmpty: "打开 PDF 后显示页面缩略图", searchText: "搜索文本", indexing: "正在建立搜索索引...",
  searchResults: "{count} 个结果", searchPrompt: "输入关键词开始搜索", addNoteSheet: "添加笔记纸", add: "添加",
  selectPdfError: "请选择 PDF 文件。", loadPdfError: "PDF 加载失败，请换一个文件试试。", enterQuestionError: "请先输入问题。",
  localModelNotice: "首次加载本地模型会稍慢。", cloudQuestionRequired: "提问需要选择可用的云端模型。",
  localTranslationUnavailable: "当前环境没有可用的本地翻译能力。", cloudUnavailable: "当前环境没有可用的云端模型通道。",
  translationLanguageUnsupported: "暂不支持该语言，目前仅支持中英互译。",
  translationLanguageUndetermined: "暂无法识别选文语言。目前仅支持中英互译，请选择稍长的文本。",
  genericFailure: "处理失败", freeQuotaExhausted: "本月免费额度已用完",
  freeServiceUnavailable: "AI服务暂时不可用，请稍后重试。", noteSheetTitle: "第 {page} 页笔记纸 {index}"
};

function translate(language: AppLanguage, key: string, params: TranslationParams = {}) {
  const translations = language === "en" ? englishTranslations : chineseTranslations;
  const template = translations[key] ?? key;
  return Object.entries(params).reduce(
    (value, [name, replacement]) => value.split(`{${name}}`).join(String(replacement)),
    template
  );
}

const AppLanguageContext = createContext<AppLanguage>("zh");

function useUiText() {
  const language = useContext(AppLanguageContext);
  return useCallback((key: string, params?: TranslationParams) => translate(language, key, params), [language]);
}

type TextLine = {
  text: string;
  top: number;
  bottom: number;
  left: number;
  right: number;
  start: number;
  end: number;
  line: number;
  angle?: number;
};

type SelectionLine = Pick<TextLine, "left" | "right" | "top" | "bottom"> & {
  line: number;
  limits: { top?: number; bottom?: number };
};

type TextCharBox = {
  char: string;
  index: number;
  line: number;
  run: number;
  offset: number;
  x: number;
  y: number;
  width: number;
  height: number;
  sourceIndex?: number;
  angle?: number;
};

type TextRun = {
  id: number;
  line: number;
  text: string;
  start: number;
  end: number;
  left: number;
  right: number;
  top: number;
  bottom: number;
  chars: TextCharBox[];
};

type TextWord = {
  text: string;
  line: number;
  start: number;
  end: number;
  left: number;
  right: number;
  top: number;
  bottom: number;
};

type TextPageModel = {
  text: string;
  chars: TextCharBox[];
  lines: TextLine[];
  runs: TextRun[];
  words: TextWord[];
  mathUnits?: MathSelectionUnit[];
  selectionLines?: Map<number, SelectionLine>;
  source?: "pdfjs" | "pdfium" | "hybrid" | "ocr";
};

type PdfiumRenderResult = {
  available: boolean;
  page: number;
  width: number;
  height: number;
  image?: string;
  bitmap?: {
    data: string;
    width: number;
    height: number;
    stride: number;
    mode: string;
  };
  textModel?: unknown;
};

type PdfiumTextSelectionResult = {
  available: boolean;
  page: number;
  empty?: boolean;
  text?: string;
  start?: number;
  end?: number;
  rects?: Array<{ x: number; y: number; width: number; height: number }>;
};

type AssistantDraft = {
  mode: "translate" | "ask";
  text: string;
  page: number;
  question: string;
  status: "idle" | "loading" | "done" | "error";
  result: string;
  provider: "local" | "cloud" | null;
  error: string;
  notice?: string;
};

type LeftPanelView = "thumbnails" | "search" | "ai";

type TranslatorInstance = {
  translate: (text: string) => Promise<string>;
  destroy?: () => void;
};

type BrowserTranslatorConstructor = {
  create?: (options: { sourceLanguage?: string; targetLanguage: string }) => Promise<TranslatorInstance>;
  availability?: (options: { sourceLanguage?: string; targetLanguage: string }) => Promise<string>;
};

type SearchPage = {
  page: number;
  text: string;
};

type SearchResult = {
  page: number;
  snippet: string;
};

type PageSizeMap = Record<number, { width: number; height: number }>;
type PageCanvasCache = Map<string, HTMLCanvasElement>;
type ZoomAnchor = { page: number; xRatio: number; yRatio: number };
type DocumentSaveDraft = Omit<DocumentSaveData, "version" | "updatedAt">;
type AppShellStyle = CSSProperties & {
  "--app-scale": string;
  "--app-width": string;
  "--app-height": string;
};

function getAppMetrics() {
  const height = document.getElementById("root")?.clientHeight ?? window.innerHeight;
  if (!window.pdfReadingStorage) {
    return {
      scale: 1,
      width: window.innerWidth,
      height
    };
  }

  const widthRatio = window.innerWidth / desktopReferenceSize.width;
  const heightRatio = height / desktopReferenceSize.height;
  const scale = Math.min(1, Math.max(0.68, Math.min(widthRatio, heightRatio)));
  return {
    scale,
    width: window.innerWidth / scale,
    height: height / scale
  };
}

const cloudProviderPresets: Record<CloudProvider, { label: string }> = {
  gpt: {
    label: "GPT"
  },
  gemini: {
    label: "Gemini"
  },
  deepseek: {
    label: "DeepSeek"
  },
  qwen: {
    label: "Qwen"
  }
};

function createAssistantDraft(mode: AssistantDraft["mode"], text: string, page: number): AssistantDraft {
  return {
    mode,
    text,
    page,
    question: "",
    status: "idle",
    result: "",
    provider: null,
    error: ""
  };
}

function getUserFacingErrorMessage(errorValue: unknown) {
  const rawMessage = errorValue instanceof Error ? errorValue.message : String(errorValue || "处理失败。");
  return rawMessage.replace(/^Error invoking remote method '[^']+': Error:\s*/u, "").trim() || "处理失败。";
}

function localizeErrorMessage(language: AppLanguage, message: string) {
  if (message === "LOCAL_TRANSLATION_MODEL_MISSING") {
    return language === "en" ? "The language model for this translation is missing." : "当前缺少此翻译方向的本地语言模型。";
  }
  if (message === "LOCAL_TRANSLATION_UNUSABLE" || message === "not a string") {
    return language === "en" ? "The local model could not translate this selection. Try selecting a complete sentence." : "本地模型未能翻译这段选文。可以试试选中完整句子。";
  }
  if (message === "ASSISTANT_UNKNOWN_PROVIDER") {
    return language === "en" ? "Unknown cloud model." : "未知云端模型。";
  }
  if (message === "ASSISTANT_EMPTY_RESPONSE") {
    return language === "en" ? "The cloud model returned an empty response." : "云端模型返回了空内容。";
  }
  if (message === "FREE_QUOTA_EXHAUSTED") return translate(language, "freeQuotaExhausted");
  if (["FREE_SERVICE_NOT_CONFIGURED", "FREE_SERVICE_MODEL_UNAVAILABLE", "FREE_SERVICE_FAILED"].includes(message)
    || message.startsWith("FREE_SERVICE_FAILED:")) {
    return translate(language, "freeServiceUnavailable");
  }
  const requestFailure = message.match(/^ASSISTANT_REQUEST_FAILED(?::(\d+))?$/u);
  if (requestFailure) {
    const status = requestFailure[1] ? ` (${requestFailure[1]})` : "";
    return language === "en" ? `Cloud request failed${status}.` : `云端请求失败${status}。`;
  }
  if (language === "zh") return message;
  const knownMessages: Record<string, string> = {
    "处理失败。": englishTranslations.genericFailure,
    "当前环境没有可用的本地翻译能力。": englishTranslations.localTranslationUnavailable,
    "当前环境没有可用的云端模型通道。": englishTranslations.cloudUnavailable,
    "提问需要选择可用的云端模型。": englishTranslations.cloudQuestionRequired,
    "请先输入问题。": englishTranslations.enterQuestionError
  };
  if (knownMessages[message]) return knownMessages[message];
  if (message.includes("本地翻译超时")) return "Local translation timed out.";
  if (message.includes("本地翻译失败")) return "Local translation failed.";
  if (message.includes("本地翻译进程已退出") || message.includes("本地翻译 worker 已退出")) {
    return "The local translation process exited unexpectedly.";
  }
  if (message.includes("未找到内置翻译程序") || message.includes("未找到 Argos 翻译脚本")) {
    return "The local translation runtime could not be found.";
  }
  if (message.includes("Argos Translate 不可用") || message.includes("本地翻译运行时未就绪")) {
    return "The local translation runtime is not ready.";
  }
  return message;
}

function getBrowserTranslator() {
  const host = window as Window & { Translator?: BrowserTranslatorConstructor };
  return host.Translator;
}

async function runLocalTranslation(text: string, { sourceLanguage, targetLanguage }: TranslationDirection) {
  const desktopTranslator = window.pdfReadingTranslator;
  let translation: string;
  if (desktopTranslator) {
    translation = await translateWithProtectedNotation(text, (input) => desktopTranslator.translate({ text: input, sourceLanguage, targetLanguage }));
  } else {
    const translatorApi = getBrowserTranslator();
    if (!translatorApi?.create) throw new Error("当前环境没有可用的本地翻译能力。");
    const translator = await translatorApi.create({ sourceLanguage, targetLanguage });
    try {
      translation = await translateWithProtectedNotation(text, (input) => translator.translate(input));
    } finally {
      translator.destroy?.();
    }
  }

  if (!translation.trim() || (!/\p{L}/u.test(translation) && /([^\p{L}\p{N}\s])(?:\s*\1){5}/u.test(translation))) {
    throw new Error("LOCAL_TRANSLATION_UNUSABLE");
  }
  return translation;
}

async function translateWithProtectedNotation(text: string, translateText: (input: string) => Promise<string>) {
  const prose = text.replace(/(?<!\n)\n(?!\n)/gu, " ");
  const parts = prose.split(/((?:\b(?:Eqs?\.|Equations?)\s*\(\d+[a-z]?\))|[\p{L}]\p{M}*(?:[_^]\{[^{}\n]+\})+)/giu);
  if (parts.length === 1) return translateText(prose);

  const notation = new Map<string, string>();
  let tokenNumber = 901;
  const input = parts.map((part, index) => {
    if (index % 2 === 0) return part;
    while (prose.includes(String(tokenNumber))) tokenNumber += 1;
    const token = String(tokenNumber++);
    notation.set(token, part);
    return "[" + token + "]";
  }).join("");

  const translated = await translateText(input);
  const restoredTokens = new Set<string>();
  let repeatedToken = false;
  const restored = translated.replace(/[\[［]\s*(\d+)\s*[\]］]/gu, (match, token: string) => {
    const literal = notation.get(token);
    if (literal === undefined) return match;
    if (restoredTokens.has(token)) repeatedToken = true;
    restoredTokens.add(token);
    return literal;
  });
  if (!repeatedToken && restoredTokens.size === notation.size) return restored;

  // Preserve every notation span even if a model drops or rewrites a placeholder.
  const translatedParts = await Promise.all(parts.map((part, index) =>
    index % 2 === 0 && /[\p{L}\p{N}]/u.test(part) ? translateText(part) : part
  ));
  return translatedParts.join("");
}

async function runCloudAssistant(draft: AssistantDraft, targetLanguage: string) {
  if (!window.pdfReadingAssistant) throw new Error("当前环境没有可用的云端模型通道。");
  return window.pdfReadingAssistant.run({
    mode: draft.mode,
    text: draft.text,
    page: draft.page,
    question: draft.question,
    targetLanguage
  });
}

function getVisibleSheetPages(reading: ReadingState) {
  if (reading.flowMode === "scroll" && reading.spreadMode === "double") {
    const leftPage = reading.currentPage % 2 === 0 ? reading.currentPage - 1 : reading.currentPage;
    return [leftPage, leftPage + 1].filter((page) => page >= 1 && page <= reading.pageCount);
  }

  if (reading.spreadMode === "double") {
    return [reading.currentPage, reading.currentPage + 1].filter((page) => page <= reading.pageCount);
  }

  return [reading.currentPage];
}

function getVisibleAnnotationPages(reading: ReadingState) {
  if (reading.spreadMode === "double") {
    return [reading.currentPage, reading.currentPage + 1].filter((page) => page <= reading.pageCount);
  }
  return [reading.currentPage];
}

function rotateTextPoint(x: number, y: number, angle: number) {
  if (angle === 90) return { x: -y, y: x };
  if (angle === 180) return { x: -x, y: -y };
  if (angle === 270) return { x: y, y: -x };
  return { x, y };
}

function buildTextPageModel(
  textContent: { items: Array<unknown>; styles?: Record<string, { fontFamily?: string }> },
  viewport: pdfjsLib.PageViewport
): TextPageModel {
  type LineRuns = Array<Omit<TextRun, "start" | "end" | "line">>;
  const flows = new Map<number, { buckets: Map<number, LineRuns>; characters: number }>();

  textContent.items.forEach((item, itemIndex) => {
    if (!isTextItem(item)) return;
    const rawText = item.str;
    const text = rawText.trim();
    if (!text) return;
    const tx = pdfjsLib.Util.transform(viewport.transform, item.transform);
    const angle = (Math.round(Math.atan2(tx[1], tx[0]) / (Math.PI / 2)) * 90 + 360) % 360;
    const { x: rawLeft, y: top } = rotateTextPoint(tx[4], tx[5], (360 - angle) % 360);
    const rawWidth = Math.abs(item.width * viewport.scale);
    const height = Math.max(Math.abs(item.height * viewport.scale), Math.hypot(tx[2], tx[3]), 8 * viewport.scale);
    const fontFamily = textContent.styles?.[item.fontName ?? ""]?.fontFamily ?? "serif";
    const fontSize = Math.max(Math.hypot(tx[2], tx[3]), Math.abs(item.height * viewport.scale), 8 * viewport.scale);
    const metrics = trimTextItemGeometry(rawText, rawLeft, rawWidth, fontSize, fontFamily);
    const left = metrics.left;
    const width = metrics.width;
    const lineStep = Math.max(4, height * 0.35);
    const key = Math.round(top / lineStep) * lineStep;
    const flow = flows.get(angle) ?? { buckets: new Map<number, LineRuns>(), characters: 0 };
    const bucket = flow.buckets.get(key) ?? [];
    const chars = Array.from(text);
    const weights = getTextCharWeights(text, fontSize, fontFamily);
    const totalWeight = weights.reduce((sum, weight) => sum + weight, 0) || 1;
    let cursor = left;
    const runChars = chars.map((char, offset) => {
      const charWidth = width * (weights[offset] / totalWeight);
      const box = {
        char,
        index: -1,
        line: -1,
        run: itemIndex,
        offset,
        x: cursor,
        y: top - height,
        width: charWidth,
        height
      };
      cursor += charWidth;
      return box;
    });
    bucket.push({
      id: itemIndex,
      text,
      left,
      right: left + width,
      top: top - height,
      bottom: top,
      chars: runChars
    });
    flow.buckets.set(key, bucket);
    flow.characters += chars.length;
    flows.set(angle, flow);
  });

  let fullText = "";
  const chars: TextCharBox[] = [];
  const runs: TextRun[] = [];
  const lines = [...flows.entries()].sort(([left, a], [right, b]) => b.characters - a.characters || left - right)
    .flatMap(([angle, flow]) => [...flow.buckets.entries()]
      .sort(([topA], [topB]) => topA - topB)
      .map(([, items]) => ({ angle, items })))
    .map(({ angle, items }, lineIndex) => {
      const sortedRuns = items.sort((left, right) => left.left - right.left);
      const lineStart = fullText.length;
      const averageWidth = getAverageRunCharWidth(sortedRuns);

      sortedRuns.forEach((run, runIndex) => {
        const previous = sortedRuns[runIndex - 1];
        if (previous) {
          const gap = run.left - previous.right;
          if (gap > averageWidth * 0.55) fullText += " ";
        }

        const start = fullText.length;
        const indexedChars = run.chars.map((char) => {
          const indexed = { ...char, index: start + char.offset, line: lineIndex };
          if (!angle) return indexed;
          const corner = rotateTextPoint(char.x, char.y, angle);
          const opposite = rotateTextPoint(char.x + char.width, char.y + char.height, angle);
          return {
            ...indexed, angle,
            x: Math.min(corner.x, opposite.x), y: Math.min(corner.y, opposite.y),
            width: Math.abs(corner.x - opposite.x), height: Math.abs(corner.y - opposite.y)
          };
        });
        indexedChars.forEach((char) => chars.push(char));
        fullText += run.text;
        runs.push({
          ...run,
          ...(angle ? {
            left: Math.min(...indexedChars.map((char) => char.x)),
            right: Math.max(...indexedChars.map((char) => char.x + char.width)),
            top: Math.min(...indexedChars.map((char) => char.y)),
            bottom: Math.max(...indexedChars.map((char) => char.y + char.height))
          } : {}),
          line: lineIndex,
          start,
          end: fullText.length,
          chars: indexedChars
        });
      });

      const lineEnd = fullText.length;
      fullText += "\n";
      const lineChars = chars.filter((char) => char.line === lineIndex);
      return {
        text: fullText.slice(lineStart, lineEnd).replace(/\s+/g, " ").trim(),
        top: Math.min(...lineChars.map((item) => item.y)),
        bottom: Math.max(...lineChars.map((item) => item.y + item.height)),
        left: Math.min(...lineChars.map((item) => item.x)),
        right: Math.max(...lineChars.map((item) => item.x + item.width)),
        start: lineStart,
        end: lineEnd,
        line: lineIndex,
        ...(angle ? { angle } : {})
      };
    })
    .filter((line) => line.text);

  return {
    text: fullText.trimEnd(),
    chars,
    lines,
    runs,
    words: buildTextWords(fullText.trimEnd(), chars),
    source: "pdfjs"
  };
}

function isTextPageModel(value: unknown): value is TextPageModel {
  return isStructuredTextPageModel(value) && isReadableTextModel(value.text);
}

function isStructuredTextPageModel(value: unknown): value is TextPageModel {
  if (typeof value !== "object" || value === null) return false;
  const model = value as Partial<TextPageModel>;
  return (
    typeof model.text === "string" &&
    Array.isArray(model.chars) &&
    model.chars.length > 0 &&
    Array.isArray(model.lines) &&
    model.lines.length > 0 &&
    Array.isArray(model.runs)
  );
}

function isPdfiumRenderResult(value: unknown): value is PdfiumRenderResult {
  if (typeof value !== "object" || value === null) return false;
  const result = value as Partial<PdfiumRenderResult>;
  return (
    result.available === true &&
    typeof result.width === "number" &&
    typeof result.height === "number" &&
    (typeof result.image === "string" ||
      (
        typeof result.bitmap === "object" &&
        result.bitmap !== null &&
        typeof result.bitmap.data === "string" &&
        typeof result.bitmap.width === "number" &&
        typeof result.bitmap.height === "number" &&
        typeof result.bitmap.stride === "number" &&
        typeof result.bitmap.mode === "string"
      ))
  );
}

function isPdfiumTextSelectionResult(value: unknown): value is PdfiumTextSelectionResult {
  if (typeof value !== "object" || value === null) return false;
  const result = value as Partial<PdfiumTextSelectionResult>;
  return result.available === true && (result.empty === true || (typeof result.text === "string" && Array.isArray(result.rects)));
}

function scaleTextPageModel(model: TextPageModel, factor: number): TextPageModel {
  if (factor === 1) return model;
  const scaleChar = (char: TextCharBox): TextCharBox => ({
    ...char,
    x: char.x * factor,
    y: char.y * factor,
    width: char.width * factor,
    height: char.height * factor
  });
  const scaleLine = (line: TextLine): TextLine => ({
    ...line,
    top: line.top * factor,
    bottom: line.bottom * factor,
    left: line.left * factor,
    right: line.right * factor
  });
  const scaleRun = (run: TextRun): TextRun => ({
    ...run,
    top: run.top * factor,
    bottom: run.bottom * factor,
    left: run.left * factor,
    right: run.right * factor,
    chars: run.chars.map(scaleChar)
  });
  const scaleWord = (word: TextWord): TextWord => ({
    ...word,
    top: word.top * factor,
    bottom: word.bottom * factor,
    left: word.left * factor,
    right: word.right * factor
  });

  return {
    ...model,
    chars: model.chars.map(scaleChar),
    lines: model.lines.map(scaleLine),
    runs: model.runs.map(scaleRun),
    words: model.words.map(scaleWord)
  };
}

function isReadableTextModel(text: string) {
  const compact = text.replace(/\s+/g, "");
  if (compact.length < 16) return false;
  if (hasSeverelyCorruptText(text)) return false;

  const letters = compact.match(/[A-Za-z]/g)?.length ?? 0;
  if (letters / compact.length < 0.55) return true;

  const words = text.match(/[A-Za-z]{2,}/g) ?? [];
  const singleLetters = text.match(/\b[A-Za-z]\b/g)?.length ?? 0;
  return words.length >= Math.max(4, singleLetters * 0.35);
}

function hasSeverelyCorruptText(text: string) {
  const compact = text.replace(/\s+/g, "");
  if (!compact) return true;

  let cjkCount = 0;
  let replacementCount = 0;
  let controlCount = 0;
  let suspiciousLatinCount = 0;

  for (const char of compact) {
    const code = char.codePointAt(0) ?? 0;
    if ((code >= 0x4e00 && code <= 0x9fff) || (code >= 0x3400 && code <= 0x4dbf)) cjkCount += 1;
    if (code === 0xfffd) replacementCount += 1;
    if ((code >= 0x0000 && code <= 0x0008) || code === 0x000b || code === 0x000c || (code >= 0x000e && code <= 0x001f)) controlCount += 1;
    if (isSuspiciousLatinMojibakeCode(code)) suspiciousLatinCount += 1;
  }

  const length = compact.length;
  const cjkRatio = cjkCount / length;
  const hardBadRatio = (replacementCount + controlCount) / length;
  const suspiciousLatinRatio = suspiciousLatinCount / length;

  if (hardBadRatio > 0.015) return true;
  if (cjkRatio < 0.02 && suspiciousLatinRatio > 0.08 && suspiciousLatinCount >= 6) return true;
  return false;
}

function isSuspiciousLatinMojibakeCode(code: number) {
  if (code < 0x80 || code > 0x024f) return false;
  // Keep common symbols that often appear correctly in math-heavy papers.
  if ([0x00a0, 0x00b0, 0x00b1, 0x00b7, 0x00d7, 0x00f7].includes(code)) return false;
  return true;
}

function isSpatiallyReliableTextModel(candidate: TextPageModel, reference: TextPageModel) {
  if (!candidate.lines.length || !candidate.chars.length) return false;
  const lineRatio = candidate.lines.length / Math.max(reference.lines.length, 1);
  if (lineRatio < 0.45 || lineRatio > 1.85) return false;

  const candidateBounds = getModelBounds(candidate);
  const referenceBounds = getModelBounds(reference);
  if (!candidateBounds || !referenceBounds) return false;

  const widthRatio = candidateBounds.width / Math.max(referenceBounds.width, 1);
  const heightRatio = candidateBounds.height / Math.max(referenceBounds.height, 1);
  if (widthRatio < 0.45 || widthRatio > 1.45) return false;
  if (heightRatio < 0.45 || heightRatio > 1.45) return false;

  const centerDeltaY = Math.abs(candidateBounds.centerY - referenceBounds.centerY);
  if (centerDeltaY > Math.max(48, referenceBounds.height * 0.18)) return false;

  const heights = candidate.lines.map((line) => line.bottom - line.top).filter((height) => Number.isFinite(height) && height > 0);
  if (!heights.length) return false;
  const medianHeight = median(heights);
  const oddHeights = heights.filter((height) => height > medianHeight * 4 || height < medianHeight * 0.18).length;
  if (oddHeights / heights.length > 0.28) return false;

  const badChars = candidate.chars.filter(
    (char) =>
      !Number.isFinite(char.x) ||
      !Number.isFinite(char.y) ||
      !Number.isFinite(char.width) ||
      !Number.isFinite(char.height) ||
      char.width <= 0 ||
      char.height <= 0
  ).length;
  return badChars / candidate.chars.length < 0.02;
}

function getModelBounds(model: TextPageModel) {
  const visibleChars = model.chars.filter((char) => char.char.trim());
  if (!visibleChars.length) return null;
  const left = Math.min(...visibleChars.map((char) => char.x));
  const right = Math.max(...visibleChars.map((char) => char.x + char.width));
  const top = Math.min(...visibleChars.map((char) => char.y));
  const bottom = Math.max(...visibleChars.map((char) => char.y + char.height));
  return {
    left,
    right,
    top,
    bottom,
    width: right - left,
    height: bottom - top,
    centerY: (top + bottom) / 2
  };
}

function median(values: number[]) {
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

function shouldTryOcrFallback(model: TextPageModel) {
  const compact = model.text.replace(/\s+/g, "");
  if (compact.length < 24) return true;
  if (!model.words.length) return true;
  return hasSeverelyCorruptText(model.text);
}

function buildTextWords(text: string, chars: TextCharBox[]) {
  const words: TextWord[] = [];
  const lines = Array.from(new Set(chars.map((char) => char.line)));

  lines.forEach((line) => {
    const lineChars = chars
      .filter((char) => char.line === line)
      .sort((left, right) => left.index - right.index);
    let current: TextCharBox[] = [];

    const pushWord = () => {
      if (!current.length) return;
      const start = current[0].index;
      const last = current[current.length - 1];
      const end = extendWordEnd(text, last.index + 1);
      words.push({
        text: text.slice(start, end),
        line,
        start,
        end,
        left: Math.min(...current.map((char) => char.x)),
        right: Math.max(...current.map((char) => char.x + char.width)),
        top: Math.min(...current.map((char) => char.y)),
        bottom: Math.max(...current.map((char) => char.y + char.height))
      });
      current = [];
    };

    lineChars.forEach((char) => {
      const previous = current[current.length - 1];
      if (previous && char.index > previous.index + 1 && /\s/.test(text.slice(previous.index + 1, char.index))) {
        pushWord();
      }
      if (isWordSelectionChar(char.char)) {
        current.push(char);
      } else {
        pushWord();
      }
    });
    pushWord();
  });

  return words.filter((word) => word.text.trim());
}

function isWordSelectionChar(char: string) {
  return /[A-Za-z0-9\u00C0-\u024F\u0370-\u03FF\u0400-\u04FF\u4e00-\u9fff]/.test(char);
}

function extendWordEnd(text: string, rawEnd: number) {
  let end = rawEnd;
  while (end < text.length && /['’.,;:!?%)]/.test(text[end])) end += 1;
  return end;
}

function getAverageRunCharWidth(runs: Array<{ chars: TextCharBox[] }>) {
  const widths = runs.flatMap((run) => run.chars.filter((char) => char.char.trim()).map((char) => char.width));
  return widths.reduce((sum, width) => sum + width, 0) / Math.max(widths.length, 1);
}

function getTextCharWeight(char: string) {
  if (/\s/.test(char)) return 0.42;
  if (/[ilI1|.,:;!'"`]/.test(char)) return 0.46;
  if (/[mwMW@%&]/.test(char)) return 1.38;
  if (/[\u4e00-\u9fff]/.test(char)) return 1.05;
  if (/[A-Z]/.test(char)) return 1.08;
  return 1;
}

const textMeasureCanvas = document.createElement("canvas");
const textMeasureContext = textMeasureCanvas.getContext("2d");
const textMeasureCache = new Map<string, number[]>();

function getTextCharWeights(text: string, fontSize: number, fontFamily: string) {
  const cacheKey = `${fontSize.toFixed(2)}:${fontFamily}:${text}`;
  const cached = textMeasureCache.get(cacheKey);
  if (cached) return cached;

  const fallback = Array.from(text).map(getTextCharWeight);
  if (!textMeasureContext) return fallback;

  textMeasureContext.font = `${fontSize}px ${fontFamily}`;
  const chars = Array.from(text);
  const weights = chars.map((char, index) => {
    const before = textMeasureContext.measureText(chars.slice(0, index).join("")).width;
    const after = textMeasureContext.measureText(chars.slice(0, index + 1).join("")).width;
    const width = after - before;
    return width > 0 ? width : getTextCharWeight(char);
  });
  textMeasureCache.set(cacheKey, weights);
  return weights;
}

function trimTextItemGeometry(text: string, left: number, width: number, fontSize: number, fontFamily: string) {
  const leading = text.match(/^\s*/)?.[0] ?? "";
  const trailing = text.match(/\s*$/)?.[0] ?? "";
  if (!leading && !trailing) return { left, width };

  const weights = getTextCharWeights(text, fontSize, fontFamily);
  const totalWeight = weights.reduce((sum, weight) => sum + weight, 0) || 1;
  const leadingWeight = weights.slice(0, Array.from(leading).length).reduce((sum, weight) => sum + weight, 0);
  const trailingWeight = weights.slice(weights.length - Array.from(trailing).length).reduce((sum, weight) => sum + weight, 0);
  const leadingWidth = width * (leadingWeight / totalWeight);
  const trailingWidth = width * (trailingWeight / totalWeight);
  return {
    left: left + leadingWidth,
    width: Math.max(1, width - leadingWidth - trailingWidth)
  };
}

function isTextItem(item: unknown): item is { str: string; transform: number[]; width: number; height: number; fontName?: string } {
  return (
    typeof item === "object" &&
    item !== null &&
    "str" in item &&
    "transform" in item &&
    "width" in item &&
    "height" in item &&
    typeof (item as { str: unknown }).str === "string" &&
    Array.isArray((item as { transform: unknown }).transform) &&
    typeof (item as { width: unknown }).width === "number" &&
    typeof (item as { height: unknown }).height === "number" &&
    (!("fontName" in item) || typeof (item as { fontName: unknown }).fontName === "string")
  );
}

function repairSelectionText(selection: TextSelectionState, lines: TextLine[] | undefined) {
  const selected = selection.text.replace(/\s+/g, " ").trim();
  if (!selected || !lines?.length) return selection.text;

  const selectedLower = selected.toLowerCase();
  const candidate = lines.find((line) => {
    const lineLower = line.text.toLowerCase();
    return lineLower.startsWith(selectedLower) || lineLower.includes(selectedLower);
  });

  if (!candidate) return selection.text;

  const lineLower = candidate.text.toLowerCase();
  const start = lineLower.indexOf(selectedLower);
  if (start < 0) return selection.text;

  const remainder = candidate.text.slice(start + selected.length);
  if (!remainder || remainder.length > 24) return selection.text;
  if (/^\s*[.;,:)\]\}，。；：、]/.test(remainder) || selected.length / candidate.text.length > 0.72) {
    return candidate.text.slice(start, start + selected.length + remainder.length).trim();
  }

  return selection.text;
}

function hitTestTextChar(
  model: TextPageModel | null,
  point: { x: number; y: number },
  affinity: "normal" | "start" | "forwardEnd" | "backwardEnd" = "normal",
  angle?: number,
  previousEnd?: number | null
) {
  if (!model?.chars.length) return null;
  if (model.source === "pdfium" || model.lines.some((line) => line.angle)) {
    return hitTestPdfiumTextChar(model, point, affinity, angle, previousEnd);
  }

  const wordBoundary = hitTestTextWordBoundary(model, point, affinity);
  if (wordBoundary !== null) return wordBoundary;

  const line = pickTextLineAtPoint(model, point);
  if (!line) return null;

  const sorted = model.chars.filter((char) => char.line === line.line).sort((left, right) => left.x - right.x || left.index - right.index);
  if (!sorted.length) return null;
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  if (point.x <= first.x) return first.index;
  if (point.x >= last.x + last.width) return last.index + 1;

  const directHit = getNearestTextChar(sorted.filter((char) => point.x >= char.x && point.x <= char.x + char.width), point.x);
  if (directHit) {
    if (affinity === "start") return directHit.index;
    if (affinity === "forwardEnd") {
      const previous = model.chars.find((char) => char.index === directHit.index - 1);
      const isWordStart = Boolean(previous && /\s/.test(previous.char) && directHit.char.trim());
      const threshold = isWordStart ? 1 : 0.96;
      return point.x > directHit.x + directHit.width * threshold ? directHit.index + 1 : directHit.index;
    }
    if (affinity === "backwardEnd") return point.x > directHit.x + directHit.width * 0.18 ? directHit.index + 1 : directHit.index;
    return point.x > directHit.x + directHit.width / 2 ? directHit.index + 1 : directHit.index;
  }

  for (let index = 0; index < sorted.length - 1; index += 1) {
    const current = sorted[index];
    const next = sorted[index + 1];
    if (point.x > current.x + current.width && point.x < next.x) {
      if (affinity === "forwardEnd") return current.index + 1;
      if (affinity === "backwardEnd") return next.index;
      const middle = (current.x + current.width + next.x) / 2;
      return point.x < middle ? current.index + 1 : next.index;
    }
  }

  return last.index + 1;
}

function hitTestPdfiumTextChar(
  model: TextPageModel,
  point: { x: number; y: number },
  affinity: "normal" | "start" | "forwardEnd" | "backwardEnd",
  angle?: number,
  previousEnd?: number | null
) {
  const line = pickPdfiumTextLineAtPoint(model, point, angle, previousEnd);
  if (!line) return null;

  const vertical = (line.angle ?? 0) % 180 !== 0;
  const direction = (line.angle ?? 0) >= 180 ? -1 : 1;
  const along = direction * (vertical ? point.y : point.x);
  const chars = model.chars
    .filter((char) => char.line === line.line && char.char.trim() && char.width > 0)
    .map((char) => {
      const position = vertical ? char.y : char.x;
      const size = vertical ? char.height : char.width;
      return { index: char.index, start: direction === 1 ? position : -position - size, size };
    })
    .sort((left, right) => left.start - right.start || left.index - right.index);
  if (!chars.length) return null;

  const first = chars[0];
  const last = chars[chars.length - 1];
  if (along <= first.start) return first.index;
  if (along >= last.start + last.size) return last.index + 1;

  const hit = chars.find((char) => along >= char.start && along <= char.start + char.size);
  if (hit) {
    const ratio = hit.size > 0 ? (along - hit.start) / hit.size : 0;
    if (affinity === "start") return ratio > 0.5 ? hit.index + 1 : hit.index;
    if (affinity === "backwardEnd") return ratio > 0.5 ? hit.index + 1 : hit.index;
    return ratio >= 0.5 ? hit.index + 1 : hit.index;
  }

  for (let index = 0; index < chars.length - 1; index += 1) {
    const current = chars[index];
    const next = chars[index + 1];
    if (along > current.start + current.size && along < next.start) {
      const middle = (current.start + current.size + next.start) / 2;
      return along < middle ? current.index + 1 : next.index;
    }
  }

  return last.index + 1;
}

function hitTestTextWordBoundary(
  model: TextPageModel,
  point: { x: number; y: number },
  affinity: "normal" | "start" | "forwardEnd" | "backwardEnd"
) {
  if (!model.words?.length) return null;
  const selectedLine = pickTextLineAtPoint(model, point);
  const line = selectedLine?.line;
  const lineWords = model.words
    .filter((word) => word.line === line)
    .sort((left, right) => left.left - right.left || left.start - right.start);
  if (!lineWords.length) return null;

  const first = lineWords[0];
  const last = lineWords[lineWords.length - 1];
  if (point.x <= first.left) return first.start;
  if (point.x >= last.right) return last.end;

  const hit = lineWords.find((word) => point.x >= word.left && point.x <= word.right);
  if (hit) {
    return hitTestTextWordCharacterBoundary(model, hit, point.x, affinity);
  }

  for (let index = 0; index < lineWords.length - 1; index += 1) {
    const current = lineWords[index];
    const next = lineWords[index + 1];
    if (point.x > current.right && point.x < next.left) {
      if (affinity === "forwardEnd") return current.end;
      if (affinity === "backwardEnd") return next.start;
      const middle = (current.right + next.left) / 2;
      return point.x < middle ? current.end : next.start;
    }
  }

  return null;
}

function pickTextLineAtPoint(model: TextPageModel, point: { x: number; y: number }) {
  if (!model.lines.length) return null;
  const visibleChars = model.chars.filter((char) => char.char.trim() && char.width > 0 && char.height > 0);
  const charWidths = visibleChars.map((char) => char.width).filter((width) => Number.isFinite(width) && width > 0);
  const xSlop = Math.max(2, median(charWidths) * 0.65);
  const nearbyChars = visibleChars.filter((char) => point.x >= char.x - xSlop && point.x <= char.x + char.width + xSlop);
  if (nearbyChars.length) {
    const closestChar = nearbyChars
      .map((char) => {
        const dx = point.x < char.x ? char.x - point.x : point.x > char.x + char.width ? point.x - (char.x + char.width) : 0;
        const dy = point.y < char.y ? char.y - point.y : point.y > char.y + char.height ? point.y - (char.y + char.height) : 0;
        const centerY = char.y + char.height / 2;
        return {
          char,
          score: dx * 0.35 + (dy > 0 ? dy : Math.abs(point.y - centerY) * 0.18)
        };
      })
      .sort((left, right) => left.score - right.score || left.char.index - right.char.index)[0]?.char;
    const line = model.lines.find((item) => item.line === closestChar?.line);
    if (line) return line;
  }

  const sortedLines = model.lines
    .map((line) => ({
      ...line,
      center: (line.top + line.bottom) / 2
    }))
    .sort((left, right) => left.center - right.center);

  for (let index = 0; index < sortedLines.length; index += 1) {
    const previous = sortedLines[index - 1];
    const current = sortedLines[index];
    const next = sortedLines[index + 1];
    const upper = previous ? (previous.center + current.center) / 2 : current.top - getLineFallbackHalfHeight(model);
    const lower = next ? (current.center + next.center) / 2 : current.bottom + getLineFallbackHalfHeight(model);
    if (point.y >= upper && point.y < lower) return current;
  }

  return sortedLines
    .map((line) => ({ line, distance: Math.abs(point.y - line.center) }))
    .sort((left, right) => left.distance - right.distance)[0]?.line ?? null;
}

function pickPdfiumTextLineAtPoint(
  model: TextPageModel,
  point: { x: number; y: number },
  angle?: number,
  previousEnd?: number | null
) {
  const candidates = model.lines
    .filter((line) => (angle === undefined || (line.angle ?? 0) === angle) && line.right > line.left && line.bottom > line.top)
    .map((line) => {
      const vertical = (line.angle ?? 0) % 180 !== 0;
      const cross = vertical ? point.x : point.y;
      const crossStart = vertical ? line.left : line.top;
      const crossEnd = vertical ? line.right : line.bottom;
      const along = vertical ? point.y : point.x;
      const alongStart = vertical ? line.top : line.left;
      const alongEnd = vertical ? line.bottom : line.right;
      const alongGap = Math.max(0, alongStart - along, along - alongEnd);
      const crossGap = Math.max(0, crossStart - cross, cross - crossEnd);
      return {
        line,
        alongStart,
        alongEnd,
        alongGap,
        crossGap,
        thickness: crossEnd - crossStart,
        distance: Math.hypot(alongGap, crossGap),
        centerDistance: Math.abs(cross - (crossStart + crossEnd) / 2)
      };
    })
    .sort((left, right) =>
      left.distance - right.distance || left.centerDistance - right.centerDistance || left.line.line - right.line.line
    );
  const nearest = candidates[0];
  if (!nearest) return null;
  if (previousEnd == null || nearest.distance === 0) return nearest.line;

  const previous = candidates.find(({ line }) => line.start <= previousEnd && previousEnd <= line.end);
  if (!previous) return nearest.line;

  const sharesTextFlow = (candidate: typeof nearest) =>
    candidate.alongStart < previous.alongEnd && candidate.alongEnd > previous.alongStart;
  const inFlow = candidates.find(sharesTextFlow);
  // A drag through the gutter should stay on nearby lines in its current column
  // until it reaches the other column's text.
  const target = !sharesTextFlow(nearest) && inFlow && inFlow.crossGap <= Math.max(8, previous.thickness * 1.5)
    ? inFlow
    : nearest;
  const margin = Math.max(2, previous.thickness * 0.25);
  if (sharesTextFlow(target) && previous.distance <= target.distance + margin) return previous.line;
  return target.line;
}

function getLineFallbackHalfHeight(model: TextPageModel) {
  const heights = model.lines.map((line) => line.bottom - line.top).filter((height) => Number.isFinite(height) && height > 0);
  return Math.max(8, median(heights) * 0.9);
}

function hitTestTextWordCharacterBoundary(
  model: TextPageModel,
  word: TextWord,
  x: number,
  affinity: "normal" | "start" | "forwardEnd" | "backwardEnd"
) {
  const chars = model.chars
    .filter((char) => char.index >= word.start && char.index < word.end && char.char.trim())
    .sort((left, right) => left.index - right.index);
  if (!chars.length) return affinity === "forwardEnd" ? word.end : word.start;

  const first = chars[0];
  const last = chars[chars.length - 1];
  if (x <= first.x) return word.start;
  if (x >= last.x + last.width) return word.end;

  const hit = chars.find((char) => x >= char.x && x <= char.x + char.width);
  if (hit) {
    const ratio = hit.width > 0 ? (x - hit.x) / hit.width : 0;
    if (affinity === "start") return ratio > 0.72 ? hit.index + 1 : hit.index;
    if (affinity === "forwardEnd") return ratio > 0.38 ? Math.min(hit.index + 1, word.end) : hit.index;
    if (affinity === "backwardEnd") return ratio > 0.62 ? Math.min(hit.index + 1, word.end) : hit.index;
    return ratio > 0.5 ? Math.min(hit.index + 1, word.end) : hit.index;
  }

  for (let index = 0; index < chars.length - 1; index += 1) {
    const current = chars[index];
    const next = chars[index + 1];
    if (x > current.x + current.width && x < next.x) {
      const middle = (current.x + current.width + next.x) / 2;
      return x < middle ? current.index + 1 : next.index;
    }
  }

  return word.end;
}

function getNearestTextChar(chars: TextCharBox[], x: number) {
  if (!chars.length) return null;
  return chars
    .map((char) => ({
      char,
      distance: Math.abs(x - (char.x + char.width / 2))
    }))
    .sort((left, right) => left.distance - right.distance || left.char.index - right.char.index)[0].char;
}

function buildSelectionLines(lines: TextLine[], mathUnits: MathSelectionUnit[]) {
  const byLine = new Map<number, SelectionLine>();
  const markers: SelectionLine[] = [];
  const textRows: SelectionLine[] = [];
  for (const { line, left, right, top, bottom, angle, text } of lines) {
    if ((angle ?? 0) % 180 === 0 && right > left && bottom > top) {
      const row = { line, left, right, top, bottom, limits: {} };
      byLine.set(line, row);
      if (/^[\p{N}*,†‡\s]{1,8}$/u.test(text)) markers.push(row);
      else textRows.push(row);
    }
  }
  const center = (row: SelectionLine) => (row.top + row.bottom) / 2;
  for (const marker of markers) {
    // PDF extraction can put raised reference numbers on a separate line.
    const parent = textRows.find((row) => {
      const height = row.bottom - row.top;
      const raise = center(row) - center(marker);
      return marker.bottom - marker.top <= height * 0.75 &&
        marker.bottom > row.top && raise >= height * 0.2 && raise <= height * 0.65 &&
        marker.left >= row.left - height && marker.right <= row.right + height;
    });
    if (parent) {
      parent.top = Math.min(parent.top, marker.top);
      parent.left = Math.min(parent.left, marker.left);
      parent.right = Math.max(parent.right, marker.right);
      byLine.set(marker.line, parent);
    }
  }
  for (const unit of mathUnits) {
    const row = byLine.get(unit.line);
    if (unit.kind === "inline" && row) {
      row.top = Math.min(row.top, unit.top);
      row.bottom = Math.max(row.bottom, unit.bottom);
    }
  }

  const rows = [...new Set(byLine.values())].sort((left, right) => center(left) - center(right));
  // Only rows in the same horizontal text area should leave room for one another.
  for (const [index, upper] of rows.entries()) {
    for (let next = index + 1; next < rows.length; next += 1) {
      const lower = rows[next];
      if (upper.right <= lower.left || lower.right <= upper.left) continue;
      const centerGap = center(lower) - center(upper);
      const tallerHeight = Math.max(upper.bottom - upper.top, lower.bottom - lower.top);
      if (centerGap < tallerHeight * 0.55) continue;
      const separator = upper.bottom <= lower.top
        ? (upper.bottom + lower.top) / 2
        : (center(upper) + center(lower)) / 2;
      upper.limits.bottom = Math.min(upper.limits.bottom ?? Infinity, separator);
      lower.limits.top = Math.max(lower.limits.top ?? -Infinity, separator);
    }
  }
  return byLine;
}

function buildTextSelectionGeometry(
  model: TextPageModel | null,
  startIndex: number,
  endIndex: number,
  pageSize: { width: number; height: number }
) {
  if (!model) return null;
  const range = snapTextSelectionRange(model.text, Math.min(startIndex, endIndex), Math.max(startIndex, endIndex));
  const trimmedRange = trimSelectionWhitespace(model.text, range.start, range.end);
  const start = trimmedRange.start;
  const end = trimmedRange.end;
  if (end <= start) return null;

  const inRange = (index: number) => index >= start && index < end;
  const firstLine = model.lines.find((line) => line.start <= start && start < line.end);
  const lastLine = model.lines.find((line) => line.start <= end - 1 && end - 1 < line.end);
  const excludedLines = new Set<number>();
  if (firstLine && lastLine && firstLine !== lastLine && !firstLine.angle && !lastLine.angle) {
    const overlap = Math.min(firstLine.right, lastLine.right) - Math.max(firstLine.left, lastLine.left);
    const tolerance = Math.max(firstLine.bottom - firstLine.top, lastLine.bottom - lastLine.top);
    // A third flow can be interleaved in the extracted indices even when both
    // anchors sit in the same column. Keep intentional drags between columns intact.
    if (overlap >= tolerance) {
      const left = Math.min(firstLine.left, lastLine.left) - tolerance;
      const right = Math.max(firstLine.right, lastLine.right) + tolerance;
      for (const line of model.lines) {
        const row = model.selectionLines?.get(line.line) ?? line;
        if (line.start < end && line.end > start && (row.right < left || row.left > right)) excludedLines.add(line.line);
      }
    }
  }
  const selectedCharsInRange = model.chars.filter((char) => inRange(char.index) && !excludedLines.has(char.line));
  const selectedIndices = new Set(selectedCharsInRange.map((char) => char.index));
  const selectedMath = model.mathUnits?.filter((unit) => unit.indices.some((index) => selectedIndices.has(index))) ?? [];
  const displays = selectedMath.filter((unit) => unit.kind === "display");
  const formulaOnly = displays.some((unit) => start >= unit.start && end <= unit.end);
  const extraIndices = new Set(selectedMath.flatMap((unit) => unit.indices));
  const selectedChars = extraIndices.size
    ? model.chars.filter((char) => (!formulaOnly && selectedIndices.has(char.index)) || extraIndices.has(char.index))
    : selectedCharsInRange;
  const visibleSelectedChars = selectedChars.filter((char) => char.char.trim());
  if (!visibleSelectedChars.length) return null;
  const displayIndices = new Set(displays.flatMap((unit) => unit.indices));
  const inlineLines = new Map(selectedMath.filter((unit) => unit.kind === "inline")
    .flatMap((unit) => unit.indices.map((index) => [index, unit.line] as const)));
  const rectSource = visibleSelectedChars.filter((char) => !displayIndices.has(char.index)).map((char) => {
    const sourceLine = inlineLines.get(char.index) ?? char.line;
    const line = model.selectionLines?.get(sourceLine)?.line ?? sourceLine;
    return line !== char.line ? { ...char, line } : char;
  });

  const lineRects = Array.from(new Set(rectSource.map((item) => item.line))).map((line) => {
    const lineItems = rectSource.filter((item) => item.line === line);
    const row = model.selectionLines?.get(line);
    const left = Math.min(...lineItems.map((item) => item.x));
    const right = Math.max(...lineItems.map((item) => item.x + item.width));
    const top = row?.top ?? Math.min(...lineItems.map((item) => item.y));
    const bottom = row?.bottom ?? Math.max(...lineItems.map((item) => item.y + item.height));
    const vertical = (lineItems[0].angle ?? 0) % 180 !== 0;
    return {
      index: Math.min(...lineItems.map((item) => item.index)),
      overlay: {
        x: left / pageSize.width,
        width: (right - left) / pageSize.width,
        y: top / pageSize.height,
        height: (bottom - top) / pageSize.height,
        vertical,
        lineLimits: row && {
          top: row.limits.top === undefined ? undefined : row.limits.top / pageSize.height,
          bottom: row.limits.bottom === undefined ? undefined : row.limits.bottom / pageSize.height
        }
      }
    };
  });
  const selectionRects = [
    ...lineRects,
    ...displays.map((unit) => ({
      index: unit.start,
      overlay: {
        x: unit.left / pageSize.width,
        y: unit.top / pageSize.height,
        width: (unit.right - unit.left) / pageSize.width,
        height: (unit.bottom - unit.top) / pageSize.height,
        formula: true
      }
    }))
  ].sort((left, right) => left.index - right.index);
  const selectedText = selectedMath.length
    ? buildMathSelectionText(model.text, visibleSelectedChars)
    : buildSelectionTextFromModel(model, start, end, visibleSelectedChars, excludedLines.size > 0);
  if (!selectedText || !selectionRects.length) return null;
  return {
    text: selectedText,
    filteredFlows: excludedLines.size > 0,
    overlayRects: selectionRects.map(({ overlay }) => overlay),
    range: {
      start: Math.min(start, ...extraIndices),
      end: Math.max(end, ...selectedMath.map((unit) => unit.end)),
      text: selectedText
    }
  };
}

function buildMathSelectionText(text: string, chars: TextCharBox[]) {
  let copied = "";
  let previous: TextCharBox | undefined;
  for (const char of [...chars].sort((left, right) => left.index - right.index)) {
    if (previous) {
      const gap = text.slice(previous.index + previous.char.length, char.index);
      copied += previous.line !== char.line ? "\n" : /^\s*$/u.test(gap) ? gap : " ";
    }
    copied += text.slice(char.index, char.index + char.char.length);
    previous = char;
  }
  return normalizeCopiedTextLineBreaks(copied.replace(/[ \t]+/g, " "));
}

function buildCustomTextSelection(
  model: TextPageModel | null,
  startIndex: number,
  endIndex: number,
  pageSize: { width: number; height: number }
) {
  const selection = buildTextSelectionGeometry(model, startIndex, endIndex, pageSize);
  if (!selection) return null;
  const firstRect = selection.overlayRects[0];
  return {
    ...selection,
    toolbarPoint: {
      left: pageSize.width * (firstRect.x + firstRect.width / 2),
      top: pageSize.height * firstRect.y
    }
  };
}

function buildSelectionTextFromModel(model: TextPageModel, start: number, end: number, chars: TextCharBox[], filteredFlows: boolean) {
  if (model.source !== "pdfium" && !filteredFlows) return normalizeCopiedTextLineBreaks(model.text.slice(start, end).replace(/\s+\n/g, "\n"));

  const selectedChars = [...chars].sort((left, right) => left.line - right.line || left.index - right.index);
  if (!selectedChars.length) return "";

  const lines = Array.from(new Set(selectedChars.map((char) => char.line)))
    .sort((left, right) => left - right)
    .map((line) => {
      const lineChars = selectedChars.filter((char) => char.line === line);
      const lineInfo = model.lines.find((item) => item.line === line);
      const lineStart = Math.max(lineInfo?.start ?? 0, Math.min(...lineChars.map((char) => char.index)));
      const lineEnd = Math.min(lineInfo?.end ?? model.text.length, Math.max(...lineChars.map((char) => char.index + 1)));
      return model.text.slice(lineStart, lineEnd).replace(/[ \t]+/g, " ").trim();
    })
    .filter(Boolean);

  return normalizeCopiedTextLineBreaks(lines.join("\n"));
}

function normalizeCopiedTextLineBreaks(text: string) {
  return text
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n[ \t]+/g, "\n")
    .trim();
}


function boundingAnnotationRect(rects: AnnotationRect[]): AnnotationRect {
  const left = Math.min(...rects.map((rect) => rect.x));
  const top = Math.min(...rects.map((rect) => rect.y));
  const right = Math.max(...rects.map((rect) => rect.x + rect.width));
  const bottom = Math.max(...rects.map((rect) => rect.y + rect.height));
  return {
    x: left,
    y: top,
    width: right - left,
    height: bottom - top
  };
}

function buildPdfiumNativeSelection(result: PdfiumTextSelectionResult, pageSize: { width: number; height: number }) {
  if (result.empty || !result.text?.trim() || !result.rects?.length) return null;
  const rawRects = result.rects.map((rect) => ({
    x: rect.x / pageSize.width,
    y: rect.y / pageSize.height,
    width: rect.width / pageSize.width,
    height: rect.height / pageSize.height
  }));
  const firstRect = rawRects[0];
  const selectedText = result.text.trim();
  const range =
    Number.isFinite(result.start) && Number.isFinite(result.end)
      ? {
          start: result.start ?? 0,
          end: result.end ?? 0,
          text: selectedText
        }
      : undefined;
  return {
    text: selectedText,
    overlayRects: rawRects,
    range,
    toolbarPoint: {
      left: pageSize.width * (firstRect.x + firstRect.width / 2),
      top: pageSize.height * firstRect.y
    }
  };
}

function snapTextSelectionRange(text: string, rawStart: number, rawEnd: number) {
  return {
    start: Math.max(0, rawStart),
    end: Math.min(text.length, rawEnd)
  };
}

function trimSelectionWhitespace(text: string, rawStart: number, rawEnd: number) {
  let start = rawStart;
  let end = rawEnd;
  while (start < end && /\s/.test(text[start])) start += 1;
  while (end > start && /\s/.test(text[end - 1])) end -= 1;
  return { start, end };
}

function isSheetVisible(sheet: PaperSheetNote, visiblePages: number[]) {
  return visiblePages.includes(sheet.page);
}

function sameSheetPage(left: PaperSheetNote, right: PaperSheetNote) {
  return left.page === right.page;
}

function sheetPageLabel(sheet: PaperSheetNote) {
  return `第 ${sheet.page} 页`;
}

function pageRenderCacheKey(pageNumber: number, scale: number, rotation: number, pixelRatio = window.devicePixelRatio || 1) {
  return `${pageNumber}:${scale}:${rotation}:${Math.round(pixelRatio * 100)}`;
}

function isPdfiumRenderEnabled() {
  return Boolean(window.pdfReadingRender);
}

function isDevMode() {
  return import.meta.env.DEV;
}

function logRenderEngine(page: number, engine: "pdfium" | "pdfjs" | "pdfjs-fallback") {
  if (!isDevMode()) return;
  console.info(`[Mutsumi] 第${page}页渲染: ${engine}`);
}

function nextFrame() {
  return new Promise<void>((resolve) => {
    window.setTimeout(resolve, 0);
  });
}

function canvasToPngData(canvas: HTMLCanvasElement) {
  return new Promise<ArrayBuffer | null>((resolve) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        resolve(null);
        return;
      }
      blob.arrayBuffer().then(resolve).catch(() => resolve(null));
    }, "image/png");
  });
}

function drawPdfiumBitmap(
  context: CanvasRenderingContext2D,
  bitmap: { data: string; width: number; height: number; stride: number; mode: string }
) {
  const bytes = base64ToBytes(bitmap.data);
  const imageData = context.createImageData(bitmap.width, bitmap.height);
  const channels = ["BGRA", "RGBA", "BGRx", "RGBx"].includes(bitmap.mode) ? 4 : 3;

  for (let y = 0; y < bitmap.height; y += 1) {
    for (let x = 0; x < bitmap.width; x += 1) {
      const source = y * bitmap.stride + x * channels;
      const target = (y * bitmap.width + x) * 4;
      if (bitmap.mode === "RGBA" || bitmap.mode === "RGBx") {
        imageData.data[target] = bytes[source] ?? 255;
        imageData.data[target + 1] = bytes[source + 1] ?? 255;
        imageData.data[target + 2] = bytes[source + 2] ?? 255;
        imageData.data[target + 3] = bitmap.mode === "RGBx" ? 255 : bytes[source + 3] ?? 255;
      } else {
        imageData.data[target] = bytes[source + 2] ?? 255;
        imageData.data[target + 1] = bytes[source + 1] ?? 255;
        imageData.data[target + 2] = bytes[source] ?? 255;
        imageData.data[target + 3] = bitmap.mode === "BGRx" ? 255 : channels === 4 ? bytes[source + 3] ?? 255 : 255;
      }
    }
  }

  context.putImageData(imageData, 0, 0);
}

function applyCanvasHighlights(
  context: CanvasRenderingContext2D,
  cssSize: { width: number; height: number },
  pixelRatio: number,
  annotations: PaperAnnotation[],
  backgroundCanvas?: HTMLCanvasElement | null
) {
  const highlightAnnotations = annotations.filter((annotation) => annotation.style === "highlight");
  if (!highlightAnnotations.length) return;

  const canvas = context.canvas;
  const overlayData = context.createImageData(canvas.width, canvas.height);
  const output = overlayData.data;
  const backgroundContext = backgroundCanvas?.getContext("2d") ?? null;
  const backgroundData =
    backgroundContext && backgroundCanvas?.width === canvas.width && backgroundCanvas?.height === canvas.height
      ? backgroundContext.getImageData(0, 0, canvas.width, canvas.height).data
      : null;

  highlightAnnotations.forEach((annotation) => {
    const [red, green, blue] = hexToRgb(highlightDisplayColor(annotation.color));
    const alpha = annotation.kind === "text" ? 0.66 : 0.72;

    annotationRects(annotation).forEach((rect) => {
      const left = Math.max(0, Math.floor(rect.x * cssSize.width * pixelRatio));
      const top = Math.max(0, Math.floor(rect.y * cssSize.height * pixelRatio));
      const right = Math.min(canvas.width, Math.ceil((rect.x + rect.width) * cssSize.width * pixelRatio));
      const bottom = Math.min(canvas.height, Math.ceil((rect.y + rect.height) * cssSize.height * pixelRatio));

      for (let y = top; y < bottom; y += 1) {
        for (let x = left; x < right; x += 1) {
          const index = (y * canvas.width + x) * 4;
          const coverage = backgroundData
            ? highlightBackgroundCoverage(backgroundData[index], backgroundData[index + 1], backgroundData[index + 2])
            : 1;
          if (coverage <= 0) continue;

          const nextAlpha = Math.round(255 * alpha * coverage);
          if (nextAlpha <= output[index + 3]) continue;
          output[index] = red;
          output[index + 1] = green;
          output[index + 2] = blue;
          output[index + 3] = nextAlpha;
        }
      }
    });
  });

  context.putImageData(overlayData, 0, 0);
}

function highlightBackgroundCoverage(red: number, green: number, blue: number) {
  const luma = red * 0.299 + green * 0.587 + blue * 0.114;
  const chroma = Math.max(red, green, blue) - Math.min(red, green, blue);

  if (luma >= 244) return 1;
  if (luma >= 220) return 0.72 + ((luma - 220) / 24) * 0.28;
  if (luma >= 188 && chroma <= 52) return ((luma - 188) / 32) * 0.58;
  return 0;
}

function buildHighlightExclusionRects(
  rect: AnnotationRect,
  cssSize: { width: number; height: number },
  pixelRatio: number,
  textModel?: TextPageModel | null
) {
  if (!textModel?.chars?.length) return [] as Array<{ left: number; top: number; right: number; bottom: number }>;

  const rectLeft = rect.x * cssSize.width;
  const rectTop = rect.y * cssSize.height;
  const rectRight = (rect.x + rect.width) * cssSize.width;
  const rectBottom = (rect.y + rect.height) * cssSize.height;

  return textModel.chars
    .filter((char) => char.char.trim())
    .filter((char) => {
      const charLeft = char.x;
      const charTop = char.y;
      const charRight = char.x + char.width;
      const charBottom = char.y + char.height;
      return !(charRight <= rectLeft || charLeft >= rectRight || charBottom <= rectTop || charTop >= rectBottom);
    })
    .map((char) => {
      const expandX = Math.max(1 * pixelRatio, char.width * pixelRatio * 0.05);
      const expandY = Math.max(1.25 * pixelRatio, char.height * pixelRatio * 0.16);
      return {
        left: Math.max(0, Math.floor(char.x * pixelRatio - expandX)),
        top: Math.max(0, Math.floor(char.y * pixelRatio - expandY)),
        right: Math.min(Math.ceil((char.x + char.width) * pixelRatio + expandX), Math.ceil(cssSize.width * pixelRatio)),
        bottom: Math.min(Math.ceil((char.y + char.height) * pixelRatio + expandY), Math.ceil(cssSize.height * pixelRatio))
      };
    });
}

function isPointInsideRects(x: number, y: number, rects: Array<{ left: number; top: number; right: number; bottom: number }>) {
  for (const rect of rects) {
    if (x >= rect.left && x < rect.right && y >= rect.top && y < rect.bottom) return true;
  }
  return false;
}

function hexToRgb(color: string) {
  const normalized = color.startsWith("#") ? color.slice(1) : color;
  if (normalized.length !== 6) return [255, 230, 111] as const;
  const red = Number.parseInt(normalized.slice(0, 2), 16);
  const green = Number.parseInt(normalized.slice(2, 4), 16);
  const blue = Number.parseInt(normalized.slice(4, 6), 16);
  if (![red, green, blue].every(Number.isFinite)) return [255, 230, 111] as const;
  return [red, green, blue] as const;
}

function base64ToBytes(value: string) {
  const binary = window.atob(value);
  const bytes = new Uint8ClampedArray(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

function warmPageCanvasCache(
  pdf: PdfDocument,
  pageNumber: number,
  scale: number,
  rotation: number,
  pixelRatio: number,
  pageCanvasCache: PageCanvasCache,
  isCancelled: () => boolean
) {
  const key = pageRenderCacheKey(pageNumber, scale, rotation, pixelRatio);
  if (pageCanvasCache.has(key)) return;

  pdf.getPage(pageNumber)
    .then((page) => {
      if (isCancelled() || pageCanvasCache.has(key)) return;
      const viewport = page.getViewport({ scale, rotation });
      const canvas = document.createElement("canvas");
      const context = canvas.getContext("2d");
      if (!context) return;

      canvas.width = Math.floor(viewport.width * pixelRatio);
      canvas.height = Math.floor(viewport.height * pixelRatio);
      canvas.style.width = `${viewport.width}px`;
      canvas.style.height = `${viewport.height}px`;
      context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);

      page.render({ canvasContext: context, viewport }).promise
        .then(() => {
          if (!isCancelled()) pageCanvasCache.set(key, canvas);
        })
        .catch(() => undefined);
    })
    .catch(() => undefined);
}

export function App() {
  const [paper, setPaper] = useState<(PaperSource & { savedReading?: DocumentSaveData["reading"] }) | null>(null);
  const [pdfData, setPdfData] = useState<ArrayBuffer | null>(null);
  const [paperKey, setPaperKey] = useState<string | null>(null);
  const [pdf, setPdf] = useState<PdfDocument | null>(null);
  const [reading, setReading] = useState<ReadingState>(() => ({ ...initialReadingState, ...loadViewPreferences() }));
  const [activePage, setActivePage] = useState(1);
  const [pageDraft, setPageDraft] = useState("1");
  const [pageSizes, setPageSizes] = useState<PageSizeMap>({});
  const [textModelsByPage, setTextModelsByPage] = useState<Record<number, TextPageModel>>({});
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<"selectPdfError" | "loadPdfError" | null>(null);
  const [appMetrics, setAppMetrics] = useState(getAppMetrics);
  const [leftOpen, setLeftOpen] = useState(true);
  const [rightOpen, setRightOpen] = useState(true);
  const [leftPanelView, setLeftPanelView] = useState<LeftPanelView>("thumbnails");
  const [searchQuery, setSearchQuery] = useState("");
  const [searchPages, setSearchPages] = useState<SearchPage[]>([]);
  const [isSearchIndexing, setIsSearchIndexing] = useState(false);
  const [viewPanelOpen, setViewPanelOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [sheetManagerOpen, setSheetManagerOpen] = useState(false);
  const [appLanguage, setAppLanguage] = useState<AppLanguage>(loadAppLanguage);
  const [appTheme, setAppTheme] = useState<AppTheme>(loadAppTheme);
  const t = useCallback((key: string, params?: TranslationParams) => translate(appLanguage, key, params), [appLanguage]);
  const [tool, setTool] = useState<AnnotationTool>(defaultTool);
  const [annotations, setAnnotations] = useState<PaperAnnotation[]>([]);
  const [sheetNotes, setSheetNotes] = useState<PaperSheetNote[]>([]);
  const [assistantHistory, setAssistantHistory] = useState<AssistantHistoryItem[]>([]);
  const [activeSheetId, setActiveSheetId] = useState<string | null>(null);
  const [sheetTrayOpen, setSheetTrayOpen] = useState(false);
  const [textSelection, setTextSelection] = useState<TextSelectionState | null>(null);
  const [assistantDraft, setAssistantDraft] = useState<AssistantDraft | null>(null);
  const [assistantSettings, setAssistantSettings] = useState<AssistantSettings>(() => storage.loadAssistantSettings());
  const [freeQuota, setFreeQuota] = useState<FreeQuota | null>(null);
  const [activeAnnotationId, setActiveAnnotationId] = useState<string | null>(null);
  const [pendingAnnotationId, setPendingAnnotationId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const currentFileRef = useRef<File | null>(null);
  const appReadySentRef = useRef(false);
  const noteRefs = useRef<Record<string, HTMLTextAreaElement | null>>({});
  const noteFocusRequestRef = useRef<string | null>(null);
  const viewMenuRef = useRef<HTMLDivElement | null>(null);
  const pageCanvasCacheRef = useRef<PageCanvasCache>(new Map());
  const zoomAnchorRef = useRef<ZoomAnchor | null>(null);
  const hasShownLocalTranslationNoticeRef = useRef(false);
  const activeAssistantRequestRef = useRef<symbol | null>(null);
  const saveSnapshotRef = useRef<DocumentSaveDraft | null>(null);

  const replaceAssistantDraft = useCallback((draft: AssistantDraft | null) => {
    activeAssistantRequestRef.current = null;
    setAssistantDraft(draft);
  }, []);

  const saveDocumentNow = useCallback(() => {
    const snapshot = saveSnapshotRef.current;
    if (!snapshot) return;
    storage.saveDocument(snapshot);
    saveSnapshotRef.current = null;
  }, []);

  useLayoutEffect(() => {
    document.documentElement.dataset.theme = appTheme;
    if (window.pdfReadingApp?.setTitleBarColors) {
      const theme = getComputedStyle(document.documentElement);
      window.pdfReadingApp.setTitleBarColors({
        color: theme.getPropertyValue("--chrome").trim(),
        symbolColor: theme.getPropertyValue("--text").trim()
      });
    }
    try {
      window.localStorage.setItem(appThemeStorageKey, appTheme);
    } catch {
      // The selected theme can still apply for this session.
    }
  }, [appTheme]);

  useEffect(() => {
    window.localStorage.setItem(appLanguageStorageKey, appLanguage);
    document.documentElement.lang = appLanguage === "en" ? "en" : "zh-CN";
  }, [appLanguage]);

  useEffect(() => {
    if (!settingsOpen || !window.pdfReadingAssistant?.quota) return;
    let cancelled = false;
    window.pdfReadingAssistant.quota()
      .then((quota) => {
        if (!cancelled) setFreeQuota(quota);
      })
      .catch(() => {
        if (!cancelled) setFreeQuota(null);
      });
    return () => {
      cancelled = true;
    };
  }, [settingsOpen]);

  const currentAnnotations = useMemo(
    () => annotations.filter((annotation) => annotation.page === activePage),
    [activePage, annotations]
  );
  const currentNotes = useMemo(
    () =>
      currentAnnotations
        .filter((annotation) => annotation.hasNote)
        .sort((left, right) => new Date(left.createdAt).getTime() - new Date(right.createdAt).getTime()),
    [currentAnnotations]
  );

  useEffect(() => {
    setPageDraft(String(reading.currentPage));
  }, [reading.currentPage]);

  useEffect(() => {
    storage.saveAssistantSettings(assistantSettings);
  }, [assistantSettings]);
  const currentSheetNotes = useMemo(
    () => sheetNotes.filter((sheet) => isSheetVisible(sheet, getVisibleSheetPages(reading))),
    [reading, sheetNotes]
  );
  const visibleSheetPages = useMemo(() => getVisibleSheetPages(reading), [reading]);
  const visibleAnnotationPages = useMemo(() => getVisibleAnnotationPages(reading), [reading]);
  const annotationCountByPage = useMemo(
    () =>
      visibleAnnotationPages.map((page) => ({
        page,
        count: annotations.filter((annotation) => annotation.page === page && annotation.hasNote).length
      })),
    [annotations, visibleAnnotationPages]
  );

  useEffect(() => {
    const root = document.getElementById("root");
    if (!window.pdfReadingStorage || !root) return;
    const updateScale = () => setAppMetrics(getAppMetrics());
    updateScale();
    const observer = new ResizeObserver(updateScale);
    observer.observe(root);
    return () => observer.disconnect();
  }, []);
  const searchResults = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return [];

    return searchPages.flatMap<SearchResult>((page) => {
      const haystack = page.text.toLowerCase();
      const index = haystack.indexOf(query);
      if (index < 0) return [];

      const start = Math.max(0, index - 42);
      const end = Math.min(page.text.length, index + query.length + 70);
      const prefix = start > 0 ? "..." : "";
      const suffix = end < page.text.length ? "..." : "";
      return [{ page: page.page, snippet: `${prefix}${page.text.slice(start, end)}${suffix}` }];
    });
  }, [searchPages, searchQuery]);
  const activeSheet = useMemo(
    () => sheetNotes.find((sheet) => sheet.id === activeSheetId) ?? null,
    [activeSheetId, sheetNotes]
  );

  useEffect(() => {
    if (appReadySentRef.current) return;
    if (isLoading) return;
    if (paper && (!pdf || !pdfData)) return;

    const readyTimer = window.setTimeout(() => {
      appReadySentRef.current = true;
      window.pdfReadingApp?.ready();
    }, 0);
    return () => window.clearTimeout(readyTimer);
  }, [isLoading, paper, pdf, pdfData]);

  useEffect(() => {
    if (!sheetTrayOpen || !activeSheetId) return;
    if (currentSheetNotes.some((sheet) => sheet.id === activeSheetId)) return;
    setActiveSheetId(currentSheetNotes[0]?.id ?? null);
  }, [activeSheetId, currentSheetNotes, sheetTrayOpen]);

  const openFile = useCallback((file: File) => {
    saveDocumentNow();

    if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) {
      setError("selectPdfError");
      return;
    }

    const nextPaperKey = getPaperKey(file);
    const savedDocument = storage.loadDocument(nextPaperKey);
    currentFileRef.current = file;
    replaceAssistantDraft(null);
    setTextSelection(null);

    setError(null);
    setIsLoading(true);
    setPdf(null);
    setPdfData(null);
    setPageSizes({});
    pageCanvasCacheRef.current.clear();
    setTextModelsByPage({});
    setPaperKey(nextPaperKey);
    setSearchPages([]);
    setSearchQuery("");
    setLeftPanelView("thumbnails");
    setAnnotations(
      savedDocument.annotations.map((annotation) => ({
        ...annotation,
        hasNote: annotation.hasNote ?? annotation.note.trim().length > 0
      }))
    );
    setSheetNotes(savedDocument.sheetNotes);
    setAssistantHistory(savedDocument.assistantHistory ?? []);
    setActiveSheetId(null);
    setSheetTrayOpen(false);
    setActiveAnnotationId(null);
    setPendingAnnotationId(null);
    setReading({ ...initialReadingState, ...loadViewPreferences() });

    setPaper((previous) => {
      if (previous) URL.revokeObjectURL(previous.objectUrl);
      return {
        id: crypto.randomUUID(),
        name: file.name,
        size: file.size,
        openedAt: new Date().toISOString(),
        objectUrl: URL.createObjectURL(file),
        savedReading: savedDocument.reading
      };
    });

    file.arrayBuffer()
      .then((data) => {
        if (currentFileRef.current === file) setPdfData(data);
      })
      .catch(() => undefined);
  }, [replaceAssistantDraft, saveDocumentNow]);

  useEffect(() => {
    if (!paper) return;

    let isCancelled = false;
    const loadingTask = pdfjsLib.getDocument(paper.objectUrl);

    loadingTask.promise
      .then((document) => {
        if (isCancelled) {
          document.destroy();
          return;
        }
        const saved = paper.savedReading;
        const savedPage = saved?.currentPage ?? 1;
        const page = clampPage(Number.isFinite(savedPage) ? Math.trunc(savedPage) : 1, document.numPages);
        setReading((state) => {
          const next = {
            ...state,
            pageCount: document.numPages,
            scale: saved && Number.isFinite(saved.scale) ? clampReadingScale(saved.scale) : state.scale,
            rotation: saved && [0, 90, 180, 270].includes(saved.rotation) ? saved.rotation : state.rotation,
            spreadMode: saved?.spreadMode === "single" || saved?.spreadMode === "double" ? saved.spreadMode : state.spreadMode,
            flowMode: saved?.flowMode === "paged" || saved?.flowMode === "scroll" ? saved.flowMode : state.flowMode
          };
          return { ...next, currentPage: normalizeDisplayPage(page, next) };
        });
        setActivePage(page);
        setPdf(document);
      })
      .catch(() => {
        if (!isCancelled) setError("loadPdfError");
      })
      .finally(() => {
        if (!isCancelled) setIsLoading(false);
      });

    return () => {
      isCancelled = true;
      loadingTask.destroy();
    };
  }, [paper]);

  useEffect(() => {
    if (!pdf) return;

    let isCancelled = false;
    const preferredPages = getVisiblePages(reading);
    const pageNumbers = [
      ...preferredPages,
      ...Array.from({ length: pdf.numPages }, (_, index) => index + 1).filter((page) => !preferredPages.includes(page))
    ];

    const loadSizes = async () => {
      for (let index = 0; index < pageNumbers.length; index += 1) {
        const pageNumber = pageNumbers[index];
        try {
          const page = await pdf.getPage(pageNumber);
          if (isCancelled) return;
          const viewport = page.getViewport({ scale: 1, rotation: reading.rotation });
          setPageSizes((sizes) => ({
            ...sizes,
            [pageNumber]: { width: viewport.width, height: viewport.height }
          }));
        } catch {
          // Individual page size failures should not block the rest of the document.
        }

        if (index > 0 && index % 4 === 0) await nextFrame();
      }
    };

    loadSizes();

    return () => {
      isCancelled = true;
    };
  }, [pdf, reading.rotation, reading.spreadMode]);

  useEffect(() => {
    if (!pdf || leftPanelView !== "search") return;

    let isCancelled = false;
    setIsSearchIndexing(true);
    setSearchPages([]);

    const buildSearchIndex = async () => {
      const pages: SearchPage[] = [];

      for (let index = 0; index < pdf.numPages; index += 1) {
        const pageNumber = index + 1;
        try {
          const page = await pdf.getPage(pageNumber);
          const textContent = await page.getTextContent();
          const text = textContent.items
            .map((item) => ("str" in item ? item.str : ""))
            .join(" ")
            .replace(/\s+/g, " ")
            .trim();

          pages.push({ page: pageNumber, text });
          if (!isCancelled && (pageNumber === 1 || pageNumber % 8 === 0)) {
            setSearchPages([...pages]);
          }
        } catch {
          // Keep indexing even if a single page has no readable text.
        }

        if (pageNumber % 4 === 0) await nextFrame();
        if (isCancelled) return;
      }

      if (!isCancelled) {
        setSearchPages(pages);
        setIsSearchIndexing(false);
      }
    };

    buildSearchIndex();

    return () => {
      isCancelled = true;
    };
  }, [leftPanelView, pdf]);

  useEffect(() => {
    if (!paperKey || !pdf) {
      saveSnapshotRef.current = null;
      return;
    }

    const onRightPage = reading.flowMode === "paged" && reading.spreadMode === "double" && activePage === reading.currentPage + 1;
    saveSnapshotRef.current = {
      paperKey,
      annotations,
      sheetNotes,
      assistantHistory,
      reading: {
        currentPage: onRightPage ? activePage : reading.currentPage,
        scale: reading.scale,
        rotation: reading.rotation,
        spreadMode: reading.spreadMode,
        flowMode: reading.flowMode
      }
    };

    const saveTimer = window.setTimeout(() => {
      saveDocumentNow();
    }, 300);

    return () => window.clearTimeout(saveTimer);
  }, [
    activePage,
    annotations,
    assistantHistory,
    paperKey,
    pdf,
    reading.currentPage,
    reading.flowMode,
    reading.rotation,
    reading.scale,
    reading.spreadMode,
    saveDocumentNow,
    sheetNotes
  ]);

  useEffect(() => {
    const saveBeforeExit = () => saveDocumentNow();
    const saveWhenHidden = () => {
      if (document.visibilityState === "hidden") saveDocumentNow();
    };

    window.addEventListener("beforeunload", saveBeforeExit);
    window.addEventListener("pagehide", saveBeforeExit);
    document.addEventListener("visibilitychange", saveWhenHidden);

    return () => {
      window.removeEventListener("beforeunload", saveBeforeExit);
      window.removeEventListener("pagehide", saveBeforeExit);
      document.removeEventListener("visibilitychange", saveWhenHidden);
    };
  }, [saveDocumentNow]);

  useEffect(() => {
    return () => {
      if (paper) URL.revokeObjectURL(paper.objectUrl);
    };
  }, [paper]);

  useEffect(() => {
    if (!activeAnnotationId) return;
    if (noteFocusRequestRef.current !== activeAnnotationId) return;
    noteFocusRequestRef.current = null;
    noteRefs.current[activeAnnotationId]?.focus();
    setActiveAnnotationId(null);
  }, [activeAnnotationId, currentAnnotations.length]);

  useEffect(() => {
    if (!viewPanelOpen) return;

    const handlePointerDown = (event: PointerEvent) => {
      if (!viewMenuRef.current?.contains(event.target as Node)) {
        setViewPanelOpen(false);
      }
    };

    document.addEventListener("pointerdown", handlePointerDown, true);
    return () => document.removeEventListener("pointerdown", handlePointerDown, true);
  }, [viewPanelOpen]);

  const pageStep = reading.spreadMode === "double" ? 2 : 1;

  const goToPage = (page: number) => {
    const targetPage = clampPage(page, reading.pageCount);
    setReading((state) => ({
      ...state,
      currentPage: normalizeDisplayPage(page, state)
    }));
    setActivePage(targetPage);
    setActiveAnnotationId(null);
    setPendingAnnotationId(null);
    setActiveSheetId(null);
  };

  const changeScale = (delta: number) => {
    zoomAnchorRef.current = null;
    setReading((state) => {
      const nextScale = clampReadingScale(Number((state.scale + delta).toFixed(2)));
      return {
        ...state,
        scale: nextScale,
        fitMode: "free"
      };
    });
  };

  const changeSpreadMode = (spreadMode: ReadingState["spreadMode"]) => {
    setReading((state) => {
      const next = { ...state, spreadMode };
      saveViewPreferences({ spreadMode: next.spreadMode, flowMode: next.flowMode });
      return next;
    });
  };

  const changeFlowMode = (flowMode: ReadingState["flowMode"]) => {
    setReading((state) => {
      const next = { ...state, flowMode };
      saveViewPreferences({ spreadMode: next.spreadMode, flowMode: next.flowMode });
      return next;
    });
  };

  const commitPageDraft = () => {
    const value = pageDraft.trim();
    if (!value) {
      setPageDraft(String(reading.currentPage));
      return;
    }

    const targetPage = Number(value);
    if (!Number.isFinite(targetPage)) {
      setPageDraft(String(reading.currentPage));
      return;
    }

    goToPage(targetPage);
  };

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const isEditing = target?.tagName === "TEXTAREA" || target?.tagName === "INPUT" || target?.isContentEditable;
      if (isEditing) return;

      if (event.key === "PageDown" || event.key === "ArrowRight") {
        event.preventDefault();
        goToPage(reading.currentPage + pageStep);
      }

      if (event.key === "PageUp" || event.key === "ArrowLeft") {
        event.preventDefault();
        goToPage(reading.currentPage - pageStep);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [pageStep, reading.currentPage]);

  const addAnnotation = (
    page: number,
    geometry: AnnotationRect | AnnotationGeometry,
    style: AnnotationStyle | { style?: AnnotationStyle; kind?: AnnotationKind; textRange?: TextAnnotationRange } = "highlight"
  ) => {
    if (!paperKey) return;

    const rect = "rect" in geometry ? geometry.rect : geometry;
    const rects = "rect" in geometry ? geometry.rects : undefined;
    const stroke = "rect" in geometry ? geometry.stroke : undefined;
    const textSelectionRects = "rect" in geometry ? geometry.textSelectionRects : undefined;
    const annotationStyle = stroke ? "ink" : typeof style === "string" ? style : style.style ?? "highlight";
    const annotationKind = typeof style === "string" ? "area" : style.kind ?? "area";
    const textRange = typeof style === "string" ? undefined : style.textRange;
    const now = new Date().toISOString();
    const annotation: PaperAnnotation = {
      id: crypto.randomUUID(),
      paperKey,
      page,
      rect,
      rects,
      stroke,
      textSelectionRects,
      color: tool.color,
      style: annotationStyle,
      kind: annotationKind,
      textRange,
      hasNote: false,
      note: "",
      createdAt: now,
      updatedAt: now
    };

    setAnnotations((items) => [annotation, ...items]);
    setActiveAnnotationId(null);
    setPendingAnnotationId(annotationStyle === "ink" ? null : annotation.id);
    setActivePage(page);
    setReading((state) => ({ ...state, currentPage: normalizeDisplayPage(page, state) }));
  };

  const createNoteForAnnotation = (id: string) => {
    const target = annotations.find((annotation) => annotation.id === id);
    noteFocusRequestRef.current = id;
    setAnnotations((items) =>
      items.map((annotation) =>
        annotation.id === id ? { ...annotation, hasNote: true, updatedAt: new Date().toISOString() } : annotation
      )
    );
    if (target) {
      setActivePage(target.page);
      setReading((state) => ({ ...state, currentPage: normalizeDisplayPage(target.page, state) }));
    }
    setRightOpen(true);
    setActiveAnnotationId(id);
    setPendingAnnotationId(null);
  };

  const updateAnnotationNote = (id: string, note: string) => {
    setAnnotations((items) =>
      items.map((annotation) =>
        annotation.id === id ? { ...annotation, note, updatedAt: new Date().toISOString() } : annotation
      )
    );
  };

  const removeAnnotationNote = (id: string) => {
    setAnnotations((items) =>
      items.map((annotation) =>
        annotation.id === id ? { ...annotation, hasNote: false, note: "", updatedAt: new Date().toISOString() } : annotation
      )
    );
    setActiveAnnotationId((activeId) => (activeId === id ? null : activeId));
  };

  const updateAnnotationColor = (id: string, color: string) => {
    setAnnotations((items) =>
      items.map((annotation) =>
        annotation.id === id ? { ...annotation, color, updatedAt: new Date().toISOString() } : annotation
      )
    );
  };

  const removeAnnotation = (id: string) => {
    setAnnotations((items) => items.filter((annotation) => annotation.id !== id));
    setActiveAnnotationId((activeId) => (activeId === id ? null : activeId));
    setPendingAnnotationId((pendingId) => (pendingId === id ? null : pendingId));
  };

  const addAssistantHistory = useCallback((draft: AssistantDraft, result: string, provider: NonNullable<AssistantDraft["provider"]>) => {
    const item: AssistantHistoryItem = {
      id: crypto.randomUUID(),
      mode: draft.mode,
      page: draft.page,
      text: draft.text,
      question: draft.mode === "ask" ? draft.question.trim() : undefined,
      result,
      provider,
      source: provider === "local" ? "local" : "free",
      createdAt: new Date().toISOString()
    };
    setAssistantHistory((items) => [item, ...items].slice(0, 10));
  }, []);

  const runAssistant = useCallback(async () => {
    if (!assistantDraft || assistantDraft.status === "loading" || !currentFileRef.current) return;
    if (assistantDraft.mode === "ask" && !assistantDraft.question.trim()) {
      setAssistantDraft({ ...assistantDraft, status: "error", error: t("enterQuestionError"), result: "", provider: null });
      return;
    }

    const requestId = Symbol();
    const sourceFile = currentFileRef.current;
    activeAssistantRequestRef.current = requestId;
    const isCurrent = () => activeAssistantRequestRef.current === requestId && currentFileRef.current === sourceFile;
    const updateDraft = (update: Partial<AssistantDraft>) => {
      if (!isCurrent()) return;
      setAssistantDraft((current) => current && isCurrent() ? { ...current, ...update } : current);
    };
    const complete = (result: string, provider: NonNullable<AssistantDraft["provider"]>) => {
      if (!isCurrent()) return;
      updateDraft({ status: "done", result, error: "", provider, notice: "" });
      addAssistantHistory(assistantDraft, result, provider);
    };

    const provider: AssistantDraft["provider"] =
      assistantDraft.mode === "ask" || assistantSettings.providerMode !== "local" ? "cloud" : "local";
    setAssistantDraft({
      ...assistantDraft,
      status: "loading",
      error: "",
      result: "",
      provider,
      notice: ""
    });

    const showLocalTranslationNotice = () => {
      const firstLoad = !hasShownLocalTranslationNoticeRef.current;
      if (firstLoad) hasShownLocalTranslationNoticeRef.current = true;
      updateDraft({ provider: "local", notice: firstLoad ? t("localModelNotice") : "" });
    };

    let direction: TranslationDirection | undefined;
    let requestedCloud = false;
    try {
      if (assistantDraft.mode === "translate") {
        const plan = await planTranslation(assistantDraft.text);
        if (!isCurrent()) return;
        if (plan === "notation") {
          updateDraft({ status: "done", result: assistantDraft.text, provider: null, notice: "" });
          return;
        }
        if (plan === "unsupported" || plan === "undetermined") {
          updateDraft({
            status: "error",
            error: t(plan === "unsupported" ? "translationLanguageUnsupported" : "translationLanguageUndetermined"),
            provider: null,
            notice: ""
          });
          return;
        }
        direction = plan;
      }

      requestedCloud = provider === "cloud";
      if (direction && !requestedCloud) showLocalTranslationNotice();
      const result = direction && !requestedCloud
        ? await runLocalTranslation(assistantDraft.text, direction)
        : await runCloudAssistant(assistantDraft, direction?.targetLanguage ?? assistantSettings.targetLanguage);

      complete(result, provider);
    } catch (errorValue) {
      if (!isCurrent()) return;
      const message = localizeErrorMessage(appLanguage, getUserFacingErrorMessage(errorValue));
      if (direction && requestedCloud && assistantSettings.providerMode === "auto") {
        try {
          showLocalTranslationNotice();
          const result = await runLocalTranslation(assistantDraft.text, direction);
          complete(result, "local");
          return;
        } catch {
          // Keep the first cloud error visible when both routes fail.
        }
      }

      updateDraft({ status: "error", result: "", error: message, provider, notice: "" });
    } finally {
      if (requestedCloud && isCurrent()) {
        window.pdfReadingAssistant?.quota().then((quota) => {
          if (isCurrent()) setFreeQuota(quota);
        }).catch(() => undefined);
      }
    }
  }, [addAssistantHistory, appLanguage, assistantDraft, assistantSettings, t]);

  const selectAnnotation = (id: string) => {
    setActiveAnnotationId(id);
    const annotation = annotations.find((item) => item.id === id);
    if (annotation) setActivePage(annotation.page);
    if (annotation?.hasNote) {
      setRightOpen(true);
      window.setTimeout(() => {
        document.querySelector(`[data-note-id="${id}"]`)?.scrollIntoView({ behavior: "smooth", block: "center" });
      }, 0);
    }
  };

  const insertSheetNote = (page = reading.currentPage) => {
    if (!paperKey) return;

    const now = new Date().toISOString();
    const samePageCount = sheetNotes.filter((sheet) => sheet.page === page).length;
    const sheet: PaperSheetNote = {
      id: crypto.randomUUID(),
      paperKey,
      page,
      title: t("noteSheetTitle", { page, index: samePageCount + 1 }),
      content: "",
      height: 280,
      createdAt: now,
      updatedAt: now
    };

    setSheetNotes((items) => [sheet, ...items]);
    setActiveSheetId(sheet.id);
    setSheetTrayOpen(true);
  };

  const updateSheetNote = (id: string, patch: Partial<Pick<PaperSheetNote, "title" | "content" | "height">>) => {
    setSheetNotes((items) =>
      items.map((sheet) =>
        sheet.id === id ? { ...sheet, ...patch, updatedAt: new Date().toISOString() } : sheet
      )
    );
  };

  const removeSheetNote = (id: string) => {
    setSheetNotes((items) => {
      const removed = items.find((sheet) => sheet.id === id);
      const nextItems = items.filter((sheet) => sheet.id !== id);

      setActiveSheetId((current) => {
        if (current !== id) return current;
        const nextSamePage = nextItems.find((sheet) => removed && sameSheetPage(sheet, removed));
        const nextId = nextSamePage?.id ?? null;
        if (!nextId) setSheetTrayOpen(true);
        return nextId;
      });

      return nextItems;
    });
  };

  const openSheetNoteFromManager = (sheet: PaperSheetNote) => {
    goToPage(sheet.page);
    setActivePage(sheet.page);
    setActiveSheetId(sheet.id);
    setSheetTrayOpen(true);
    setSheetManagerOpen(false);
  };

  const exportPdf = async () => {
    const file = currentFileRef.current;
    if (!file) return;

    const data = await file.arrayBuffer();
    if (window.pdfReadingFile) {
      await window.pdfReadingFile.savePdf({ defaultName: file.name, data, title: t("exportPdf") });
      return;
    }

    const url = URL.createObjectURL(new Blob([data], { type: "application/pdf" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = file.name;
    link.click();
    URL.revokeObjectURL(url);
  };
  const canvasPixelRatio = window.pdfReadingStorage ? Math.min(3, (window.devicePixelRatio || 1) / 0.68) : window.devicePixelRatio || 1;

  return (
    <AppLanguageContext.Provider value={appLanguage}>
    <main
      className="app-shell"
      style={
        {
          "--app-scale": appMetrics.scale.toFixed(3),
          "--app-width": `${appMetrics.width}px`,
          "--app-height": `${appMetrics.height}px`
        } as AppShellStyle
      }
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => {
        event.preventDefault();
        const file = event.dataTransfer.files[0];
        if (file) openFile(file);
      }}
    >
      <header className="top-bar">
        <div className="brand-block">
          <img className="brand-icon" src={appIconUrl} alt="" />
          <button className="brand-open-button" title={t("settings")} onClick={() => setSettingsOpen(true)}>
            <SlidersHorizontal size={17} />
          </button>
          <button className="brand-open-button" title={t("openPdf")} onClick={() => fileInputRef.current?.click()}>
            <FolderOpen size={17} />
          </button>
          {paper && <span className="brand-file-name">{paper.name}</span>}
        </div>

        <div className="toolbar">
          <button title={t("exportPdf")} disabled={!paper} onClick={exportPdf}>
            <Download size={18} />
          </button>
          <input
            ref={fileInputRef}
            hidden
            type="file"
            accept="application/pdf,.pdf"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) openFile(file);
              event.currentTarget.value = "";
            }}
          />
          <button title={t("previousPage")} disabled={!pdf || reading.currentPage <= 1} onClick={() => goToPage(reading.currentPage - pageStep)}>
            <ChevronLeft size={18} />
          </button>
          <input
            className="page-input"
            aria-label={t("pageNumber")}
            disabled={!pdf}
            value={pageDraft}
            onChange={(event) => setPageDraft(event.target.value.replace(/[^\d]/g, ""))}
            onBlur={commitPageDraft}
            onKeyDown={(event) => {
              if (event.key !== "Enter") return;
              event.currentTarget.blur();
            }}
          />
          <span className="page-total">/ {reading.pageCount || "-"}</span>
          <button title={t("nextPage")} disabled={!pdf || reading.currentPage >= reading.pageCount} onClick={() => goToPage(reading.currentPage + pageStep)}>
            <ChevronRight size={18} />
          </button>
          <button title={t("zoomOut")} disabled={!pdf} onClick={() => changeScale(-0.1)}>
            <ZoomOut size={18} />
          </button>
          <button title={t("zoomIn")} disabled={!pdf} onClick={() => changeScale(0.1)}>
            <ZoomIn size={18} />
          </button>
          <button title={t("rotate")} disabled={!pdf} onClick={() => setReading((state) => ({ ...state, rotation: (state.rotation + 90) % 360 }))}>
            <RotateCw size={18} />
          </button>
          <div className="view-menu" ref={viewMenuRef}>
            <button
              className={viewPanelOpen ? "active" : ""}
              title={t("viewMode")}
              disabled={!pdf}
              onClick={() => setViewPanelOpen((open) => !open)}
            >
              <Settings2 size={18} />
            </button>
            {viewPanelOpen && (
              <div className="view-popover">
                <div className="view-row">
                  <span>{t("pages")}</span>
                  <div className="segmented-control">
                    <button
                      className={reading.spreadMode === "single" ? "active" : ""}
                      onClick={() => changeSpreadMode("single")}
                    >
                      {t("singlePage")}
                    </button>
                    <button
                      className={reading.spreadMode === "double" ? "active" : ""}
                      onClick={() => changeSpreadMode("double")}
                    >
                      {t("doublePage")}
                    </button>
                  </div>
                </div>
                <div className="view-row">
                  <span>{t("navigation")}</span>
                  <div className="segmented-control">
                    <button
                      className={reading.flowMode === "paged" ? "active" : ""}
                      onClick={() => changeFlowMode("paged")}
                    >
                      {t("paged")}
                    </button>
                    <button
                      className={reading.flowMode === "scroll" ? "active" : ""}
                      onClick={() => changeFlowMode("scroll")}
                    >
                      {t("scroll")}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
          <button title={t("manageNoteSheets")} disabled={!pdf} onClick={() => setSheetManagerOpen(true)}>
            <NotebookPen size={18} />
          </button>
        </div>
<div className="annotation-toolbar" aria-label={t("annotationToolbar")}>
          {toolColors.map((color) => (
            <button
              className={`swatch ${tool.color === color ? "active" : ""}`}
              key={color}
              title={t("annotationColor", { color })}
              style={{ "--swatch": color } as CSSProperties}
              onClick={() => setTool((current) => ({ ...current, color }))}
            />
          ))}
          <ToolButton icon={<Highlighter size={17} />} label={t("highlighter")} styleName="highlight" tool={tool} onSelect={(style) => setTool((current) => ({ ...current, style, mode: "annotate" }))} />
          <ToolButton icon={<Pencil size={17} />} label={t("doodle")} styleName="ink" tool={tool} onSelect={(style) => setTool((current) => ({ ...current, style, mode: "annotate" }))} />
          <button
            className={tool.mode === "select" ? "active" : ""}
            title={t("select")}
            onClick={() => setTool((current) => ({ ...current, mode: "select" }))}
          >
            <MousePointer2 size={17} />
          </button>
        </div>
      </header>

      <section className="workspace">
        <aside className={`left-panel ${leftOpen ? "open" : "closed"}`}>
          <button className="panel-toggle" title={t("toggleToolsPanel")} onClick={() => setLeftOpen((value) => !value)}>
            <PanelLeftClose size={18} />
          </button>
          {leftOpen && (
            <div className="panel-content">
              <div className="left-panel-tabs">
                <button
                  className={leftPanelView === "thumbnails" ? "active" : ""}
                  title={t("thumbnails")}
                  onClick={() => setLeftPanelView("thumbnails")}
                >
                  <FileText size={16} />
                </button>
                <button
                  className={leftPanelView === "search" ? "active" : ""}
                  title={t("searchDocument")}
                  onClick={() => setLeftPanelView("search")}
                >
                  <Search size={16} />
                </button>
                <button
                  className={leftPanelView === "ai" ? "active" : ""}
                  title={t("translateAndAsk")}
                  onClick={() => setLeftPanelView("ai")}
                >
                  <Bot size={16} />
                </button>
              </div>
              {leftPanelView === "thumbnails" ? (
                <ThumbnailPanel
                  activePages={getVisiblePages(reading)}
                  pdf={pdf}
                  pageCount={reading.pageCount}
                  onGoToPage={goToPage}
                />
              ) : leftPanelView === "search" ? (
                <SearchPanel
                  isIndexing={isSearchIndexing}
                  query={searchQuery}
                  results={searchResults}
                  onGoToPage={goToPage}
                  onQueryChange={setSearchQuery}
                />
              ) : (
                <AiPanel
                  assistantDraft={assistantDraft}
                  history={assistantHistory}
                  settings={assistantSettings}
                  onDeleteHistory={(id) => setAssistantHistory((items) => items.filter((item) => item.id !== id))}
                  onClearHistory={() => setAssistantHistory([])}
                  onChange={replaceAssistantDraft}
                  onRun={runAssistant}
                  onSettingsChange={setAssistantSettings}
                />
              )}
            </div>
          )}
        </aside>

        <section
          className={`center-workspace ${leftOpen ? "left-safe" : ""} ${sheetTrayOpen ? "sheet-safe" : ""}`}
          style={
            {
              "--left-safe-area": "24px",
              "--sheet-safe-area": `${(activeSheet?.height ?? 240) + 42}px`
            } as CSSProperties
          }
        >
          <PdfStage
            key={paper?.id}
            pdf={pdf}
            pdfData={pdfData}
            reading={reading}
            canvasPixelRatio={canvasPixelRatio}
            isLoading={isLoading}
            error={error ? t(error) : null}
            tool={tool}
            annotations={annotations}
            activeAnnotationId={activeAnnotationId}
            pendingAnnotationId={pendingAnnotationId}
            textSelection={textSelection}
            onOpenFile={() => fileInputRef.current?.click()}
            onCreateAnnotation={addAnnotation}
            onCreateNote={createNoteForAnnotation}
            onChangeAnnotationColor={updateAnnotationColor}
            onDeleteAnnotation={removeAnnotation}
            onSelectAnnotation={selectAnnotation}
            onSetCurrentPage={(page) => setReading((state) => ({ ...state, currentPage: normalizeDisplayPage(page, state) }))}
            onSetActivePage={setActivePage}
            pageSizes={pageSizes}
            pageCanvasCache={pageCanvasCacheRef.current}
            onPageSize={(page, size) =>
              setPageSizes((sizes) =>
                sizes[page]?.width === size.width / reading.scale && sizes[page]?.height === size.height / reading.scale
                  ? sizes
                  : { ...sizes, [page]: { width: size.width / reading.scale, height: size.height / reading.scale } }
              )
            }
            onZoomAnchor={(anchor) => {
              zoomAnchorRef.current = anchor;
            }}
            onTextModel={(page, model) => setTextModelsByPage((items) => ({ ...items, [page]: model }))}
            zoomAnchorRef={zoomAnchorRef}
            onTextSelection={(selection) => {
              setTextSelection(selection);
              replaceAssistantDraft(null);
            }}
            onClearTextSelection={() => {
              setTextSelection(null);
              replaceAssistantDraft(null);
            }}
            onClearSelection={() => {
              setPendingAnnotationId(null);
              setActiveAnnotationId(null);
            }}
          />
          {textSelection && (
            <TextSelectionToolbar
              selection={textSelection}
              onCopy={async () => {
                await navigator.clipboard?.writeText(textSelection.text);
                setTextSelection(null);
              }}
              onTranslate={() => {
                replaceAssistantDraft(createAssistantDraft("translate", textSelection.translationText ?? textSelection.text, textSelection.page));
                setLeftOpen(true);
                setLeftPanelView("ai");
                setTextSelection(null);
              }}
              onAsk={() => {
                replaceAssistantDraft(createAssistantDraft("ask", textSelection.text, textSelection.page));
                setLeftOpen(true);
                setLeftPanelView("ai");
                setTextSelection(null);
              }}
              onHighlight={() => {
                const rects = textSelection.rects;
                if (!rects?.length) return;
                addAnnotation(
                  textSelection.page,
                  {
                    rect: boundingAnnotationRect(rects),
                    rects,
                    textSelectionRects: textSelection.overlayRects
                  },
                  { style: "highlight", kind: "text", textRange: textSelection.range }
                );
                setTextSelection(null);
              }}
            />
          )}
          <SheetNoteTray
            activeSheet={activeSheet}
            pageSheets={currentSheetNotes}
            visiblePages={visibleSheetPages}
            isAvailable={Boolean(pdf)}
            isOpen={sheetTrayOpen}
            onAddSheet={insertSheetNote}
            onSelectSheet={(id) => {
              setActiveSheetId(id);
              setSheetTrayOpen(true);
            }}
            onOpen={() => {
              setSheetTrayOpen(true);
              setActiveSheetId(currentSheetNotes[0]?.id ?? null);
            }}
            onClose={() => {
              setActiveSheetId(null);
              setSheetTrayOpen(false);
            }}
            onRemove={removeSheetNote}
            onUpdate={updateSheetNote}
          />
        </section>

        <aside className={`right-panel ${rightOpen ? "open" : "closed"}`}>
          <button className="panel-toggle" title={t("toggleNotesPanel")} onClick={() => setRightOpen((value) => !value)}>
            <PanelRightClose size={18} />
          </button>
          {rightOpen && (
            <div className="panel-content">
              <div className="panel-heading">
                {visibleAnnotationPages.length > 1 ? (
                  <div className="annotation-page-tabs">
                    {annotationCountByPage.map(({ page, count }) => (
                      <button
                        className={activePage === page ? "active" : ""}
                        key={page}
                        onClick={() => setActivePage(page)}
                      >
                        {t("page", { page })} <span>{count}</span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <>
                    <h2>{t("pageNotes", { page: activePage })}</h2>
                    <span>{t("itemCount", { count: currentNotes.length })}</span>
                  </>
                )}
              </div>
              <div className="note-list">
                {currentNotes.length === 0 ? (
                  <p className="muted">{t("noteHint")}</p>
                ) : (
                  currentNotes.map((annotation, index) => (
                    <article
                      className={`note-card ${activeAnnotationId === annotation.id ? "active" : ""}`}
                      data-note-id={annotation.id}
                      key={annotation.id}
                      onClick={() => selectAnnotation(annotation.id)}
                    >
                      <div className="note-card-header">
                        <span className="note-index" style={{ background: annotation.color }}>{index + 1}</span>
                        <strong>{styleLabel(annotation.style, t)}</strong>
                        <button
                          onClick={(event) => {
                            event.stopPropagation();
                            removeAnnotationNote(annotation.id);
                          }}
                        >
                          {t("deleteNote")}
                        </button>
                      </div>
                      <AutoResizeTextarea
                        ref={(element) => {
                          noteRefs.current[annotation.id] = element;
                        }}
                        placeholder={t("notePlaceholder")}
                        value={annotation.note}
                        onFocus={() => setActiveAnnotationId(null)}
                        onChange={(event) => updateAnnotationNote(annotation.id, event.target.value)}
                      />
                    </article>
                  ))
                )}
              </div>
            </div>
          )}
        </aside>
      </section>
      {sheetManagerOpen && (
        <SheetManagerDialog
          activeSheetId={activeSheetId}
          sheets={sheetNotes}
          onClose={() => setSheetManagerOpen(false)}
          onJump={openSheetNoteFromManager}
          onRemove={removeSheetNote}
          onSelect={setActiveSheetId}
          onUpdate={updateSheetNote}
        />
      )}
      {settingsOpen && (
        <SettingsDialog
          freeQuota={freeQuota}
          language={appLanguage}
          theme={appTheme}
          onClose={() => setSettingsOpen(false)}
          onLanguageChange={setAppLanguage}
          onThemeChange={setAppTheme}
        />
      )}
    </main>
    </AppLanguageContext.Provider>
  );
}

const AutoResizeTextarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function AutoResizeTextarea({
  value,
  onChange,
  ...props
}, forwardedRef) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const resize = useCallback((element: HTMLTextAreaElement | null) => {
    if (!element) return;
    element.style.height = "auto";
    element.style.height = `${element.scrollHeight}px`;
  }, []);

  useEffect(() => {
    resize(textareaRef.current);
  }, [resize, value]);

  useImperativeHandle(forwardedRef, () => textareaRef.current as HTMLTextAreaElement);

  return (
    <textarea
      {...props}
      ref={textareaRef}
      value={value}
      onChange={(event) => {
        onChange?.(event);
        resize(event.currentTarget);
      }}
    />
  );
});

function ToolButton({
  icon,
  label,
  styleName,
  tool,
  onSelect
}: {
  icon: ReactNode;
  label: string;
  styleName: AnnotationTool["style"];
  tool: AnnotationTool;
  onSelect: (style: AnnotationTool["style"]) => void;
}) {
  return (
    <button className={tool.mode === "annotate" && tool.style === styleName ? "active" : ""} title={label} onClick={() => onSelect(styleName)}>
      {icon}
    </button>
  );
}

function styleLabel(style: AnnotationStyle, t: (key: string) => string) {
  if (style === "ink") return t("doodle");
  if (style === "underline") return t("underline");
  return t("highlight");
}

function PdfStage({
  pdf,
  pdfData,
  reading,
  canvasPixelRatio,
  isLoading,
  error,
  tool,
  annotations,
  activeAnnotationId,
  pendingAnnotationId,
  textSelection,
  onOpenFile,
  onCreateAnnotation,
  onCreateNote,
  onChangeAnnotationColor,
  onDeleteAnnotation,
  onSelectAnnotation,
  onSetCurrentPage,
  onSetActivePage,
  pageSizes,
  pageCanvasCache,
  onPageSize,
  onZoomAnchor,
  onTextModel,
  zoomAnchorRef,
  onTextSelection,
  onClearTextSelection,
  onClearSelection
}: {
  pdf: PdfDocument | null;
  pdfData: ArrayBuffer | null;
  reading: ReadingState;
  canvasPixelRatio: number;
  isLoading: boolean;
  error: string | null;
  tool: AnnotationTool;
  annotations: PaperAnnotation[];
  activeAnnotationId: string | null;
  pendingAnnotationId: string | null;
  textSelection: TextSelectionState | null;
  onOpenFile: () => void;
  onCreateAnnotation: (page: number, geometry: AnnotationRect | AnnotationGeometry) => void;
  onCreateNote: (id: string) => void;
  onChangeAnnotationColor: (id: string, color: string) => void;
  onDeleteAnnotation: (id: string) => void;
  onSelectAnnotation: (id: string) => void;
  onSetCurrentPage: (page: number) => void;
  onSetActivePage: (page: number) => void;
  pageSizes: PageSizeMap;
  pageCanvasCache: PageCanvasCache;
  onPageSize: (page: number, size: { width: number; height: number }) => void;
  onZoomAnchor: (anchor: ZoomAnchor) => void;
  onTextModel: (page: number, model: TextPageModel) => void;
  zoomAnchorRef: React.MutableRefObject<ZoomAnchor | null>;
  onTextSelection: (selection: TextSelectionState) => void;
  onClearTextSelection: () => void;
  onClearSelection: () => void;
}) {
  const t = useUiText();
  const stageRef = useRef<HTMLElement | null>(null);
  const scrollSyncedPageRef = useRef<number | null>(null);
  const scrollFrameRef = useRef<number | null>(null);
  const programmaticScrollTargetRef = useRef<number | null>(null);
  const programmaticScrollTimerRef = useRef<number | null>(null);
  const previousFlowModeRef = useRef(reading.flowMode);
  const layoutReady = Object.keys(pageSizes).length >= reading.pageCount;

  useEffect(() => {
    if (!pdf || reading.flowMode !== "paged") return;

    let isCancelled = false;
    const visiblePages = getVisiblePages(reading);
    const preloadPages = Array.from(
      new Set(
        visiblePages.flatMap((page) => [
          page - 2,
          page - 1,
          page,
          page + 1,
          page + 2
        ])
      )
    ).filter((page) => page >= 1 && page <= reading.pageCount);

    preloadPages.forEach((pageNumber) => {
      const key = pageRenderCacheKey(pageNumber, reading.scale, reading.rotation, canvasPixelRatio);
      if (pageCanvasCache.has(key)) return;

      warmPageCanvasCache(pdf, pageNumber, reading.scale, reading.rotation, canvasPixelRatio, pageCanvasCache, () => isCancelled);
    });

    return () => {
      isCancelled = true;
    };
  }, [canvasPixelRatio, pageCanvasCache, pdf, reading.currentPage, reading.flowMode, reading.pageCount, reading.rotation, reading.scale, reading.spreadMode]);

  useEffect(() => {
    if (!pdf || reading.flowMode !== "paged") return;

    let isCancelled = false;
    const timeoutId = window.setTimeout(() => {
      const warmScales = [-0.1, 0.1]
        .map((delta) => clampReadingScale(Number((reading.scale + delta).toFixed(2))))
        .filter((scale, index, items) => scale !== reading.scale && items.indexOf(scale) === index);
      const warmRotations = [reading.rotation, (reading.rotation + 90) % 360];

      getVisiblePages(reading).forEach((pageNumber) => {
        warmRotations.forEach((rotation) => {
          warmPageCanvasCache(pdf, pageNumber, reading.scale, rotation, canvasPixelRatio, pageCanvasCache, () => isCancelled);
          warmScales.forEach((scale) => {
            warmPageCanvasCache(pdf, pageNumber, scale, rotation, canvasPixelRatio, pageCanvasCache, () => isCancelled);
          });
        });
      });
    }, 260);

    return () => {
      isCancelled = true;
      window.clearTimeout(timeoutId);
    };
  }, [canvasPixelRatio, pageCanvasCache, pdf, reading.currentPage, reading.flowMode, reading.rotation, reading.scale, reading.spreadMode]);

  useLayoutEffect(() => {
    if (!pdf || reading.flowMode !== "scroll") return;
    if (!layoutReady) return;
    if (scrollSyncedPageRef.current === reading.currentPage) {
      scrollSyncedPageRef.current = null;
      return;
    }

    const stage = stageRef.current;
    const pageElement = stage?.querySelector<HTMLElement>(`[data-page-number="${reading.currentPage}"]`);
    if (!stage || !pageElement) return;

    programmaticScrollTargetRef.current = reading.currentPage;
    if (programmaticScrollTimerRef.current) window.clearTimeout(programmaticScrollTimerRef.current);

    const targetPage = reading.currentPage;
    const targetTop = Math.max(0, pageElement.offsetTop - 24);
    stage.scrollTop = targetTop;
    previousFlowModeRef.current = reading.flowMode;

    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (programmaticScrollTargetRef.current !== targetPage) return;
        const settledStage = stageRef.current;
        const settledElement = settledStage?.querySelector<HTMLElement>(`[data-page-number="${targetPage}"]`);
        if (!settledStage || !settledElement) return;
        settledStage.scrollTop = Math.max(0, settledElement.offsetTop - 24);
      });
    });

    programmaticScrollTimerRef.current = window.setTimeout(() => {
      programmaticScrollTargetRef.current = null;
    }, 520);
  }, [layoutReady, pdf, reading.currentPage, reading.flowMode]);

  useEffect(() => {
    return () => {
      if (scrollFrameRef.current !== null) cancelAnimationFrame(scrollFrameRef.current);
      if (programmaticScrollTimerRef.current !== null) window.clearTimeout(programmaticScrollTimerRef.current);
    };
  }, []);

  if (!pdf) {
    return (
      <section className="reader-stage empty-stage">
        <div className="drop-target">
          <FileText size={42} />
          <h1>{t("openPdfHeading")}</h1>
          <p>{t("openPdfDescription")}</p>
          <button className="primary-action" onClick={onOpenFile}>
            {t("choosePdf")}
          </button>
          {isLoading && <span className="muted">{t("loading")}</span>}
          {error && <span className="error-text">{error}</span>}
        </div>
      </section>
    );
  }

  const pageNumbers = getVisiblePages(reading);
  const renderWindowPages = getRenderWindowPages(reading);

  const syncScrollPage = () => {
    if (reading.flowMode !== "scroll" || !stageRef.current) return;
    if (!layoutReady) return;
    if (scrollFrameRef.current !== null) cancelAnimationFrame(scrollFrameRef.current);

    scrollFrameRef.current = requestAnimationFrame(() => {
      if (!stageRef.current) return;
      if (programmaticScrollTargetRef.current !== null) {
        return;
      }

      const stageRect = stageRef.current.getBoundingClientRect();
      const pageElements = Array.from(stageRef.current.querySelectorAll<HTMLElement>("[data-page-number]"));
      const anchorY = stageRect.top + 32;
      const nearest = pageElements.reduce<{ page: number; distance: number } | null>((best, element) => {
        const page = Number(element.dataset.pageNumber);
        const distance = Math.abs(element.getBoundingClientRect().top - anchorY);
        if (!best || distance < best.distance) return { page, distance };
        return best;
      }, null);

      if (nearest && nearest.page !== reading.currentPage) {
        scrollSyncedPageRef.current = nearest.page;
        onSetCurrentPage(nearest.page);
        onSetActivePage(nearest.page);
      }
    });
  };

  return (
    <section className={`reader-stage ${reading.flowMode} ${reading.spreadMode}`} ref={stageRef} onScroll={syncScrollPage}>
      <div className="pages-wrap">
        {pageNumbers.map((pageNumber) => (
          renderWindowPages.includes(pageNumber) ? (
            <PdfPageView
              key={pageNumber}
              pdf={pdf}
              pdfData={pdfData}
              pageNumber={pageNumber}
              reading={reading}
              canvasPixelRatio={canvasPixelRatio}
              initialPageSize={scalePageSize(pageSizes[pageNumber], reading)}
              pageCanvasCache={pageCanvasCache}
              tool={tool}
              annotations={annotations.filter((annotation) => annotation.page === pageNumber)}
              noteOrder={annotations
                .filter((item) => item.page === pageNumber && item.hasNote)
                .sort((left, right) => new Date(left.createdAt).getTime() - new Date(right.createdAt).getTime())}
              activeAnnotationId={activeAnnotationId}
              pendingAnnotationId={pendingAnnotationId}
              textSelection={textSelection?.page === pageNumber ? textSelection : null}
              onCreateAnnotation={onCreateAnnotation}
              onCreateNote={onCreateNote}
              onChangeAnnotationColor={onChangeAnnotationColor}
              onDeleteAnnotation={onDeleteAnnotation}
              onPageSize={onPageSize}
              onTextModel={onTextModel}
              onSelectAnnotation={(id) => {
                onSetCurrentPage(pageNumber);
                onSetActivePage(pageNumber);
                onSelectAnnotation(id);
              }}
              onTextSelection={onTextSelection}
              onClearTextSelection={onClearTextSelection}
              onClearSelection={onClearSelection}
            />
          ) : (
            <PagePlaceholder
              key={pageNumber}
              pageNumber={pageNumber}
              pageSize={scalePageSize(pageSizes[pageNumber], reading)}
              reading={reading}
            />
          )
        ))}
      </div>
      {error && <span className="error-text">{error}</span>}
    </section>
  );
}

function getVisiblePages(reading: ReadingState) {
  if (reading.flowMode === "scroll") {
    return Array.from({ length: reading.pageCount }, (_, index) => index + 1);
  }

  if (reading.spreadMode === "double") {
    return [reading.currentPage, reading.currentPage + 1].filter((page) => page <= reading.pageCount);
  }

  return [reading.currentPage];
}

function getRenderWindowPages(reading: ReadingState) {
  if (reading.flowMode !== "scroll") return getVisiblePages(reading);

  const radius = reading.spreadMode === "double" ? 4 : 3;
  const start = Math.max(1, reading.currentPage - radius);
  const end = Math.min(reading.pageCount, reading.currentPage + radius);
  return Array.from({ length: end - start + 1 }, (_, index) => start + index);
}

function getFallbackPageSize(reading: ReadingState) {
  return {
    width: (reading.rotation % 180 === 0 ? 690 : 890) * reading.scale,
    height: (reading.rotation % 180 === 0 ? 890 : 690) * reading.scale
  };
}

function scalePageSize(pageSize: { width: number; height: number } | undefined, reading: ReadingState) {
  if (!pageSize) return undefined;
  return {
    width: pageSize.width * reading.scale,
    height: pageSize.height * reading.scale
  };
}

function PagePlaceholder({
  pageNumber,
  pageSize,
  reading
}: {
  pageNumber: number;
  pageSize: { width: number; height: number } | undefined;
  reading: ReadingState;
}) {
  const t = useUiText();
  const fallbackSize = getFallbackPageSize(reading);
  const width = pageSize?.width ?? fallbackSize.width;
  const height = pageSize?.height ?? fallbackSize.height;

  return (
    <div className="page-placeholder" data-page-number={pageNumber} style={{ width, height }}>
      <span>{t("page", { page: pageNumber })}</span>
    </div>
  );
}

function PdfPageView({
  pdf,
  pdfData,
  pageNumber,
  reading,
  canvasPixelRatio,
  initialPageSize,
  pageCanvasCache,
  tool,
  annotations,
  noteOrder,
  activeAnnotationId,
  pendingAnnotationId,
  textSelection,
  onCreateAnnotation,
  onCreateNote,
  onChangeAnnotationColor,
  onDeleteAnnotation,
  onPageSize,
  onTextModel,
  onSelectAnnotation,
  onTextSelection,
  onClearTextSelection,
  onClearSelection
}: {
  pdf: PdfDocument;
  pdfData: ArrayBuffer | null;
  pageNumber: number;
  reading: ReadingState;
  canvasPixelRatio: number;
  initialPageSize: { width: number; height: number } | undefined;
  pageCanvasCache: PageCanvasCache;
  tool: AnnotationTool;
  annotations: PaperAnnotation[];
  noteOrder: PaperAnnotation[];
  activeAnnotationId: string | null;
  pendingAnnotationId: string | null;
  textSelection: TextSelectionState | null;
  onCreateAnnotation: (page: number, geometry: AnnotationRect | AnnotationGeometry) => void;
  onCreateNote: (id: string) => void;
  onChangeAnnotationColor: (id: string, color: string) => void;
  onDeleteAnnotation: (id: string) => void;
  onPageSize: (page: number, size: { width: number; height: number }) => void;
  onTextModel: (page: number, model: TextPageModel) => void;
  onSelectAnnotation: (id: string) => void;
  onTextSelection: (selection: TextSelectionState) => void;
  onClearTextSelection: () => void;
  onClearSelection: () => void;
}) {
  const t = useUiText();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const highlightCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const textLayerRef = useRef<HTMLDivElement | null>(null);
  const [pageSize, setPageSize] = useState(initialPageSize ?? getFallbackPageSize(reading));
  const [draftGeometry, setDraftGeometry] = useState<AnnotationGeometry | null>(null);
  const [draftInk, setDraftInk] = useState<AnnotationPoint[] | null>(null);
  const [colorPanelOpen, setColorPanelOpen] = useState(false);
  const [textModel, setTextModel] = useState<TextPageModel | null>(null);
  const [renderEngine, setRenderEngine] = useState<"pdfium" | "pdfjs" | "pdfjs-fallback" | "pending">("pending");
  const selectionModel = useMemo(() => {
    if (!textModel) return null;
    const canvas = renderEngine !== "pending" ? canvasRef.current : null;
    const mathUnits = collectMathSelectionUnits(textModel.chars.filter((char) => !char.angle), textModel.text, canvas
      ? (area, minWidth) => findFractionBar(canvas, area, minWidth)
      : undefined);
    return { ...textModel, mathUnits, selectionLines: buildSelectionLines(textModel.lines, mathUnits) };
  }, [textModel, renderEngine]);
  const pageAnnotations = useMemo(
    () => annotations.map((annotation) => {
      if (annotation.style === "ink" && annotation.stroke?.length) {
        const stroke = annotation.stroke.map((point) => rotateInkPoint(point, reading.rotation));
        return { ...annotation, stroke, rect: inkBounds(stroke, pageSize) };
      }
      return resolveTextHighlight(annotation, selectionModel, pageSize);
    }),
    [annotations, selectionModel, pageSize, reading.rotation]
  );
  const [textSelectionDraft, setTextSelectionDraft] = useState<{ start: number; end: number } | null>(null);
  const annotationDragRef = useRef<AnnotationDrag | null>(null);
  const inkFrameRef = useRef<number | null>(null);
  const textDragStartRef = useRef<number | null>(null);
  const textDragAngleRef = useRef(0);
  const textDragEndRef = useRef<number | null>(null);
  const textDragStartPointRef = useRef<{ x: number; y: number } | null>(null);
  const textDragHasMovedRef = useRef(false);
  const textSelectionFrameRef = useRef<number | null>(null);
  const pendingTextSelectionDraftRef = useRef<{ start: number; end: number } | null>(null);
  const annotationClickStartRef = useRef<{ x: number; y: number } | null>(null);
  const scaleRef = useRef(reading.scale);
  const rotationRef = useRef(reading.rotation);
  const usePdfiumRender = Boolean(pdfData && isPdfiumRenderEnabled());

  useEffect(() => {
    setColorPanelOpen(false);
  }, [activeAnnotationId]);

  const updateTextSelectionDraft = useCallback((draft: { start: number; end: number }) => {
    pendingTextSelectionDraftRef.current = draft;
    if (textSelectionFrameRef.current !== null) return;

    textSelectionFrameRef.current = requestAnimationFrame(() => {
      textSelectionFrameRef.current = null;
      if (!pendingTextSelectionDraftRef.current) return;
      setTextSelectionDraft(pendingTextSelectionDraftRef.current);
    });
  }, []);

  useLayoutEffect(() => {
    setPageSize((current) => {
      if (rotationRef.current !== reading.rotation) {
        return initialPageSize ?? getFallbackPageSize(reading);
      }
      const ratio = reading.scale / scaleRef.current;
      return { width: current.width * ratio, height: current.height * ratio };
    });
    scaleRef.current = reading.scale;
    rotationRef.current = reading.rotation;
  }, [initialPageSize, reading.rotation, reading.scale]);

  useEffect(() => {
    if (!canvasRef.current || !textLayerRef.current) return;
    if (!canvasRef.current.width || !canvasRef.current.height) setRenderEngine("pending");

    let isCancelled = false;
    let renderTask: pdfjsLib.RenderTask | null = null;
    let textLayer: pdfjsLib.TextLayer | null = null;
    let renderTimer: number | null = null;
    let fallbackTextModel: TextPageModel | null = null;
    const key = `${pageRenderCacheKey(pageNumber, reading.scale, reading.rotation, canvasPixelRatio)}:${usePdfiumRender ? "pdfium" : "pdfjs"}`;
    const cachedCanvas = pageCanvasCache.get(key);

    if (cachedCanvas) {
      const canvas = canvasRef.current;
      const context = canvas.getContext("2d");
      if (context) {
        canvas.width = cachedCanvas.width;
        canvas.height = cachedCanvas.height;
        canvas.style.width = cachedCanvas.style.width;
        canvas.style.height = cachedCanvas.style.height;
        const cachedWidth = Number.parseFloat(cachedCanvas.style.width);
        const cachedHeight = Number.parseFloat(cachedCanvas.style.height);
        if (Number.isFinite(cachedWidth) && Number.isFinite(cachedHeight)) {
          setPageSize({ width: cachedWidth, height: cachedHeight });
          onPageSize(pageNumber, { width: cachedWidth, height: cachedHeight });
        }
        context.setTransform(1, 0, 0, 1, 0, 0);
        context.clearRect(0, 0, canvas.width, canvas.height);
        context.drawImage(cachedCanvas, 0, 0);
        const cachedEngine = cachedCanvas.dataset.renderEngine as "pdfium" | "pdfjs" | "pdfjs-fallback" | undefined;
        if (cachedEngine && Number.isFinite(cachedWidth) && Number.isFinite(cachedHeight) && cachedWidth > 0) {
          canvas.dataset.renderEngine = cachedEngine;
          setRenderEngine(cachedEngine);
        }
      }
    }

    const renderPage = () => pdf.getPage(pageNumber).then((page) => {
      if (isCancelled || !canvasRef.current || !textLayerRef.current) return;

      const viewport = page.getViewport({ scale: reading.scale, rotation: reading.rotation });
      const canvas = canvasRef.current;
      const textLayerContainer = textLayerRef.current;
      const context = canvas.getContext("2d");
      if (!context) return;
      const renderContext = context;

      const pixelRatio = canvasPixelRatio;

      const extractOcrModelFromCanvas = async (sourceCanvas: HTMLCanvasElement, width: number, height: number) => {
        if (!window.pdfReadingOcr) return null;
        const data = await canvasToPngData(sourceCanvas);
        if (isCancelled || !data) return null;
        const ocrModel = await window.pdfReadingOcr.extractPage({
          data,
          page: pageNumber,
          width,
          height,
          scale: reading.scale,
          rotation: reading.rotation
        });
        if (isCancelled || !isTextPageModel(ocrModel)) return null;
        return {
          ...ocrModel,
          words: ocrModel.words?.length ? ocrModel.words : buildTextWords(ocrModel.text, ocrModel.chars),
          source: "ocr" as const
        };
      };

      const applyOcrFallbackFromCanvas = (sourceCanvas: HTMLCanvasElement, width: number, height: number) => {
        extractOcrModelFromCanvas(sourceCanvas, width, height)
          .then((ocrModel) => {
            if (isCancelled || !ocrModel) return;
            setTextModel(ocrModel);
            onTextModel(pageNumber, ocrModel);
          })
          .catch(() => undefined);
      };

      const renderWithPdfium = async () => {
        if (!usePdfiumRender || !pdfData || !window.pdfReadingRender) return false;
        const renderPixelRatio = canvasPixelRatio;
        const result = await window.pdfReadingRender.renderPage({
          data: pdfData,
          page: pageNumber,
          scale: reading.scale * renderPixelRatio,
          rotation: reading.rotation
        });
        if (isCancelled || !isPdfiumRenderResult(result)) return false;

        const cssWidth = result.width / renderPixelRatio;
        const cssHeight = result.height / renderPixelRatio;
        const nextCanvas = document.createElement("canvas");
        const nextContext = nextCanvas.getContext("2d");
        if (!nextContext) return false;
        nextCanvas.width = Math.floor(result.width);
        nextCanvas.height = Math.floor(result.height);
        nextCanvas.style.width = `${cssWidth}px`;
        nextCanvas.style.height = `${cssHeight}px`;
        if (result.bitmap) {
          drawPdfiumBitmap(nextContext, result.bitmap);
        } else if (result.image) {
          const image = new Image();
          await new Promise<void>((resolve, reject) => {
            image.onload = () => resolve();
            image.onerror = () => reject(new Error("PDFium render image failed to load."));
            image.src = result.image ?? "";
          });
          if (isCancelled) return true;
          nextContext.drawImage(image, 0, 0, result.width, result.height);
        }
        if (isCancelled) return true;

        const rawTextModel = isStructuredTextPageModel(result.textModel) ? result.textModel : null;
        const pdfiumTextModel = rawTextModel && isReadableTextModel(rawTextModel.text)
          ? scaleTextPageModel({
              ...rawTextModel,
              words: rawTextModel.words?.length ? rawTextModel.words : buildTextWords(rawTextModel.text, rawTextModel.chars),
              source: "pdfium" as const
            }, 1 / renderPixelRatio)
          : null;
        const shouldUseOcrModel = !pdfiumTextModel || shouldTryOcrFallback(pdfiumTextModel);

        canvas.width = nextCanvas.width;
        canvas.height = nextCanvas.height;
        canvas.style.width = nextCanvas.style.width;
        canvas.style.height = nextCanvas.style.height;
        renderContext.setTransform(1, 0, 0, 1, 0, 0);
        renderContext.drawImage(nextCanvas, 0, 0);
        setPageSize({ width: cssWidth, height: cssHeight });
        onPageSize(pageNumber, { width: cssWidth, height: cssHeight });
        canvas.dataset.renderEngine = "pdfium";
        setRenderEngine("pdfium");
        logRenderEngine(pageNumber, "pdfium");

        nextCanvas.dataset.renderEngine = "pdfium";
        pageCanvasCache.set(key, nextCanvas);

        if (pdfiumTextModel) {
          setTextModel(pdfiumTextModel);
          onTextModel(pageNumber, pdfiumTextModel);
        }
        if (shouldUseOcrModel) {
          applyOcrFallbackFromCanvas(nextCanvas, cssWidth, cssHeight);
        }
        textLayerContainer.replaceChildren();
        return true;
      };

      if (usePdfiumRender) {
        renderWithPdfium()
          .then((handled) => {
            if (handled || isCancelled) return;
            canvas.dataset.renderEngine = "pdfjs-fallback";
            setRenderEngine("pdfjs-fallback");
            logRenderEngine(pageNumber, "pdfjs-fallback");
            renderWithPdfJs();
          })
          .catch(() => {
            if (!isCancelled) {
              canvas.dataset.renderEngine = "pdfjs-fallback";
              setRenderEngine("pdfjs-fallback");
              logRenderEngine(pageNumber, "pdfjs-fallback");
              renderWithPdfJs();
            }
          });
        return;
      }

      function renderWithPdfJs() {
        canvas.width = Math.floor(viewport.width * pixelRatio);
        canvas.height = Math.floor(viewport.height * pixelRatio);
        canvas.style.width = `${viewport.width}px`;
        canvas.style.height = `${viewport.height}px`;
        renderContext.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
        setPageSize({ width: viewport.width, height: viewport.height });
        onPageSize(pageNumber, { width: viewport.width, height: viewport.height });
        canvas.dataset.renderEngine = usePdfiumRender ? "pdfjs-fallback" : "pdfjs";
        setRenderEngine(usePdfiumRender ? "pdfjs-fallback" : "pdfjs");
        logRenderEngine(pageNumber, usePdfiumRender ? "pdfjs-fallback" : "pdfjs");
        renderTask = page.render({ canvasContext: renderContext, viewport });
        renderTask.promise
          .then(() => {
            if (isCancelled) return;
            const cached = document.createElement("canvas");
            const cacheContext = cached.getContext("2d");
            if (!cacheContext) return;
            cached.width = canvas.width;
            cached.height = canvas.height;
            cached.style.width = canvas.style.width;
            cached.style.height = canvas.style.height;
            cached.dataset.renderEngine = usePdfiumRender ? "pdfjs-fallback" : "pdfjs";
            cacheContext.drawImage(canvas, 0, 0);
            pageCanvasCache.set(key, cached);

            if (!fallbackTextModel || !shouldTryOcrFallback(fallbackTextModel)) return;
            applyOcrFallbackFromCanvas(canvas, viewport.width, viewport.height);
          })
          .catch(() => undefined);

      textLayerContainer.replaceChildren();
      textLayer = new pdfjsLib.TextLayer({
        textContentSource: page.streamTextContent(),
        container: textLayerContainer,
        viewport
      });
      textLayer.render().catch(() => undefined);

      page.getTextContent().then((textContent) => {
        if (!isCancelled) {
          const fallbackModel = buildTextPageModel(textContent, viewport);
          fallbackTextModel = fallbackModel;
          if (pdfData && window.pdfReadingText) {
            window.pdfReadingText
              .extractPage({
                data: pdfData,
                page: pageNumber,
                scale: reading.scale,
                rotation: reading.rotation
              })
              .then((pdfiumModel) => {
                if (isCancelled) return;
                if (!isTextPageModel(pdfiumModel)) {
                  setTextModel(fallbackModel);
                  onTextModel(pageNumber, fallbackModel);
                  return;
                }
                const candidateModel = {
                  ...pdfiumModel,
                  words: pdfiumModel.words?.length ? pdfiumModel.words : buildTextWords(pdfiumModel.text, pdfiumModel.chars),
                  source: "pdfium" as const
                };
                // Both engines report page coordinates. Matching by row number can move text with superscripts.
                const nextModel =
                  isSpatiallyReliableTextModel(candidateModel, fallbackModel)
                    ? candidateModel
                    : fallbackModel;
                setTextModel(nextModel);
                onTextModel(pageNumber, nextModel);
              })
              .catch(() => {
                if (isCancelled) return;
                setTextModel(fallbackModel);
                onTextModel(pageNumber, fallbackModel);
              });
            return;
          }

          setTextModel(fallbackModel);
          onTextModel(pageNumber, fallbackModel);
        }
      }).catch(() => undefined);
      }

      renderWithPdfJs();

    });

    const delay = reading.flowMode === "scroll" ? Math.min(Math.abs(pageNumber - reading.currentPage) * 45, 450) : 0;
    renderTimer = window.setTimeout(() => {
      renderPage().catch(() => undefined);
    }, delay);

    return () => {
      isCancelled = true;
      if (renderTimer !== null) window.clearTimeout(renderTimer);
      renderTask?.cancel();
      textLayer?.cancel();
    };
  }, [canvasPixelRatio, pageCanvasCache, pdf, pdfData, pageNumber, reading.flowMode, reading.rotation, reading.scale]);

  useLayoutEffect(() => {
    const overlayCanvas = highlightCanvasRef.current;
    if (!overlayCanvas || !pageSize.width || !pageSize.height) return;

    const overlayPixelRatio = canvasPixelRatio;
    overlayCanvas.width = Math.max(1, Math.floor(pageSize.width * overlayPixelRatio));
    overlayCanvas.height = Math.max(1, Math.floor(pageSize.height * overlayPixelRatio));
    overlayCanvas.style.width = `${pageSize.width}px`;
    overlayCanvas.style.height = `${pageSize.height}px`;

    const overlayContext = overlayCanvas.getContext("2d");
    if (!overlayContext) return;

    overlayContext.setTransform(1, 0, 0, 1, 0, 0);
    overlayContext.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height);
    applyCanvasHighlights(overlayContext, pageSize, overlayPixelRatio, pageAnnotations, canvasRef.current);
  }, [pageAnnotations, canvasPixelRatio, pageSize.height, pageSize.width, renderEngine]);

  useEffect(() => () => {
    if (textSelectionFrameRef.current !== null) cancelAnimationFrame(textSelectionFrameRef.current);
    if (inkFrameRef.current !== null) cancelAnimationFrame(inkFrameRef.current);
  }, []);

  const getPoint = (event: React.PointerEvent<HTMLDivElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    const scaleX = bounds.width ? pageSize.width / bounds.width : 1;
    const scaleY = bounds.height ? pageSize.height / bounds.height : 1;
    return {
      x: Math.min(Math.max((event.clientX - bounds.left) * scaleX, 0), pageSize.width),
      y: Math.min(Math.max((event.clientY - bounds.top) * scaleY, 0), pageSize.height)
    };
  };

  const normalizeRect = (start: { x: number; y: number }, end: { x: number; y: number }) => ({
    x: Math.min(start.x, end.x) / pageSize.width,
    y: Math.min(start.y, end.y) / pageSize.height,
    width: Math.abs(end.x - start.x) / pageSize.width,
    height: Math.abs(end.y - start.y) / pageSize.height
  });

  const normalizePoint = (point: AnnotationPoint) => ({
    x: point.x / pageSize.width,
    y: point.y / pageSize.height
  });

  const endAnnotationDrag = (pointerId: number) => {
    const drag = annotationDragRef.current;
    if (drag?.pointerId !== pointerId) return null;

    annotationDragRef.current = null;
    if (inkFrameRef.current !== null) {
      cancelAnimationFrame(inkFrameRef.current);
      inkFrameRef.current = null;
    }
    setDraftInk(null);
    setDraftGeometry(null);
    return drag;
  };

  const selectTextWithPdfium = async (start: { x: number; y: number }, end: { x: number; y: number }) => {
    if (!pdfData || !window.pdfReadingText?.selectText) return null;
    const result = await window.pdfReadingText.selectText({
      data: pdfData,
      page: pageNumber,
      scale: reading.scale,
      rotation: reading.rotation,
      start,
      end
    });
    if (!isPdfiumTextSelectionResult(result)) return null;
    return buildPdfiumNativeSelection(result, pageSize);
  };

  const selectionRects = tool.mode === "select"
    ? textSelectionDraft
      ? buildCustomTextSelection(selectionModel, textSelectionDraft.start, textSelectionDraft.end, pageSize)?.overlayRects
      : textSelection?.overlayRects
    : undefined;
  const pendingAnnotation = pageAnnotations.find((annotation) => annotation.id === pendingAnnotationId);
  const activeAnnotation = pageAnnotations.find((annotation) => annotation.id === activeAnnotationId);
  const inkWidth = 2 * reading.scale;

  return (
    <div
      className="page-layer"
      data-page-number={pageNumber}
      data-render-engine={renderEngine}
      data-tool={tool.mode === "annotate" ? tool.style : "select"}
      style={{ width: pageSize.width, height: pageSize.height, "--text-hit-slop": `${Math.min(0.02 + reading.scale * 0.018, 0.065)}em` } as CSSProperties}
      onPointerDown={(event) => {
        if (!pageSize.width || !pageSize.height || event.button !== 0 || annotationDragRef.current) return;
        onClearSelection();
        if (tool.mode === "select") {
          if (textSelection) onClearTextSelection();
          return;
        }
        event.currentTarget.setPointerCapture(event.pointerId);
        const point = getPoint(event);
        const stroke = tool.style === "ink" ? [normalizePoint(point)] : undefined;
        annotationDragRef.current = { pointerId: event.pointerId, start: point, stroke };
        if (stroke) setDraftInk([...stroke]);
        else setDraftGeometry({ rect: normalizeRect(point, point) });
      }}
      onPointerMove={(event) => {
        const drag = annotationDragRef.current;
        if (drag?.pointerId !== event.pointerId) return;
        if (!(event.buttons & 1)) {
          endAnnotationDrag(event.pointerId);
          return;
        }
        const point = getPoint(event);
        if (!drag.stroke) {
          setDraftGeometry({ rect: normalizeRect(drag.start, point) });
          return;
        }

        const lastPoint = drag.stroke[drag.stroke.length - 1];
        if (Math.hypot(point.x - lastPoint.x * pageSize.width, point.y - lastPoint.y * pageSize.height) < 0.8) return;
        drag.stroke.push(normalizePoint(point));
        if (inkFrameRef.current !== null) return;
        inkFrameRef.current = requestAnimationFrame(() => {
          inkFrameRef.current = null;
          const stroke = annotationDragRef.current?.stroke;
          if (stroke) setDraftInk([...stroke]);
        });
      }}
      onPointerUp={(event) => {
        const drag = endAnnotationDrag(event.pointerId);
        if (!drag) return;
        const endPoint = getPoint(event);
        if (drag.stroke) {
          const end = normalizePoint(endPoint);
          const last = drag.stroke[drag.stroke.length - 1];
          if (last.x !== end.x || last.y !== end.y) drag.stroke.push(end);

          // Save points relative to the unrotated page so rotating the view moves the stroke with the PDF.
          const stroke = drag.stroke.map((point) => rotateInkPoint(point, -reading.rotation));
          const unrotatedSize = reading.rotation % 180
            ? { width: pageSize.height, height: pageSize.width }
            : pageSize;
          onCreateAnnotation(pageNumber, { rect: inkBounds(stroke, unrotatedSize), stroke });
          return;
        }

        const rect = normalizeRect(drag.start, endPoint);
        if (rect.width > 0.01 && rect.height > 0.006) {
          onCreateAnnotation(pageNumber, rect);
        }
      }}
      onPointerCancel={(event) => endAnnotationDrag(event.pointerId)}
      onPointerLeave={(event) => {
        if (!event.currentTarget.hasPointerCapture(event.pointerId)) endAnnotationDrag(event.pointerId);
      }}
      onLostPointerCapture={(event) => {
        if (!(event.buttons & 1)) endAnnotationDrag(event.pointerId);
      }}
    >
      <canvas ref={canvasRef} />
      <canvas className="highlight-canvas" ref={highlightCanvasRef} />
      <div
        className={`textLayer text-layer ${tool.mode === "select" ? "selectable" : ""}`}
        ref={textLayerRef}
        onPointerDown={(event) => {
          if (tool.mode !== "select" || event.button !== 0) return;
          event.preventDefault();
          event.stopPropagation();
          onClearSelection();
          const point = getPoint(event);
          const start = displayMathAtPoint(selectionModel?.mathUnits ?? [], point)?.start ?? hitTestTextChar(textModel, point, "start");
          if (start === null) {
            onClearTextSelection();
            return;
          }
          event.currentTarget.setPointerCapture(event.pointerId);
          textDragStartRef.current = start;
          textDragAngleRef.current = textModel?.lines.find((line) => line.start <= start && start <= line.end)?.angle ?? 0;
          textDragEndRef.current = start;
          textDragStartPointRef.current = point;
          textDragHasMovedRef.current = false;
          pendingTextSelectionDraftRef.current = null;
          setTextSelectionDraft(null);
          onClearTextSelection();
        }}
        onPointerMove={(event) => {
          if (tool.mode !== "select" || textDragStartRef.current === null) return;
          event.preventDefault();
          const point = getPoint(event);
          const startPoint = textDragStartPointRef.current;
          if (startPoint && !textDragHasMovedRef.current) {
            const dragDistance = Math.hypot(point.x - startPoint.x, point.y - startPoint.y);
            if (dragDistance < 4) return;
            textDragHasMovedRef.current = true;
          }
          const angle = textDragAngleRef.current;
          const normalEnd = hitTestTextChar(textModel, point, "normal", angle, textDragEndRef.current);
          const affinity = normalEnd !== null && normalEnd < textDragStartRef.current ? "backwardEnd" : "forwardEnd";
          const mathUnits = angle === 0 ? selectionModel?.mathUnits ?? [] : [];
          const end = displayMathAtPoint(mathUnits, point)?.start ?? hitTestTextChar(textModel, point, affinity, angle, textDragEndRef.current);
          if (end !== null) {
            textDragEndRef.current = end;
            const range = mathDragRange(mathUnits, textDragStartRef.current, end, startPoint, point);
            if (range.end > range.start) {
              updateTextSelectionDraft(range);
            }
          }
        }}
        onPointerUp={async (event) => {
          if (tool.mode !== "select" || textDragStartRef.current === null) return;
          event.preventDefault();
          event.stopPropagation();
          const point = getPoint(event);
          const bounds = event.currentTarget.getBoundingClientRect();
          const dragStart = textDragStartRef.current;
          const dragStartPoint = textDragStartPointRef.current;
          const angle = textDragAngleRef.current;
          const normalEnd = hitTestTextChar(textModel, point, "normal", angle, textDragEndRef.current);
          const affinity = normalEnd !== null && normalEnd < textDragStartRef.current ? "backwardEnd" : "forwardEnd";
          const mathUnits = angle === 0 ? selectionModel?.mathUnits ?? [] : [];
          const end = displayMathAtPoint(mathUnits, point)?.start
            ?? hitTestTextChar(textModel, point, affinity, angle, textDragEndRef.current)
            ?? textDragEndRef.current;
          const didDrag = textDragHasMovedRef.current;
          textDragStartRef.current = null;
          textDragEndRef.current = null;
          textDragStartPointRef.current = null;
          textDragHasMovedRef.current = false;
          pendingTextSelectionDraftRef.current = null;
          if (textSelectionFrameRef.current !== null) {
            cancelAnimationFrame(textSelectionFrameRef.current);
            textSelectionFrameRef.current = null;
          }
          if (!didDrag) {
            setTextSelectionDraft(null);
            onClearTextSelection();
            return;
          }
          const range = end === null ? null : mathDragRange(mathUnits, dragStart, end, dragStartPoint, point);
          const customSelection = range && buildCustomTextSelection(selectionModel, range.start, range.end, pageSize);
          const nativeSelection =
            customSelection === null && dragStartPoint ? await selectTextWithPdfium(dragStartPoint, point).catch(() => null) : null;
          const selection = customSelection ?? nativeSelection;
          setTextSelectionDraft(null);
          if (!selection) {
            onClearTextSelection();
            return;
          }
          onTextSelection({
            text: selection.text,
            translationText: customSelection && !customSelection.filteredFlows && range && textModel?.source === "pdfium"
              ? rejoinDetachedScripts(textModel.chars, textModel.text, range)
              : undefined,
            page: pageNumber,
            rects: textSelectionAnnotationRects(selection.overlayRects, pageSize),
            overlayRects: selection.overlayRects,
            range: selection.range,
            position: {
              left: bounds.left + selection.toolbarPoint.left,
              top: Math.max(8, bounds.top + selection.toolbarPoint.top - 42)
            }
          });
        }}
      />
      <div className="annotation-visual-layer">
        {pageAnnotations.map((annotation) => (
          <AnnotationVisual annotation={annotation} key={annotation.id} pageSize={pageSize} />
        ))}
      </div>
      {selectionRects?.length ? (
        <div className="custom-text-selection-layer">
          {textSelectionStyles(selectionRects, pageSize).map((style, index) => (
            <div className="custom-text-selection" key={index} style={style} />
          ))}
        </div>
      ) : null}
      <div className="annotation-layer">
        {getAnnotationClickOrder(pageAnnotations).map((annotation, orderIndex) => {
          const rects = annotationRects(annotation);
          const noteIndex = noteOrder.findIndex((item) => item.id === annotation.id) + 1;
          const active = activeAnnotationId === annotation.id;
          return (
            <button
              className={`annotation-mark ${annotation.style} ${active ? "active" : ""}`}
              key={annotation.id}
              style={markStyle(annotation, pageSize, orderIndex)}
              onPointerDown={(event) => {
                annotationClickStartRef.current = { x: event.clientX, y: event.clientY };
                if (tool.mode === "select") event.stopPropagation();
              }}
              onClick={(event) => {
                event.stopPropagation();
                const start = annotationClickStartRef.current;
                annotationClickStartRef.current = null;
                if (tool.mode === "annotate" && start && Math.hypot(event.clientX - start.x, event.clientY - start.y) > 4) return;
                onSelectAnnotation(annotation.id);
              }}
              title={annotation.hasNote ? t("linkedNote", { index: noteIndex }) : t("annotationWithoutNote")}
            >
              {active && annotation.style === "highlight" && <HighlightOutline annotation={annotation} pageSize={pageSize} />}
              {annotation.style === "ink" && annotation.stroke?.length ? (
                <>
                  <InkStroke
                    points={annotation.stroke}
                    color={annotation.color}
                    pageSize={pageSize}
                    strokeWidth={inkWidth}
                    bounds={annotation.rect}
                  />
                  {annotation.hasNote && <span className="annotation-note-badge" style={noteBadgeStyle(pageSize)}>{noteIndex}</span>}
                </>
              ) : rects.map((rect, index) => (
                <span
                  className="annotation-hit-segment"
                  key={index}
                  style={segmentStyle(annotation, rect, pageSize)}
                >
                  {index === 0 && annotation.hasNote && (
                    <span className="annotation-note-badge" style={noteBadgeStyle(pageSize)}>{noteIndex}</span>
                  )}
                </span>
              ))}
            </button>
          );
        })}
        {pendingAnnotation && !pendingAnnotation.hasNote && (
          <button
            className="add-note-bubble"
            style={bubbleStyle(pendingAnnotation, pageSize)}
            title={t("addNote")}
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => {
              event.stopPropagation();
              onCreateNote(pendingAnnotation.id);
            }}
          >
            <MessageSquarePlus size={15} />
          </button>
        )}
        {activeAnnotation && (
          <div
            className="annotation-action-popover"
            style={popoverStyle(activeAnnotation, pageSize)}
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => event.stopPropagation()}
          >
            <div className="annotation-action-row">
              <button title={t("addOrOpenNote")} onClick={() => onCreateNote(activeAnnotation.id)}>
                <MessageSquarePlus size={15} />
                {t("note")}
              </button>
              <button className="danger" title={t("deleteAnnotation")} onClick={() => onDeleteAnnotation(activeAnnotation.id)}>
                <Trash2 size={15} />
                {t("delete")}
              </button>
            </div>
            <button className="annotation-color-toggle" title={t("changeColor")} onClick={() => setColorPanelOpen((value) => !value)}>
              <Palette size={15} />
              {t("changeColor")}
            </button>
            {colorPanelOpen && (
              <div className="annotation-color-row" aria-label={t("changeColor")}>
                {toolColors.map((color) => {
                  return (
                    <button
                      className={`annotation-color-swatch ${activeAnnotation.color === color ? "active" : ""}`}
                      key={color}
                      style={{ "--swatch-color": color } as CSSProperties}
                      title={t("changeColor")}
                      onClick={() => {
                        onChangeAnnotationColor(activeAnnotation.id, color);
                        setColorPanelOpen(false);
                      }}
                    />
                  );
                })}
              </div>
            )}
          </div>
        )}
        {draftGeometry && (
          <div className="annotation-draft highlight" style={markStyleForRect(draftGeometry.rect, tool.color, pageSize)} />
        )}
        {draftInk && <InkStroke points={draftInk} color={tool.color} pageSize={pageSize} strokeWidth={inkWidth} />}
      </div>
    </div>
  );
}

function HighlightOutline({
  annotation,
  pageSize
}: {
  annotation: PaperAnnotation;
  pageSize: { width: number; height: number };
}) {
  const maskId = useId();
  const padding = 3;
  const stroke = 2;
  const outset = padding + stroke;
  const bounds = rectToStyle(annotation.rect, pageSize);
  const width = bounds.width + 2 * outset;
  const height = bounds.height + 2 * outset;
  const boxes = annotationRects(annotation)
    .filter((rect) => rect.width > 0 && rect.height > 0)
    .map((rect) => {
      const box = rectToStyle(rect, pageSize);
      const left = box.left - bounds.left;
      const top = box.top - bounds.top;
      return { left, right: left + box.width, top, bottom: top + box.height, height: box.height };
    })
    .sort((left, right) => left.top - right.top);
  const padded = boxes.map(({ left, right, top, bottom }) => ({
    left: left - padding,
    right: right + padding,
    top: top - padding,
    bottom: bottom + padding
  }));

  // Join nearby rows where their text spans overlap horizontally.
  for (const [index, upper] of boxes.entries()) {
    for (let next = index + 1; next < boxes.length; next += 1) {
      const lower = boxes[next];
      const gap = lower.top - upper.bottom;
      if (gap > Math.max(2 * outset, upper.height / 2)) break;
      const horizontalOverlap = Math.min(upper.right, lower.right) - Math.max(upper.left, lower.left);
      if (gap <= 0 || gap > Math.max(2 * outset, Math.min(upper.height, lower.height) / 2) || horizontalOverlap <= 0) continue;

      const middle = upper.bottom + gap / 2;
      padded[index].bottom = Math.max(padded[index].bottom, middle);
      padded[next].top = Math.min(padded[next].top, middle);
    }
  }

  // Punch out the union of the padded boxes so shared edges stay transparent.
  const path = (extra: number) => padded.map(({ left, right, top, bottom }) =>
    `M ${left - extra} ${top - extra} H ${right + extra} V ${bottom + extra} H ${left - extra} Z`
  ).join(" ");

  return (
    <svg
      className="highlight-outline"
      aria-hidden="true"
      focusable="false"
      width={width}
      height={height}
      viewBox={`${-outset} ${-outset} ${width} ${height}`}
      style={{ left: -outset, top: -outset }}
    >
      <defs>
        <mask id={maskId} maskUnits="userSpaceOnUse" x={-outset} y={-outset} width={width} height={height}>
          <rect x={-outset} y={-outset} width={width} height={height} fill="white" />
          <path d={path(0)} fill="black" />
        </mask>
      </defs>
      <path d={path(stroke)} fill="currentColor" mask={`url(#${maskId})`} />
    </svg>
  );
}

function AnnotationVisual({
  annotation,
  pageSize
}: {
  annotation: PaperAnnotation;
  pageSize: { width: number; height: number };
}) {
  if (annotation.style === "highlight" || annotation.style === "ink") return null;
  const rects = annotationRects(annotation);
  if (!rects.length) return null;
  const bounds = boundingAnnotationRect(rects);

  return (
    <div
      className={`annotation-visual ${annotation.style} ${annotation.kind} ${rects.length > 1 ? "multi" : ""}`}
      style={markStyleForRect(bounds, annotation.color, pageSize)}
    >
      {rects.length > 1 && (
        <div className={`annotation-segments ${annotation.style} ${annotation.kind}`}>
          {rects.map((rect, index) => (
            <div
              className={`annotation-segment ${annotation.style} ${annotation.kind}`}
              key={index}
              style={segmentStyleForRect(bounds, annotation.color, rect, pageSize)}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function SheetManagerDialog({
  activeSheetId,
  sheets,
  onClose,
  onJump,
  onRemove,
  onSelect,
  onUpdate
}: {
  activeSheetId: string | null;
  sheets: PaperSheetNote[];
  onClose: () => void;
  onJump: (sheet: PaperSheetNote) => void;
  onRemove: (id: string) => void;
  onSelect: (id: string) => void;
  onUpdate: (id: string, patch: Partial<Pick<PaperSheetNote, "title" | "content" | "height">>) => void;
}) {
  const t = useUiText();
  const orderedSheets = useMemo(
    () => [...sheets].sort((a, b) => a.page - b.page || Date.parse(a.createdAt) - Date.parse(b.createdAt)),
    [sheets]
  );
  const [selectedId, setSelectedId] = useState<string | null>(activeSheetId ?? orderedSheets[0]?.id ?? null);

  useEffect(() => {
    if (!orderedSheets.length) {
      setSelectedId(null);
      return;
    }
    if (!selectedId || !orderedSheets.some((sheet) => sheet.id === selectedId)) {
      setSelectedId(activeSheetId && orderedSheets.some((sheet) => sheet.id === activeSheetId) ? activeSheetId : orderedSheets[0].id);
    }
  }, [activeSheetId, orderedSheets, selectedId]);

  const selectedSheet = orderedSheets.find((sheet) => sheet.id === selectedId) ?? null;

  const formatUpdatedAt = (value: string) => {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "";
    return new Intl.DateTimeFormat(undefined, {
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit"
    }).format(date);
  };

  const handleSelect = (id: string) => {
    setSelectedId(id);
    onSelect(id);
  };

  const handleRemove = (id: string) => {
    const index = orderedSheets.findIndex((sheet) => sheet.id === id);
    const nextSheet = orderedSheets[index + 1] ?? orderedSheets[index - 1] ?? null;
    setSelectedId(nextSheet?.id ?? null);
    onRemove(id);
  };

  return (
    <div className="settings-backdrop" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <section className="sheet-manager-dialog" onMouseDown={(event) => event.stopPropagation()}>
        <header className="settings-dialog-header">
          <div>
            <h2>{t("noteSheetManager")}</h2>
            <p>{t("noteSheetManagerDescription")}</p>
          </div>
          <button title={t("closeSettings")} onClick={onClose}>
            <X size={17} />
          </button>
        </header>
        <div className="sheet-manager-body">
          <aside className="sheet-manager-list">
            <div className="sheet-manager-list-title">
              <strong>{t("allNoteSheets")}</strong>
              <span>{t("itemCount", { count: orderedSheets.length })}</span>
            </div>
            {orderedSheets.length === 0 ? (
              <div className="sheet-manager-empty">
                <NotebookPen size={22} />
                <p>{t("noNoteSheets")}</p>
              </div>
            ) : (
              <div className="sheet-manager-items">
                {orderedSheets.map((sheet) => (
                  <button
                    className={sheet.id === selectedId ? "active" : ""}
                    key={sheet.id}
                    onClick={() => handleSelect(sheet.id)}
                  >
                    <span>{t("page", { page: sheet.page })}</span>
                    <strong>{sheet.title || t("noteSheetTitle", { page: sheet.page, index: 1 })}</strong>
                    <small>{t("noteSheetUpdated", { time: formatUpdatedAt(sheet.updatedAt) })}</small>
                  </button>
                ))}
              </div>
            )}
          </aside>
          <section className="sheet-manager-detail">
            {selectedSheet ? (
              <>
                <div className="sheet-manager-detail-header">
                  <div>
                    <span>{t("page", { page: selectedSheet.page })}</span>
                    <h3>{t("noteSheetDetail")}</h3>
                  </div>
                  <div className="sheet-manager-actions">
                    <button onClick={() => onJump(selectedSheet)}>{t("jumpToNoteSheet")}</button>
                    <button className="danger" onClick={() => handleRemove(selectedSheet.id)}>
                      <Trash2 size={14} />
                      {t("delete")}
                    </button>
                  </div>
                </div>
                <input
                  className="sheet-manager-title-input"
                  value={selectedSheet.title}
                  onChange={(event) => onUpdate(selectedSheet.id, { title: event.target.value })}
                />
                <textarea
                  className="sheet-manager-content-input"
                  value={selectedSheet.content}
                  onChange={(event) => onUpdate(selectedSheet.id, { content: event.target.value })}
                  spellCheck={false}
                />
                <div className="sheet-manager-preview">{renderRichNote(selectedSheet.content)}</div>
              </>
            ) : (
              <div className="sheet-manager-empty detail">
                <NotebookPen size={24} />
                <p>{t("noNoteSheets")}</p>
              </div>
            )}
          </section>
        </div>
      </section>
    </div>
  );
}

function SheetNoteTray({
  activeSheet,
  pageSheets,
  visiblePages,
  isAvailable,
  isOpen,
  onAddSheet,
  onSelectSheet,
  onOpen,
  onClose,
  onRemove,
  onUpdate
}: {
  activeSheet: PaperSheetNote | null;
  pageSheets: PaperSheetNote[];
  visiblePages: number[];
  isAvailable: boolean;
  isOpen: boolean;
  onAddSheet: (page?: number) => void;
  onSelectSheet: (id: string) => void;
  onOpen: () => void;
  onClose: () => void;
  onRemove: (id: string) => void;
  onUpdate: (id: string, patch: Partial<Pick<PaperSheetNote, "title" | "content" | "height">>) => void;
}) {
  const t = useUiText();
  const resizeRef = useRef<{ startY: number; startHeight: number } | null>(null);
  const [addMenuOpen, setAddMenuOpen] = useState(false);

  useEffect(() => {
    if (!isOpen) setAddMenuOpen(false);
  }, [isOpen]);

  const handleAdd = () => {
    if (visiblePages.length <= 1) {
      onAddSheet(visiblePages[0]);
      return;
    }
    setAddMenuOpen((open) => !open);
  };

  const chooseAddPage = (page: number) => {
    onAddSheet(page);
    setAddMenuOpen(false);
  };

  if (!isOpen) {
    return (
      <button className="sheet-float-button" title={t("openNoteSheet")} disabled={!isAvailable} onClick={onOpen}>
        <NotebookPen size={19} />
        <span>{pageSheets.length}</span>
      </button>
    );
  }

  if (!activeSheet) {
    return (
      <aside className="sheet-tray empty-sheet-tray" style={{ height: 240 }}>
        <div className="sheet-header">
          <div className="sheet-empty-title">{t("currentPageSheets")}</div>
          <div className="sheet-actions">
            <AddSheetButton addMenuOpen={addMenuOpen} onAdd={handleAdd} onChoosePage={chooseAddPage} visiblePages={visiblePages} />
            <button title={t("collapseNoteSheet")} onClick={onClose}>
              <X size={16} />
            </button>
          </div>
        </div>
        <div className="sheet-empty-state">
          <NotebookPen size={24} />
          <p>{t("emptyNoteSheet")}</p>
        </div>
      </aside>
    );
  }

  return (
    <aside className="sheet-tray" style={{ height: activeSheet.height }}>
      <button
        className="sheet-resizer"
        title={t("resizeNoteSheet")}
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId);
          resizeRef.current = { startY: event.clientY, startHeight: activeSheet.height };
        }}
        onPointerMove={(event) => {
          if (!resizeRef.current) return;
          const nextHeight = resizeRef.current.startHeight + resizeRef.current.startY - event.clientY;
          onUpdate(activeSheet.id, { height: Math.min(Math.max(nextHeight, 180), 560) });
        }}
        onPointerUp={() => {
          resizeRef.current = null;
        }}
      >
        <GripHorizontal size={18} />
      </button>

      <div className="sheet-header">
        <div className="sheet-tabs">
          {pageSheets.map((sheet) => (
            <button
              className={sheet.id === activeSheet.id ? "active" : ""}
              key={sheet.id}
              onClick={() => onSelectSheet(sheet.id)}
            >
              <span>{t("page", { page: sheet.page })}</span>
              {sheet.title}
            </button>
          ))}
        </div>
        <div className="sheet-actions">
          <AddSheetButton addMenuOpen={addMenuOpen} onAdd={handleAdd} onChoosePage={chooseAddPage} visiblePages={visiblePages} />
          <button title={t("deleteNoteSheet")} onClick={() => onRemove(activeSheet.id)}>
            {t("delete")}
          </button>
          <button title={t("collapseNoteSheet")} onClick={onClose}>
            <X size={16} />
          </button>
        </div>
      </div>

      <div className="sheet-body">
        <section className="sheet-editor">
          <input
            className="sheet-title-input"
            value={activeSheet.title}
            onChange={(event) => onUpdate(activeSheet.id, { title: event.target.value })}
          />
          <textarea
            value={activeSheet.content}
            onChange={(event) => onUpdate(activeSheet.id, { content: event.target.value })}
            spellCheck={false}
          />
        </section>
        <section className="sheet-preview">{renderRichNote(activeSheet.content)}</section>
      </div>
    </aside>
  );
}

function TextSelectionToolbar({
  selection,
  onCopy,
  onTranslate,
  onAsk,
  onHighlight
}: {
  selection: TextSelectionState;
  onCopy: () => void;
  onTranslate: () => void;
  onAsk: () => void;
  onHighlight: () => void;
}) {
  const t = useUiText();
  return (
    <div className="selection-toolbar" style={{ left: selection.position.left, top: selection.position.top }}>
      <div className="selection-actions">
        <button title={t("copy")} onClick={onCopy}>
          <Clipboard size={14} />
          {t("copy")}
        </button>
        <button title={t("translate")} onClick={onTranslate}>
          <Languages size={14} />
          {t("translate")}
        </button>
        <button title={t("ask")} onClick={onAsk}>
          <Bot size={14} />
          {t("ask")}
        </button>
        <button title={t("highlight")} onClick={onHighlight}>
          <Highlighter size={14} />
          {t("highlight")}
        </button>
      </div>
    </div>
  );
}

function SettingsDialog({
  freeQuota,
  language,
  theme,
  onClose,
  onLanguageChange,
  onThemeChange
}: {
  freeQuota: FreeQuota | null;
  language: AppLanguage;
  theme: AppTheme;
  onClose: () => void;
  onLanguageChange: (language: AppLanguage) => void;
  onThemeChange: (theme: AppTheme) => void;
}) {
  const t = useUiText();
  const [dataDirectory, setDataDirectory] = useState<{ path: string; usingCustom: boolean } | null>(null);
  const [dataDirectoryBusy, setDataDirectoryBusy] = useState(false);
  const [migrateData, setMigrateData] = useState(true);
  const [dataDirectoryMessage, setDataDirectoryMessage] = useState("");

  useEffect(() => {
    let active = true;
    appBridge.getDataDirectory()
      .then((value) => {
        if (active) setDataDirectory(value);
      })
      .catch(() => {
        if (active) setDataDirectory({ path: "", usingCustom: false });
      });
    return () => {
      active = false;
    };
  }, []);

  const handleChangeDataDirectory = async () => {
    try {
      setDataDirectoryMessage("");
      setDataDirectoryBusy(true);
      const selection = await appBridge.chooseDataDirectory();
      if (selection.canceled) return;
      const selectedPath = selection.path;
      if (!selectedPath) return;
      const result = await appBridge.setDataDirectory(selectedPath, migrateData);
      setDataDirectory({ path: result.path, usingCustom: true });
      setDataDirectoryMessage(t("dataDirectorySaved"));
      if (result.restartRequired) {
        await appBridge.restart();
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (message === "DATA_DIRECTORY_NESTED") {
        setDataDirectoryMessage(t("nestedDataDirectoryError"));
      } else if (message === "DATA_DIRECTORY_UNAVAILABLE") {
        setDataDirectoryMessage(t("dataDirectoryUnavailable"));
      } else {
        setDataDirectoryMessage(t("selectDirectoryFailed"));
      }
    } finally {
      setDataDirectoryBusy(false);
    }
  };

  return (
    <div className="settings-backdrop" onMouseDown={onClose}>
      <section className="settings-dialog" role="dialog" aria-modal="true" aria-label={t("settings")} onMouseDown={(event) => event.stopPropagation()}>
        <header className="settings-dialog-header">
          <h2>{t("settings")}</h2>
          <button title={t("closeSettings")} onClick={onClose}>
            <X size={17} />
          </button>
        </header>

        <div className="settings-section">
          <div className="settings-section-title">
            <h3>{t("theme")}</h3>
          </div>
          <label className="settings-field">
            <span>{t("theme")}</span>
            <select name="app-theme" value={theme} onChange={(event) => onThemeChange(event.target.value as AppTheme)}>
              {appThemes.map(({ id, label }) => <option key={id} value={id}>{t(label)}</option>)}
            </select>
          </label>
        </div>

        <div className="settings-section">
          <div className="settings-section-title">
            <h3>{t("language")}</h3>
            <span>{t("chooseLanguage")}</span>
          </div>
          <label className="settings-field">
            <span>{t("interfaceLanguage")}</span>
            <select value={language} onChange={(event) => onLanguageChange(event.target.value as AppLanguage)}>
              <option value="zh">中文</option>
              <option value="en">English</option>
            </select>
          </label>
        </div>

        <div className="settings-section">
          <div className="settings-section-title">
            <h3>{t("dataDirectory")}</h3>
            <span>{t("dataDirectoryDescription")}</span>
          </div>
          <div className="settings-card">
            <div className="settings-card-heading">
              <strong>{t("currentLocation")}</strong>
              <span className={dataDirectory?.usingCustom ? "set" : ""}>{dataDirectory?.usingCustom ? t("usingCustomLocation") : t("usingDefaultLocation")}</span>
            </div>
            <div className="settings-path-box">{dataDirectory?.path || "-"}</div>
            <label className="settings-check-row">
              <input type="checkbox" checked={migrateData} onChange={(event) => setMigrateData(event.target.checked)} />
              <span>{t("migrateData")}</span>
            </label>
            <div className="settings-action-row">
              <span className="settings-inline-hint">{t("restartToApply")}</span>
              <button onClick={handleChangeDataDirectory} disabled={dataDirectoryBusy}>
                {dataDirectoryBusy ? t("updatingLocation") : t("chooseLocation")}
              </button>
            </div>
            {dataDirectoryMessage ? <span className="settings-message">{dataDirectoryMessage}</span> : null}
          </div>
        </div>

        <div className="settings-section">
          <div className="settings-section-title">
            <h3>{t("aiAssistant")}</h3>
            <span>{t("freeQuotaDescription")}</span>
          </div>
          <div className="settings-card">
            <div className="settings-card-heading">
              <strong>{t("freeQuota")}</strong>
              <span className={freeQuota ? "set" : ""}>
                {freeQuota
                  ? t("freeQuotaRemaining", { remaining: freeQuota.remaining, limit: freeQuota.limit })
                  : t("freeQuotaUnavailable")}
              </span>
            </div>
          </div>
        </div>

        <section className="settings-section" aria-labelledby="settings-about-heading">
          <div className="settings-section-title">
            <h3 id="settings-about-heading">{t("aboutMumi")}</h3>
          </div>
          <dl className="settings-about">
            <dt>{t("softwareName")}</dt>
            <dd>{aboutInfo.softwareName}</dd>
            <dt>{t("softwareVersion")}</dt>
            <dd>{appVersion}</dd>
            <dt>{t("developerName")}</dt>
            <dd>{aboutInfo.developerName}</dd>
            <dt>{t("copyrightHolder")}</dt>
            <dd>{aboutInfo.copyrightHolder}</dd>
          </dl>
        </section>
      </section>
    </div>
  );
}

function AiPanel({
  assistantDraft,
  history,
  settings,
  onDeleteHistory,
  onClearHistory,
  onChange,
  onRun,
  onSettingsChange
}: {
  assistantDraft: AssistantDraft | null;
  history: AssistantHistoryItem[];
  settings: AssistantSettings;
  onDeleteHistory: (id: string) => void;
  onClearHistory: () => void;
  onChange: (draft: AssistantDraft | null) => void;
  onRun: () => void;
  onSettingsChange: (settings: AssistantSettings) => void;
}) {
  const t = useUiText();
  const [expandedHistoryId, setExpandedHistoryId] = useState<string | null>(null);
  const historyList = (
    <AssistantHistoryList
      expandedId={expandedHistoryId}
      history={history}
      onClear={onClearHistory}
      onDelete={onDeleteHistory}
      onToggle={(id) => setExpandedHistoryId((current) => (current === id ? null : id))}
    />
  );

  if (!assistantDraft) {
    return (
      <div className="ai-panel">
        <div className="ai-panel-empty-message">
          <Bot size={24} />
          <p>{t("aiEmpty")}</p>
        </div>
        {historyList}
      </div>
    );
  }

  const setMode = (mode: AssistantDraft["mode"]) =>
    onChange({ ...assistantDraft, mode, status: "idle", result: "", error: "", provider: null, notice: "" });
  const runDisabled = assistantDraft.status === "loading" || (assistantDraft.mode === "ask" && !assistantDraft.question.trim());
  const isAskMode = assistantDraft.mode === "ask";
  const showAutoHint = !isAskMode && settings.providerMode === "auto";

  return (
    <div className="ai-panel">
      <div className="ai-source">
        <span>{t("sourcePage", { page: assistantDraft.page })}</span>
        <blockquote>{assistantDraft.text}</blockquote>
      </div>
      <div className="ai-mode-switch">
        <button className={assistantDraft.mode === "translate" ? "active" : ""} onClick={() => setMode("translate")}>
          {t("translate")}
        </button>
        <button className={assistantDraft.mode === "ask" ? "active" : ""} onClick={() => setMode("ask")}>
          {t("ask")}
        </button>
      </div>
      {assistantDraft.mode === "ask" && (
        <textarea
          className="ai-question-input"
          placeholder={t("questionPlaceholder")}
          value={assistantDraft.question}
          onChange={(event) => onChange({
            ...assistantDraft, question: event.target.value, status: "idle", result: "", error: "", provider: null, notice: ""
          })}
        />
      )}
      {!isAskMode && (
        <section className="ai-settings">
          <label>
            <span>{t("mode")}</span>
            <select
              value={settings.providerMode}
              onChange={(event) => onSettingsChange({ ...settings, providerMode: event.target.value as AssistantSettings["providerMode"] })}
            >
              <option value="auto">{t("automatic")}</option>
              <option value="cloud">{t("cloud")}</option>
              <option value="local">{t("local")}</option>
            </select>
          </label>
        </section>
      )}
      <button className="ai-run-button" disabled={runDisabled} onClick={onRun}>
        {assistantDraft.status === "loading" ? t("processing") : assistantDraft.mode === "translate" ? t("translate") : t("ask")}
      </button>
      <div className={"ai-result-placeholder " + assistantDraft.status}>
        <strong>
          {assistantDraft.mode === "translate" ? t("translationResult") : t("answer")}
          {assistantDraft.provider ? " / " + (assistantDraft.provider === "cloud" ? t("cloud") : t("local")) : ""}
        </strong>
        {assistantDraft.notice ? <p className="ai-notice">{assistantDraft.notice}</p> : null}
        {assistantDraft.status === "error" ? (
          <p>{assistantDraft.error}</p>
        ) : assistantDraft.result ? (
          <pre>{assistantDraft.result}</pre>
        ) : showAutoHint ? <p>{t("autoModelHint")}</p> : null}
      </div>
      {historyList}
    </div>
  );
}

function assistantHistorySourceLabel(item: AssistantHistoryItem, t: (key: string, params?: TranslationParams) => string) {
  if (item.source === "local") return t("localSource");
  if (item.source !== "personal") return t("freeQuotaSource");
  const provider = item.cloudProvider && cloudProviderPresets[item.cloudProvider]?.label;
  return provider ? `${provider} / ${t("ownApi")}` : t("ownApi");
}

function assistantHistoryTime(item: AssistantHistoryItem, language: AppLanguage) {
  return new Intl.DateTimeFormat(language === "en" ? "en-US" : "zh-CN", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  }).format(new Date(item.createdAt));
}

function AssistantHistoryList({
  expandedId,
  history,
  onClear,
  onDelete,
  onToggle
}: {
  expandedId: string | null;
  history: AssistantHistoryItem[];
  onClear: () => void;
  onDelete: (id: string) => void;
  onToggle: (id: string) => void;
}) {
  const t = useUiText();
  const language = useContext(AppLanguageContext);

  return (
    <section className="ai-history">
      <div className="ai-history-header">
        <strong>{t("recentQueries")}</strong>
        <button disabled={history.length === 0} onClick={onClear}>
          {t("clearHistory")}
        </button>
      </div>
      {history.length === 0 ? (
        <p className="ai-history-empty">{t("noRecentQueries")}</p>
      ) : (
        <div className="ai-history-list">
          {history.map((item) => {
            const expanded = expandedId === item.id;
            return (
              <article className={`ai-history-card ${expanded ? "expanded" : ""}`} key={item.id}>
                <button className="ai-history-summary" onClick={() => onToggle(item.id)}>
                  <span>
                    {item.mode === "translate" ? t("translate") : t("ask")} · {t("page", { page: item.page })}
                  </span>
                  <small>{assistantHistorySourceLabel(item, t)} · {assistantHistoryTime(item, language)}</small>
                  <p>{item.text}</p>
                </button>
                {expanded && (
                  <div className="ai-history-detail">
                    {item.question && (
                      <div>
                        <strong>{t("askedQuestion")}</strong>
                        <p>{item.question}</p>
                      </div>
                    )}
                    <div>
                      <strong>{item.mode === "translate" ? t("translationResult") : t("answer")}</strong>
                      <pre>{item.result}</pre>
                    </div>
                    <div className="ai-history-actions">
                      <button onClick={() => onToggle(item.id)}>{t("collapseHistory")}</button>
                      <button className="ai-history-delete" onClick={() => onDelete(item.id)}>
                        {t("deleteHistory")}
                      </button>
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}

function ThumbnailPanel({
  activePages,
  pdf,
  pageCount,
  onGoToPage
}: {
  activePages: number[];
  pdf: PdfDocument | null;
  pageCount: number;
  onGoToPage: (page: number) => void;
}) {
  const t = useUiText();
  if (!pdf || pageCount === 0) {
    return <p className="muted">{t("thumbnailEmpty")}</p>;
  }

  return (
    <div className="thumbnail-list">
      {Array.from({ length: pageCount }, (_, index) => index + 1).map((pageNumber) => (
        <button
          className={`thumbnail-item ${activePages.includes(pageNumber) ? "active" : ""}`}
          key={pageNumber}
          onClick={() => onGoToPage(pageNumber)}
        >
          <PdfThumbnail pdf={pdf} pageNumber={pageNumber} />
          <span>{t("page", { page: pageNumber })}</span>
        </button>
      ))}
    </div>
  );
}

function PdfThumbnail({ pdf, pageNumber }: { pdf: PdfDocument; pageNumber: number }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!canvasRef.current) return;

    let isCancelled = false;
    let renderTask: pdfjsLib.RenderTask | null = null;

    pdf.getPage(pageNumber).then((page) => {
      if (isCancelled || !canvasRef.current) return;

      const baseViewport = page.getViewport({ scale: 1 });
      const scale = 118 / baseViewport.width;
      const viewport = page.getViewport({ scale });
      const canvas = canvasRef.current;
      const context = canvas.getContext("2d");
      if (!context) return;

      const pixelRatio = window.devicePixelRatio || 1;
      canvas.width = Math.floor(viewport.width * pixelRatio);
      canvas.height = Math.floor(viewport.height * pixelRatio);
      canvas.style.width = `${viewport.width}px`;
      canvas.style.height = `${viewport.height}px`;
      context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);

      renderTask = page.render({ canvasContext: context, viewport });
      renderTask.promise.catch(() => undefined);
    });

    return () => {
      isCancelled = true;
      renderTask?.cancel();
    };
  }, [pageNumber, pdf]);

  return <canvas ref={canvasRef} />;
}

function SearchPanel({
  isIndexing,
  query,
  results,
  onGoToPage,
  onQueryChange
}: {
  isIndexing: boolean;
  query: string;
  results: SearchResult[];
  onGoToPage: (page: number) => void;
  onQueryChange: (query: string) => void;
}) {
  const t = useUiText();
  return (
    <div className="search-panel">
      <input
        placeholder={t("searchText")}
        value={query}
        onChange={(event) => onQueryChange(event.target.value)}
      />
      <div className="search-status">
        {isIndexing ? t("indexing") : query.trim() ? t("searchResults", { count: results.length }) : t("searchPrompt")}
      </div>
      <div className="search-results">
        {results.map((result, index) => (
          <button key={`${result.page}-${index}`} onClick={() => onGoToPage(result.page)}>
            <strong>{t("page", { page: result.page })}</strong>
            <span>{result.snippet}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function AddSheetButton({
  addMenuOpen,
  visiblePages,
  onAdd,
  onChoosePage
}: {
  addMenuOpen: boolean;
  visiblePages: number[];
  onAdd: () => void;
  onChoosePage: (page: number) => void;
}) {
  const t = useUiText();
  return (
    <div className="sheet-add-menu">
      <button title={t("addNoteSheet")} onClick={onAdd}>
        {t("add")}
      </button>
      {addMenuOpen && visiblePages.length > 1 && (
        <div className="sheet-add-popover">
          {visiblePages.map((page) => (
            <button key={page} onClick={() => onChoosePage(page)}>
              {t("page", { page })}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function renderRichNote(content: string) {
  const blocks: ReactNode[] = [];
  const lines = content.split("\n");
  let index = 0;

  while (index < lines.length) {
    const line = lines[index];

    if (line.startsWith("```")) {
      const language = line.slice(3).trim();
      const code: string[] = [];
      index += 1;
      while (index < lines.length && !lines[index].startsWith("```")) {
        code.push(lines[index]);
        index += 1;
      }
      blocks.push(
        <pre className="note-code" key={`code-${index}`}>
          {language && <span>{language}</span>}
          <code>{code.join("\n")}</code>
        </pre>
      );
    } else if (line.trim() === "$$") {
      const formula: string[] = [];
      index += 1;
      while (index < lines.length && lines[index].trim() !== "$$") {
        formula.push(lines[index]);
        index += 1;
      }
      blocks.push(
        <div className="note-formula" key={`formula-${index}`}>
          {formula.join("\n")}
        </div>
      );
    } else if (line.startsWith("## ")) {
      blocks.push(<h3 key={`h-${index}`}>{line.slice(3)}</h3>);
    } else if (line.trim()) {
      blocks.push(<p key={`p-${index}`}>{renderInlineMath(line)}</p>);
    } else {
      blocks.push(<br key={`br-${index}`} />);
    }

    index += 1;
  }

  return blocks;
}

function renderInlineMath(line: string) {
  const parts = line.split(/(\$[^$]+\$)/g);
  return parts.map((part, index) => {
    if (part.startsWith("$") && part.endsWith("$")) {
      return (
        <span className="inline-formula" key={`${part}-${index}`}>
          {part.slice(1, -1)}
        </span>
      );
    }
    return part;
  });
}

function bubbleStyle(annotation: PaperAnnotation | undefined, pageSize: { width: number; height: number }) {
  if (!annotation) return { display: "none" };

  const rect = rectToStyle(annotationAnchorRect(annotation, "end"), pageSize);
  return {
    left: Math.min(Number(rect.left) + Number(rect.width) + 6, pageSize.width - 34),
    top: Math.min(Number(rect.top) + Number(rect.height) + 6, pageSize.height - 34)
  };
}

function popoverStyle(annotation: PaperAnnotation | undefined, pageSize: { width: number; height: number }) {
  if (!annotation) return { display: "none" };

  const rect = rectToStyle(annotationAnchorRect(annotation, "start"), pageSize);
  return {
    left: Math.min(Number(rect.left) + Number(rect.width) + 8, pageSize.width - 150),
    top: Math.max(Number(rect.top) - 8, 8)
  };
}

function noteBadgeStyle(pageSize: { width: number; height: number }) {
  const scale = Math.min(Math.max(pageSize.width / 720, 0.65), 1);
  const size = 14 * scale;

  return {
    minWidth: size,
    height: size,
    top: -7 * scale,
    right: -7 * scale,
    fontSize: 9 * scale
  } as CSSProperties;
}

function rectToStyle(rect: AnnotationRect, pageSize: { width: number; height: number }) {
  return {
    left: rect.x * pageSize.width,
    top: rect.y * pageSize.height,
    width: rect.width * pageSize.width,
    height: rect.height * pageSize.height
  };
}

function annotationRects(annotation: PaperAnnotation) {
  return annotation.rects?.length ? annotation.rects : [annotation.rect];
}

function resolveTextHighlight(
  annotation: PaperAnnotation,
  textModel: TextPageModel | null,
  pageSize: { width: number; height: number }
) {
  if (annotation.style !== "highlight" || annotation.kind !== "text") return annotation;

  let overlayRects = annotation.textSelectionRects;
  if (!overlayRects?.length) {
    const range = annotation.textRange;
    if (!textModel || !range?.text) return annotation;
    const selection = buildTextSelectionGeometry(textModel, range.start, range.end, pageSize);
    if (selection?.text !== range.text) return annotation;

    // Older annotations may have offsets from a different text extraction or page rotation.
    const savedRects = annotationRects(annotation);
    const overlaps = (left: AnnotationRect, right: AnnotationRect) => (
      Math.min(left.x + left.width, right.x + right.width) - Math.max(left.x, right.x) >= Math.min(left.width, right.width) / 2 &&
      Math.min(left.y + left.height, right.y + right.height) - Math.max(left.y, right.y) >= Math.min(left.height, right.height) / 2
    );
    if (
      !savedRects.every((saved) => selection.overlayRects.some((rect) => overlaps(saved, rect))) ||
      !selection.overlayRects.every((rect) => savedRects.some((saved) => overlaps(saved, rect)))
    ) return annotation;
    overlayRects = selection.overlayRects;
  }

  const rects = textSelectionAnnotationRects(overlayRects, pageSize);
  return { ...annotation, rect: boundingAnnotationRect(rects), rects };
}

function annotationAnchorRect(annotation: PaperAnnotation, edge: "start" | "end") {
  const rects = annotationRects(annotation);
  return edge === "end" ? rects[rects.length - 1] : rects[0];
}

function textSelectionStyles(rects: TextSelectionOverlayRect[], pageSize: { width: number; height: number }) {
  const styles = rects.map((rect, index) => ({ ...rect, ...rectToStyle(rect, pageSize), index }));
  const exactStyles = styles.filter((rect) => rect.formula || rect.vertical);
  const alignedStyles = styles.flatMap(({ lineLimits, left, top, width, height, index }) => {
    if (!lineLimits) return [];
    const center = top + height / 2;
    const minTop = lineLimits.top === undefined ? 0 : Math.max(0, lineLimits.top * pageSize.height + 1);
    const maxBottom = lineLimits.bottom === undefined ? pageSize.height : Math.min(pageSize.height, lineLimits.bottom * pageSize.height - 1);
    const halfHeight = Math.max(0, Math.min(Math.max(height * 1.1, 14) / 2, center - minTop, maxBottom - center));
    return [{ left, top: center - halfHeight, width, height: halfHeight * 2, index }];
  });
  const boxes = styles.filter((rect) => !rect.formula && !rect.vertical && !rect.lineLimits)
    .map((box) => ({ ...box, center: box.top + box.height / 2 }))
    .sort((left, right) => left.center - right.center);
  const rows: Array<{ top: number; bottom: number; center: number; spans: Array<{ left: number; width: number; index: number }> }> = [];
  for (const { left, top, width, height, center, punctuation, index } of boxes) {
    const bottom = top + height;
    const row = rows[rows.length - 1];
    if (row) {
      const rowHeight = row.bottom - row.top;
      const overlap = Math.min(row.bottom, bottom) - Math.max(row.top, top);
      const shortHeight = Math.min(rowHeight, height);
      const horizontalGaps = row.spans.map((span) => Math.max(span.left - left - width, left - span.left - span.width));
      // A comma can be split off near the baseline, even inside the row's horizontal bounds.
      const punctuationSpan = punctuation && overlap > 0
        ? row.spans[horizontalGaps.findIndex((gap) => gap <= rowHeight / 3)]
        : undefined;
      if (punctuationSpan || (overlap >= shortHeight / 2 && horizontalGaps.every((gap) => gap >= 0))) {
        row.top = Math.min(row.top, top);
        row.bottom = Math.max(row.bottom, bottom);
        row.center = (row.top + row.bottom) / 2;
        if (punctuationSpan) {
          const right = Math.max(punctuationSpan.left + punctuationSpan.width, left + width);
          punctuationSpan.left = Math.min(punctuationSpan.left, left);
          punctuationSpan.width = right - punctuationSpan.left;
        } else {
          row.spans.push({ left, width, index });
        }
        continue;
      }
    }
    rows.push({ top, bottom, center, spans: [{ left, width, index }] });
  }

  const separators = rows.slice(1).map((lower, index) => {
    const upper = rows[index];
    const middle = upper.bottom <= lower.top ? (upper.bottom + lower.top) / 2 : (upper.center + lower.center) / 2;
    const halfGap = Math.min(1, (lower.center - upper.center) / 4);
    return { upperBottom: middle - halfGap, lowerTop: middle + halfGap };
  });

  const lineStyles = rows.flatMap((row, index) => {
    const halfHeight = Math.max((row.bottom - row.top) * 1.1, 14) / 2;
    const top = Math.max(0, separators[index - 1]?.lowerTop ?? 0, row.center - halfHeight);
    const bottom = Math.min(pageSize.height, separators[index]?.upperBottom ?? pageSize.height, row.center + halfHeight);
    return row.spans.map((span) => ({ ...span, top, height: Math.max(0, bottom - top) }));
  });
  return [...alignedStyles, ...lineStyles, ...exactStyles]
    .sort((left, right) => left.index - right.index)
    .map(({ left, top, width, height }) => ({ left, top, width, height }));
}

function textSelectionAnnotationRects(rects: TextSelectionOverlayRect[], pageSize: { width: number; height: number }): AnnotationRect[] {
  return textSelectionStyles(rects, pageSize).map(({ left, top, width, height }) => ({
    x: left / pageSize.width,
    y: top / pageSize.height,
    width: width / pageSize.width,
    height: height / pageSize.height
  }));
}

function highlightDisplayColor(color: string) {
  const colorMap: Record<string, string> = {
    "#f8d85a": "#f8d85a",
    "#9be7c0": "#9be7c0",
    "#8ec5ff": "#8ec5ff",
    "#ffb1c8": "#ffb1c8",
    "#c8b6ff": "#c8b6ff"
  };
  return colorMap[color] ?? color;
}

function markStyleForRect(rect: AnnotationRect, color: string, pageSize: { width: number; height: number }) {
  return {
    ...rectToStyle(rect, pageSize),
    "--mark-color": color,
    "--highlight-fill": colorWithOpacity(highlightDisplayColor(color), "d1"),
    "--mark-draft-fill": colorWithOpacity(color, "7a"),
    "--mark-box-fill": colorWithOpacity(color, "24")
  } as CSSProperties;
}

function colorWithOpacity(color: string, alpha: string) {
  return /^#[\da-f]{6}$/i.test(color) ? color + alpha : color;
}

function markStyle(annotation: PaperAnnotation, pageSize: { width: number; height: number }, orderIndex?: number) {
  return {
    ...markStyleForRect(annotation.rect, annotation.color, pageSize),
    ...(orderIndex === undefined ? {} : { zIndex: 20 + orderIndex })
  } as CSSProperties;
}

function getAnnotationClickOrder(annotations: PaperAnnotation[]) {
  return [...annotations].sort((left, right) => {
    const rightArea = annotationClickArea(right);
    const leftArea = annotationClickArea(left);
    if (rightArea !== leftArea) return rightArea - leftArea;
    const rightSegments = annotationRects(right).length;
    const leftSegments = annotationRects(left).length;
    if (rightSegments !== leftSegments) return rightSegments - leftSegments;
    return new Date(left.createdAt).getTime() - new Date(right.createdAt).getTime();
  });
}

function annotationClickArea(annotation: PaperAnnotation) {
  return annotationRects(annotation).reduce((area, rect) => area + Math.max(0, rect.width) * Math.max(0, rect.height), 0);
}

function segmentStyleForRect(
  boundsRect: AnnotationRect,
  color: string,
  rect: AnnotationRect,
  pageSize: { width: number; height: number }
) {
  const bounds = rectToStyle(boundsRect, pageSize);
  const segment = rectToStyle(rect, pageSize);
  return {
    left: Number(segment.left) - Number(bounds.left),
    top: Number(segment.top) - Number(bounds.top),
    width: Number(segment.width),
    height: Number(segment.height),
    "--mark-color": color,
    "--highlight-fill": colorWithOpacity(highlightDisplayColor(color), "d1")
  } as CSSProperties;
}

function segmentStyle(annotation: PaperAnnotation, rect: AnnotationRect, pageSize: { width: number; height: number }) {
  return segmentStyleForRect(annotation.rect, annotation.color, rect, pageSize);
}















