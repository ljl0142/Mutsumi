import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from "react";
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
  RotateCw,
  Search,
  Settings2,
  SlidersHorizontal,
  Trash2,
  Underline,
  X,
  ZoomIn,
  ZoomOut
} from "lucide-react";
import appIconUrl from "../build/icon.png";
import { pdfjsLib } from "./pdfWorker";
import { appBridge, defaultAssistantSettings, getPaperKey, storage } from "./storage";
import type {
  AnnotationKind,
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
  TextAnnotationRange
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
  page: number;
  position: { left: number; top: number };
  rects?: AnnotationRect[];
  range?: TextAnnotationRange;
};

type AnnotationGeometry = {
  rect: AnnotationRect;
  rects?: AnnotationRect[];
};

type AppTheme = "default";
type AppLanguage = "zh" | "en";
type FreeQuota = { month: string; used: number; limit: number; remaining: number };

const appLanguageStorageKey = "mutsumi:app-language";

function loadAppLanguage(): AppLanguage {
  const saved = window.localStorage.getItem(appLanguageStorageKey);
  return saved === "en" ? "en" : "zh";
}

type TranslationParams = Record<string, string | number>;

const englishTranslations: Record<string, string> = {
  localWorkspace: "Local PDF reading workspace",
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
  localPreferences: "Local preferences and model configuration",
  closeSettings: "Close settings",
  theme: "Theme",
  defaultThemeOnly: "Only the default theme is currently available",
  defaultTheme: "Default",
  language: "Language",
  chooseLanguage: "Choose the interface language",
  interfaceLanguage: "Interface language",
  api: "API",
  apiDescription: "Used for cloud translation and questions",
  freeQuota: "Mutsumi free quota",
  freeQuotaRemaining: "{remaining} of {limit} requests remaining this month",
  freeQuotaUnavailable: "Free quota is currently unavailable",
  defaultFreeModel: "Qwen is used by default",
  dataDirectory: "Data directory",
  dataDirectoryDescription: "Choose where Mutsumi stores notes, settings, models, and cache",
  currentLocation: "Current location",
  usingDefaultLocation: "Default location",
  usingCustomLocation: "Custom location",
  chooseLocation: "Choose location",
  migrateData: "Migrate existing data",
  restartToApply: "Mutsumi will restart to apply the new location",
  updatingLocation: "Updating...",
  dataDirectorySaved: "Data location updated. Restarting Mutsumi...",
  dataDirectoryUnavailable: "This build cannot change the data directory yet.",
  selectDirectoryFailed: "Could not change the data directory.",
  nestedDataDirectoryError: "Please choose a folder outside the current data directory.",
  configured: "Configured",
  notConfigured: "Not configured",
  apiKeyPlaceholder: "Enter {provider} API key",
  clear: "Clear",
  aiEmpty: "Select text and click Translate or Ask to show its context here.",
  sourcePage: "Source: page {page}",
  questionPlaceholder: "Enter your question",
  mode: "Mode",
  automatic: "Auto",
  cloud: "Cloud",
  local: "Local",
  model: "Model",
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
  autoModelHint: "Auto mode prioritizes {provider}; if unavailable, local translation is used.",
  askModelHint: "Questions use {provider}.",
  freeModelHint: "Mutsumi's free quota uses Qwen. Add a {provider} API key in Settings to use your own model.",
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
  cloudUnavailable: "No cloud model channel is available in this environment.",
  genericFailure: "Processing failed.",
  freeQuotaExhausted: "Your Mutsumi free quota has been used up for this month. Add your own API key or wait for the quota to reset.",
  freeServiceUnavailable: "The Mutsumi free model is currently unavailable. You can add your own API key in Settings.",
  noteSheetTitle: "Page {page} note sheet {index}"
};

const chineseTranslations: Record<string, string> = {
  localWorkspace: "本地 PDF 阅读工作台", settings: "设置", openPdf: "打开 PDF", exportPdf: "导出 PDF",
  previousPage: "上一页", pageNumber: "页码", nextPage: "下一页", zoomOut: "缩小", zoomIn: "放大", rotate: "旋转",
  viewMode: "显示方式", pages: "页数", singlePage: "单页", doublePage: "双页", navigation: "方式", paged: "翻页", scroll: "滚动",
  annotationToolbar: "标注工具栏", annotationColor: "标注颜色 {color}", highlight: "高亮", underline: "下划线", select: "选择",
  toggleToolsPanel: "切换功能栏", thumbnails: "缩略图", searchDocument: "文内搜索", translateAndAsk: "翻译与提问",
  toggleNotesPanel: "切换注释栏", page: "第 {page} 页", pageNotes: "第 {page} 页注释", itemCount: "{count} 条",
  noteHint: "标注后点击右下角小图标，在这里新建注释。", deleteNote: "删除注释",
  notePlaceholder: "像写在纸页旁边一样记录你的理解、疑问或推导", openPdfHeading: "打开一篇 PDF 开始阅读",
  openPdfDescription: "支持拖拽到窗口，也可以从本地选择文件。文件只在本地处理。", choosePdf: "选择 PDF", loading: "正在加载...",
  linkedNote: "对应右侧第 {index} 条注释", annotationWithoutNote: "未添加注释的标注", addNote: "添加注释",
  addOrOpenNote: "添加或打开注释", note: "注释", deleteAnnotation: "删除标注", delete: "删除", changeColor: "更改颜色",
  openNoteSheet: "打开笔记纸", manageNoteSheets: "管理笔记纸", currentPageSheets: "当前页笔记纸", allNoteSheets: "全部笔记纸",
  noteSheetManager: "笔记纸管理", noteSheetManagerDescription: "查看和编辑当前文档中的所有笔记纸", noteSheetDetail: "笔记纸详情",
  noNoteSheets: "还没有笔记纸", jumpToNoteSheet: "跳转到页面", noteSheetUpdated: "更新于 {time}", collapseNoteSheet: "收起笔记纸",
  emptyNoteSheet: "还没有笔记纸。点击添加，记录推导、代码或公式。", resizeNoteSheet: "拖拽调整笔记纸高度",
  deleteNoteSheet: "删除笔记纸", copy: "复制", translate: "翻译", ask: "提问", localPreferences: "本机偏好与模型配置",
  closeSettings: "关闭设置", theme: "主题", defaultThemeOnly: "当前仅支持默认主题", defaultTheme: "默认", language: "语言",
  chooseLanguage: "选择界面语言", interfaceLanguage: "界面语言", api: "API", apiDescription: "用于云端翻译和提问",
  freeQuota: "Mutsumi 免费额度", freeQuotaRemaining: "本月剩余 {remaining} / {limit} 次", freeQuotaUnavailable: "免费额度暂时不可用",
  defaultFreeModel: "默认使用 Qwen",
  dataDirectory: "数据目录",
  dataDirectoryDescription: "选择 Mutsumi 保存注释、设置、模型和缓存的位置",
  currentLocation: "当前位置",
  usingDefaultLocation: "默认位置",
  usingCustomLocation: "自定义位置",
  chooseLocation: "选择位置",
  migrateData: "迁移现有数据",
  restartToApply: "更改后 Mutsumi 会自动重启生效",
  updatingLocation: "正在更新...",
  dataDirectorySaved: "数据目录已更新，Mutsumi 正在重启...",
  dataDirectoryUnavailable: "当前版本暂不支持修改数据目录。",
  selectDirectoryFailed: "修改数据目录失败。",
  nestedDataDirectoryError: "请选择当前数据目录之外的文件夹。",
  configured: "已设置", notConfigured: "未设置", apiKeyPlaceholder: "输入 {provider} API key", clear: "清除",
  aiEmpty: "选中文本后点击翻译或提问，这里会显示上下文。", sourcePage: "来源：第 {page} 页",
  questionPlaceholder: "输入你想追问的问题", mode: "模式", automatic: "自动", cloud: "云端", local: "本地", model: "模型",
  processing: "处理中...", translationResult: "翻译结果", answer: "回答",
  recentQueries: "最近查询", noRecentQueries: "还没有查询记录", collapseHistory: "收起", clearHistory: "清空", deleteHistory: "删除",
  ownApi: "自有 API", freeQuotaSource: "免费额度", localSource: "本地", askedQuestion: "问题",
  autoModelHint: "自动模式会优先使用 {provider}；模型不可用时尝试本地翻译。", askModelHint: "提问会使用 {provider}。",
  freeModelHint: "免费额度默认使用 Qwen；在设置中填写 {provider} API key 后可使用自己的模型。",
  thumbnailEmpty: "打开 PDF 后显示页面缩略图。", searchText: "搜索文本", indexing: "正在建立搜索索引...",
  searchResults: "{count} 个结果", searchPrompt: "输入关键词开始搜索", addNoteSheet: "添加笔记纸", add: "添加",
  selectPdfError: "请选择 PDF 文件。", loadPdfError: "PDF 加载失败，请换一个文件试试。", enterQuestionError: "请先输入问题。",
  localModelNotice: "首次加载本地模型会稍慢。", cloudQuestionRequired: "提问需要选择可用的云端模型。",
  localTranslationUnavailable: "当前环境没有可用的本地翻译能力。", cloudUnavailable: "当前环境没有可用的云端模型通道。",
  genericFailure: "处理失败。", freeQuotaExhausted: "本月免费额度已用完。你可以填写自己的 API key，或等待额度重置。",
  freeServiceUnavailable: "免费模型暂时不可用。你可以在设置中填写自己的 API key。", noteSheetTitle: "第 {page} 页笔记纸 {index}"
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
  if (!window.pdfReadingStorage) {
    return {
      scale: 1,
      width: window.innerWidth,
      height: window.innerHeight
    };
  }

  const widthRatio = window.innerWidth / desktopReferenceSize.width;
  const heightRatio = window.innerHeight / desktopReferenceSize.height;
  const scale = Math.min(1, Math.max(0.68, Math.min(widthRatio, heightRatio)));
  return {
    scale,
    width: window.innerWidth / scale,
    height: window.innerHeight / scale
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
  const missingKeyCode = message.match(/^ASSISTANT_API_KEY_MISSING:(.+)$/u);
  if (missingKeyCode) {
    return language === "en"
      ? `${missingKeyCode[1]} is unavailable. Add its API key in Settings.`
      : `${missingKeyCode[1]} 模型不可用：请先在设置中填写 API key。`;
  }
  if (message === "ASSISTANT_UNKNOWN_PROVIDER") {
    return language === "en" ? "Unknown cloud model." : "未知云端模型。";
  }
  if (message === "ASSISTANT_EMPTY_RESPONSE") {
    return language === "en" ? "The cloud model returned an empty response." : "云端模型返回了空内容。";
  }
  if (message === "FREE_QUOTA_EXHAUSTED") return translate(language, "freeQuotaExhausted");
  if (["FREE_SERVICE_NOT_CONFIGURED", "FREE_SERVICE_MODEL_UNAVAILABLE", "FREE_SERVICE_FAILED"].includes(message)) {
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
  const missingKey = message.match(/^(.+?) 模型不可用：请先在设置中填写 API key。$/u);
  if (missingKey) return `${missingKey[1]} is unavailable. Add its API key in Settings.`;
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

async function runLocalTranslation(text: string, sourceLanguage: string, targetLanguage: string) {
  if (window.pdfReadingTranslator) {
    return window.pdfReadingTranslator.translate({ text, sourceLanguage, targetLanguage });
  }

  const translatorApi = getBrowserTranslator();
  if (!translatorApi?.create) {
    throw new Error("当前环境没有可用的本地翻译能力。");
  }

  const translator = await translatorApi.create({ sourceLanguage, targetLanguage });
  try {
    return await translator.translate(text);
  } finally {
    translator.destroy?.();
  }
}

async function runCloudAssistant(draft: AssistantDraft, settings: AssistantSettings) {
  if (!window.pdfReadingAssistant) throw new Error("当前环境没有可用的云端模型通道。");
  return window.pdfReadingAssistant.run({
    mode: draft.mode,
    provider: settings.cloudProvider,
    text: draft.text,
    page: draft.page,
    question: draft.question,
    targetLanguage: settings.targetLanguage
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

function buildTextPageModel(
  textContent: { items: Array<unknown>; styles?: Record<string, { fontFamily?: string }> },
  viewport: pdfjsLib.PageViewport
): TextPageModel {
  const runBuckets = new Map<number, Array<Omit<TextRun, "start" | "end" | "line">>>();

  textContent.items.forEach((item, itemIndex) => {
    if (!isTextItem(item)) return;
    const rawText = item.str;
    const text = rawText.trim();
    if (!text) return;
    const tx = pdfjsLib.Util.transform(viewport.transform, item.transform);
    const rawLeft = tx[4];
    const top = tx[5];
    const rawWidth = Math.abs(item.width * viewport.scale);
    const height = Math.max(Math.abs(item.height * viewport.scale), Math.hypot(tx[2], tx[3]), 8 * viewport.scale);
    const fontFamily = textContent.styles?.[item.fontName ?? ""]?.fontFamily ?? "serif";
    const fontSize = Math.max(Math.hypot(tx[2], tx[3]), Math.abs(item.height * viewport.scale), 8 * viewport.scale);
    const metrics = trimTextItemGeometry(rawText, rawLeft, rawWidth, fontSize, fontFamily);
    const left = metrics.left;
    const width = metrics.width;
    const lineStep = Math.max(4, height * 0.35);
    const key = Math.round(top / lineStep) * lineStep;
    const bucket = runBuckets.get(key) ?? [];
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
    runBuckets.set(key, bucket);
  });

  let fullText = "";
  const chars: TextCharBox[] = [];
  const runs: TextRun[] = [];
  const lines = Array.from(runBuckets.entries())
    .sort(([topA], [topB]) => topA - topB)
    .map(([, items], lineIndex) => {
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
        const indexedChars = run.chars.map((char) => ({
          ...char,
          index: start + char.offset,
          line: lineIndex
        }));
        indexedChars.forEach((char) => chars.push(char));
        fullText += run.text;
        runs.push({
          ...run,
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
        line: lineIndex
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

function alignTextModelYToReference(candidate: TextPageModel, reference: TextPageModel): TextPageModel {
  const lineDeltas = new Map<number, number>();

  candidate.lines.forEach((candidateLine, index) => {
    const referenceLine = findReferenceLineForAlignment(candidateLine, reference.lines, index);
    if (!referenceLine) return;
    const candidateCenter = (candidateLine.top + candidateLine.bottom) / 2;
    const referenceCenter = (referenceLine.top + referenceLine.bottom) / 2;
    lineDeltas.set(candidateLine.line, referenceCenter - candidateCenter);
  });

  if (!lineDeltas.size) return candidate;

  const lines = candidate.lines.map((line) => {
    const delta = lineDeltas.get(line.line) ?? 0;
    return {
      ...line,
      top: line.top + delta,
      bottom: line.bottom + delta
    };
  });
  const chars = candidate.chars.map((char) => ({
    ...char,
    y: char.y + (lineDeltas.get(char.line) ?? 0)
  }));
  const runs = candidate.runs.map((run) => {
    const delta = lineDeltas.get(run.line) ?? 0;
    return {
      ...run,
      top: run.top + delta,
      bottom: run.bottom + delta,
      chars: run.chars.map((char) => ({
        ...char,
        y: char.y + delta
      }))
    };
  });

  return {
    ...candidate,
    chars,
    lines,
    runs,
    words: buildTextWords(candidate.text, chars)
  };
}

function findReferenceLineForAlignment(candidateLine: TextLine, referenceLines: TextLine[], index: number) {
  const normalized = normalizeTextLineForAlignment(candidateLine.text);
  if (normalized.length >= 12) {
    const exact = referenceLines.find((line) => normalizeTextLineForAlignment(line.text) === normalized);
    if (exact) return exact;
  }

  return referenceLines[index] ?? null;
}

function normalizeTextLineForAlignment(text: string) {
  return text.replace(/\u0002/g, "").replace(/\s+/g, " ").trim().toLowerCase();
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
  affinity: "normal" | "start" | "forwardEnd" | "backwardEnd" = "normal"
) {
  if (!model?.chars.length) return null;
  if (model.source === "pdfium") return hitTestPdfiumTextChar(model, point, affinity);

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
  affinity: "normal" | "start" | "forwardEnd" | "backwardEnd"
) {
  const line = pickPdfiumTextLineAtPoint(model, point);
  if (!line) return null;

  const chars = model.chars
    .filter((char) => char.line === line.line && char.char.trim() && char.width > 0)
    .sort((left, right) => left.x - right.x || left.index - right.index);
  if (!chars.length) return null;

  const first = chars[0];
  const last = chars[chars.length - 1];
  if (point.x <= first.x) return first.index;
  if (point.x >= last.x + last.width) return last.index + 1;

  const hit = chars.find((char) => point.x >= char.x && point.x <= char.x + char.width);
  if (hit) {
    const ratio = hit.width > 0 ? (point.x - hit.x) / hit.width : 0;
    if (affinity === "start") return ratio > 0.5 ? hit.index + 1 : hit.index;
    if (affinity === "backwardEnd") return ratio > 0.5 ? hit.index + 1 : hit.index;
    return ratio >= 0.5 ? hit.index + 1 : hit.index;
  }

  for (let index = 0; index < chars.length - 1; index += 1) {
    const current = chars[index];
    const next = chars[index + 1];
    if (point.x > current.x + current.width && point.x < next.x) {
      const middle = (current.x + current.width + next.x) / 2;
      return point.x < middle ? current.index + 1 : next.index;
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

function pickPdfiumTextLineAtPoint(model: TextPageModel, point: { x: number; y: number }) {
  const lineStats = model.lines
    .map((line) => {
      const chars = model.chars.filter((char) => char.line === line.line && char.char.trim() && char.width > 0 && char.height > 0);
      if (!chars.length) return null;
      const centers = chars.map((char) => char.y + char.height / 2).sort((left, right) => left - right);
      return {
        line,
        center: median(centers),
        top: Math.min(...chars.map((char) => char.y)),
        bottom: Math.max(...chars.map((char) => char.y + char.height)),
        left: Math.min(...chars.map((char) => char.x)),
        right: Math.max(...chars.map((char) => char.x + char.width))
      };
    })
    .filter((item): item is NonNullable<typeof item> => Boolean(item))
    .sort((left, right) => left.center - right.center);

  if (!lineStats.length) return null;

  const charWidths = model.chars
    .filter((char) => char.char.trim() && char.width > 0)
    .map((char) => char.width);
  const xSlop = Math.max(6, median(charWidths) * 1.5);
  const xCandidates = lineStats.filter((line) => point.x >= line.left - xSlop && point.x <= line.right + xSlop);
  const candidates = xCandidates.length ? xCandidates : lineStats;

  return candidates
    .map((line) => {
      const insideY = point.y >= line.top && point.y <= line.bottom;
      return {
        line: line.line,
        distance: insideY ? 0 : Math.abs(point.y - line.center)
      };
    })
    .sort((left, right) => left.distance - right.distance || left.line.line - right.line.line)[0]?.line ?? null;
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

  const selectedChars = model.chars.filter((char) => char.index >= start && char.index < end);
  const visibleSelectedChars = selectedChars.filter((char) => char.char.trim());
  if (!visibleSelectedChars.length) return null;
  const rectSource = visibleSelectedChars;

  const rawRects = Array.from(new Set(rectSource.map((item) => item.line))).map((line) => {
    const lineItems = rectSource.filter((item) => item.line === line);
    const wholeLineItems = model.chars.filter((item) => item.line === line && item.char.trim() && item.height > 0);
    const centerItems = wholeLineItems.length ? wholeLineItems : lineItems;
    const left = Math.min(...lineItems.map((item) => item.x));
    const right = Math.max(...lineItems.map((item) => item.x + item.width));
    const rawTop = Math.min(...lineItems.map((item) => item.y));
    const rawBottom = Math.max(...lineItems.map((item) => item.y + item.height));
    const heights = centerItems.map((item) => item.height).filter((height) => Number.isFinite(height) && height > 0);
    const center = median(centerItems.map((item) => item.y + item.height / 2));
    const visualHeight = model.source === "pdfium" ? Math.max(4, median(heights) * 1.08) : rawBottom - rawTop;
    const top = model.source === "pdfium" ? center - visualHeight / 2 : rawTop;
    const bottom = model.source === "pdfium" ? center + visualHeight / 2 : rawBottom;
    const verticalPadding = model.source === "pdfium" ? Math.max(1, visualHeight * 0.08) : Math.max(2, (bottom - top) * 0.14);
    return {
      x: left / pageSize.width,
      y: Math.max(0, top - verticalPadding) / pageSize.height,
      width: (right - left) / pageSize.width,
      height: (Math.min(pageSize.height, bottom + verticalPadding) - Math.max(0, top - verticalPadding)) / pageSize.height
    };
  });
  const rects = tightenNormalizedSelectionRects(rawRects, pageSize);
  const selectedText = buildSelectionTextFromModel(model, start, end);
  if (!selectedText || !rects.length) return null;
  return {
    text: selectedText,
    rects,
    range: {
      start,
      end,
      text: selectedText
    }
  };
}

function buildCustomTextSelection(
  model: TextPageModel | null,
  startIndex: number,
  endIndex: number,
  pageSize: { width: number; height: number }
) {
  const selection = buildTextSelectionGeometry(model, startIndex, endIndex, pageSize);
  if (!selection) return null;
  const firstRect = selection.rects[0];
  return {
    ...selection,
    toolbarPoint: {
      left: pageSize.width * (firstRect.x + firstRect.width / 2),
      top: pageSize.height * firstRect.y
    }
  };
}

function buildSelectionTextFromModel(model: TextPageModel, start: number, end: number) {
  if (model.source !== "pdfium") return normalizeCopiedTextLineBreaks(model.text.slice(start, end).replace(/\s+\n/g, "\n"));

  const selectedChars = model.chars
    .filter((char) => char.index >= start && char.index < end && char.char.trim())
    .sort((left, right) => left.line - right.line || left.index - right.index);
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

function expandAnnotationRects(rects: AnnotationRect[]): AnnotationRect[] {
  if (rects.length === 0) return rects;

  const indexedRects = rects.map((rect, index) => ({ rect, index }));
  const sortedRects = [...indexedRects].sort((left, right) => {
    const leftCenter = left.rect.y + left.rect.height / 2;
    const rightCenter = right.rect.y + right.rect.height / 2;
    return leftCenter - rightCenter || left.rect.x - right.rect.x;
  });
  const medianHeight = median(sortedRects.map(({ rect }) => rect.height).filter((height) => height > 0));
  const joinGap = medianHeight * 0.86;
  const expanded = new Array<AnnotationRect>(rects.length);

  sortedRects.forEach(({ rect, index }, sortedIndex) => {
    const verticalExtra = rect.height * 0.78;
    const horizontalExtra = Math.min(0.004, rect.width * 0.02);
    const x = Math.max(0, rect.x - horizontalExtra / 2);
    let y = Math.max(0, rect.y - verticalExtra / 2);
    const right = Math.min(1, rect.x + rect.width + horizontalExtra / 2);

    let bottom = Math.min(1, rect.y + rect.height + verticalExtra / 2);
    const previous = sortedRects[sortedIndex - 1]?.rect;
    const next = sortedRects[sortedIndex + 1]?.rect;

    if (previous) {
      const previousBottom = previous.y + previous.height;
      const gap = rect.y - previousBottom;
      if (gap > 0 && gap <= joinGap) y = Math.max(0, previousBottom + gap / 2);
    }
    if (next) {
      const currentBottom = rect.y + rect.height;
      const gap = next.y - currentBottom;
      if (gap > 0 && gap <= joinGap) bottom = Math.min(1, currentBottom + gap / 2);
    }

    expanded[index] = {
      x,
      y,
      width: right - x,
      height: bottom - y
    };
  });

  return expanded;
}

function buildPdfiumNativeSelection(result: PdfiumTextSelectionResult, pageSize: { width: number; height: number }) {
  if (result.empty || !result.text?.trim() || !result.rects?.length) return null;
  const rawRects = result.rects.map((rect) => ({
    x: rect.x / pageSize.width,
    y: rect.y / pageSize.height,
    width: rect.width / pageSize.width,
    height: rect.height / pageSize.height
  }));
  const rects = tightenNormalizedSelectionRects(rawRects, pageSize);
  const firstRect = rects[0];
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
    rects,
    range,
    toolbarPoint: {
      left: pageSize.width * (firstRect.x + firstRect.width / 2),
      top: pageSize.height * firstRect.y
    }
  };
}

function tightenNormalizedSelectionRects(rects: AnnotationRect[], pageSize: { width: number; height: number }) {
  if (rects.length <= 1) return rects;
  const validHeights = rects
    .map((rect) => rect.height * pageSize.height)
    .filter((height) => Number.isFinite(height) && height > 0);
  const medianHeight = median(validHeights);
  if (!medianHeight) return rects;

  return rects.map((rect) => {
    const rawHeight = rect.height * pageSize.height;
    const targetHeight = Math.max(4, Math.min(rawHeight, medianHeight * 0.86));
    const targetHeightRatio = targetHeight / pageSize.height;
    const center = rect.y + rect.height / 2;
    return {
      ...rect,
      y: center - targetHeightRatio / 2,
      height: targetHeightRatio
    };
  });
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
  textModel?: TextPageModel | null,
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

    resolvedAnnotationRects(annotation, textModel ?? null, cssSize).forEach((rect) => {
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
  const [paper, setPaper] = useState<PaperSource | null>(null);
  const [pdfData, setPdfData] = useState<ArrayBuffer | null>(null);
  const [paperKey, setPaperKey] = useState<string | null>(null);
  const [pdf, setPdf] = useState<PdfDocument | null>(null);
  const [reading, setReading] = useState<ReadingState>(() => ({ ...initialReadingState, ...loadViewPreferences() }));
  const [activePage, setActivePage] = useState(1);
  const [pageDraft, setPageDraft] = useState("1");
  const [pageSizes, setPageSizes] = useState<PageSizeMap>({});
  const [textModelsByPage, setTextModelsByPage] = useState<Record<number, TextPageModel>>({});
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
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
  const saveSnapshotRef = useRef<DocumentSaveDraft | null>(null);

  const saveDocumentNow = useCallback(() => {
    const snapshot = saveSnapshotRef.current;
    if (snapshot) storage.saveDocument(snapshot);
  }, []);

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
    if (!window.pdfReadingStorage) return;

    const updateScale = () => setAppMetrics(getAppMetrics());
    updateScale();
    window.addEventListener("resize", updateScale);
    return () => window.removeEventListener("resize", updateScale);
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
      setError(t("selectPdfError"));
      return;
    }

    const nextPaperKey = getPaperKey(file);
    const savedDocument = storage.loadDocument(nextPaperKey);
    currentFileRef.current = file;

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
    setReading((state) => ({ ...initialReadingState, spreadMode: state.spreadMode, flowMode: state.flowMode }));

    setPaper((previous) => {
      if (previous) URL.revokeObjectURL(previous.objectUrl);
      return {
        id: crypto.randomUUID(),
        name: file.name,
        size: file.size,
        openedAt: new Date().toISOString(),
        objectUrl: URL.createObjectURL(file)
      };
    });

    file.arrayBuffer()
      .then((data) => {
        if (currentFileRef.current === file) setPdfData(data);
      })
      .catch(() => undefined);
  }, [saveDocumentNow]);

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
        setPdf(document);
        setReading((state) => {
          return {
            ...state,
            currentPage: 1,
            pageCount: document.numPages,
            scale: state.scale,
            rotation: state.rotation,
            spreadMode: state.spreadMode,
            flowMode: state.flowMode
          };
        });
        setActivePage(1);
      })
      .catch(() => {
        if (!isCancelled) setError(t("loadPdfError"));
      })
      .finally(() => {
        if (!isCancelled) setIsLoading(false);
      });

    return () => {
      isCancelled = true;
      loadingTask.destroy();
    };
  }, [paper, t]);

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

    saveSnapshotRef.current = {
      paperKey,
      annotations,
      sheetNotes,
      assistantHistory,
      reading: {
        currentPage: reading.currentPage,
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

  const normalizeDisplayPage = useCallback(
    (page: number, state = reading) => {
      const clamped = Math.min(Math.max(page, 1), Math.max(state.pageCount, 1));
      if (state.flowMode === "paged" && state.spreadMode === "double") {
        return clamped % 2 === 0 ? Math.max(1, clamped - 1) : clamped;
      }
      return clamped;
    },
    [reading]
  );

  const goToPage = (page: number) => {
    const targetPage = Math.min(Math.max(page, 1), Math.max(reading.pageCount, 1));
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
      const nextScale = Math.min(2.5, Math.max(0.5, Number((state.scale + delta).toFixed(2))));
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
    style: AnnotationStyle | { style?: AnnotationStyle; kind?: AnnotationKind; textRange?: TextAnnotationRange } = tool.style
  ) => {
    if (!paperKey) return;

    const rect = "rect" in geometry ? geometry.rect : geometry;
    const rects = "rect" in geometry ? geometry.rects : undefined;
    const annotationStyle = typeof style === "string" ? style : style.style ?? tool.style;
    const annotationKind = typeof style === "string" ? "area" : style.kind ?? "area";
    const textRange = typeof style === "string" ? undefined : style.textRange;
    const now = new Date().toISOString();
    const annotation: PaperAnnotation = {
      id: crypto.randomUUID(),
      paperKey,
      page,
      rect,
      rects,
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
    setPendingAnnotationId(annotation.id);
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
    const hasPersonalKey = provider === "cloud" && Boolean(assistantSettings.apiKeys[assistantSettings.cloudProvider]?.trim());
    const item: AssistantHistoryItem = {
      id: crypto.randomUUID(),
      mode: draft.mode,
      page: draft.page,
      text: draft.text,
      question: draft.mode === "ask" ? draft.question.trim() : undefined,
      result,
      provider,
      cloudProvider: provider === "cloud" ? assistantSettings.cloudProvider : undefined,
      source: provider === "local" ? "local" : hasPersonalKey ? "personal" : "free",
      createdAt: new Date().toISOString()
    };
    setAssistantHistory((items) => [item, ...items].slice(0, 10));
  }, [assistantSettings.apiKeys, assistantSettings.cloudProvider]);

  const runAssistant = useCallback(async () => {
    if (!assistantDraft) return;
    if (assistantDraft.mode === "ask" && !assistantDraft.question.trim()) {
      setAssistantDraft({ ...assistantDraft, status: "error", error: t("enterQuestionError"), result: "", provider: null });
      return;
    }

    const provider: AssistantDraft["provider"] =
      assistantDraft.mode === "ask" || assistantSettings.providerMode !== "local" ? "cloud" : "local";
    const shouldShowLocalTranslationNotice =
      provider === "local" && assistantDraft.mode === "translate" && !hasShownLocalTranslationNoticeRef.current;
    if (shouldShowLocalTranslationNotice) hasShownLocalTranslationNoticeRef.current = true;
    setAssistantDraft({
      ...assistantDraft,
      status: "loading",
      error: "",
      result: "",
      provider,
      notice: shouldShowLocalTranslationNotice ? t("localModelNotice") : ""
    });

    try {
      const result =
        provider === "cloud"
          ? await runCloudAssistant(assistantDraft, assistantSettings)
          : assistantDraft.mode === "translate"
            ? await runLocalTranslation(
                assistantDraft.text,
                assistantSettings.sourceLanguage,
                assistantSettings.targetLanguage
              )
            : await Promise.reject(new Error(t("cloudQuestionRequired")));

      setAssistantDraft((current) =>
        current ? { ...current, status: "done", result, error: "", provider, notice: "" } : current
      );
      addAssistantHistory(assistantDraft, result, provider);
      window.pdfReadingAssistant?.quota?.().then(setFreeQuota).catch(() => undefined);
    } catch (errorValue) {
      const message = localizeErrorMessage(appLanguage, getUserFacingErrorMessage(errorValue));
      if (assistantSettings.providerMode === "auto" && provider === "cloud" && assistantDraft.mode === "translate") {
        try {
          const shouldShowFallbackNotice = !hasShownLocalTranslationNoticeRef.current;
          if (shouldShowFallbackNotice) hasShownLocalTranslationNoticeRef.current = true;
          if (shouldShowFallbackNotice) {
            setAssistantDraft((current) =>
              current ? { ...current, provider: "local", notice: t("localModelNotice") } : current
            );
          }
          const result = await runLocalTranslation(
            assistantDraft.text,
            assistantSettings.sourceLanguage,
            assistantSettings.targetLanguage
          );
          setAssistantDraft((current) =>
            current ? { ...current, status: "done", result, error: "", provider: "local", notice: "" } : current
          );
          addAssistantHistory(assistantDraft, result, "local");
          return;
        } catch {
          // Keep the first cloud error visible when both routes fail.
        }
      }

      setAssistantDraft((current) =>
        current ? { ...current, status: "error", result: "", error: message, provider, notice: "" } : current
      );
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
          <div>
            <strong>Mutsumi</strong>
            <span>{paper ? paper.name : t("localWorkspace")}</span>
          </div>
          <button className="brand-open-button" title={t("settings")} onClick={() => setSettingsOpen(true)}>
            <SlidersHorizontal size={17} />
          </button>
          <button className="brand-open-button" title={t("openPdf")} onClick={() => fileInputRef.current?.click()}>
            <FolderOpen size={17} />
          </button>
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
          <ToolButton icon={<Highlighter size={17} />} label={t("highlight")} styleName="highlight" tool={tool} onSelect={(style) => setTool((current) => ({ ...current, style, mode: "annotate" }))} />
          <ToolButton icon={<Underline size={17} />} label={t("underline")} styleName="underline" tool={tool} onSelect={(style) => setTool((current) => ({ ...current, style, mode: "annotate" }))} />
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
                  onChange={setAssistantDraft}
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
            pdf={pdf}
            pdfData={pdfData}
            reading={reading}
            canvasPixelRatio={canvasPixelRatio}
            isLoading={isLoading}
            error={error}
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
              setAssistantDraft(null);
            }}
            onClearTextSelection={() => {
              setTextSelection(null);
              setAssistantDraft(null);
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
                setAssistantDraft(createAssistantDraft("translate", textSelection.text, textSelection.page));
                setLeftOpen(true);
                setLeftPanelView("ai");
                setTextSelection(null);
              }}
              onAsk={() => {
                setAssistantDraft(createAssistantDraft("ask", textSelection.text, textSelection.page));
                setLeftOpen(true);
                setLeftPanelView("ai");
                setTextSelection(null);
              }}
              onHighlight={() => {
                if (!textSelection.rects?.length) return;
                const rects = expandAnnotationRects(textSelection.rects);
                addAnnotation(
                  textSelection.page,
                  {
                    rect: boundingAnnotationRect(rects),
                    rects
                  },
                  textSelection.range
                    ? {
                        style: "highlight",
                        kind: "text",
                        textRange: textSelection.range
                      }
                    : "highlight"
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
          settings={assistantSettings}
          onClose={() => setSettingsOpen(false)}
          onLanguageChange={setAppLanguage}
          onSettingsChange={setAssistantSettings}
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
  styleName: AnnotationStyle;
  tool: AnnotationTool;
  onSelect: (style: AnnotationStyle) => void;
}) {
  return (
    <button className={tool.mode === "annotate" && tool.style === styleName ? "active" : ""} title={label} onClick={() => onSelect(styleName)}>
      {icon}
    </button>
  );
}

function styleLabel(style: AnnotationStyle, t: (key: string) => string) {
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
        .map((delta) => Math.min(2.5, Math.max(0.5, Number((reading.scale + delta).toFixed(2)))))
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
  const [colorPanelOpen, setColorPanelOpen] = useState(false);
  const [textModel, setTextModel] = useState<TextPageModel | null>(null);
  const [renderEngine, setRenderEngine] = useState<"pdfium" | "pdfjs" | "pdfjs-fallback" | "pending">("pending");
  const [textSelectionDraft, setTextSelectionDraft] = useState<{ start: number; end: number } | null>(null);
  const dragStartRef = useRef<{ x: number; y: number } | null>(null);
  const textDragStartRef = useRef<number | null>(null);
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
        const shouldUseOcrModel = rawTextModel ? shouldTryOcrFallback(rawTextModel) : true;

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
                const alignedModel = alignTextModelYToReference(candidateModel, fallbackModel);
                const nextModel =
                  isReadableTextModel(alignedModel.text) && isSpatiallyReliableTextModel(alignedModel, fallbackModel)
                    ? alignedModel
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
    applyCanvasHighlights(overlayContext, pageSize, overlayPixelRatio, annotations, textModel, canvasRef.current);
  }, [annotations, canvasPixelRatio, pageSize.height, pageSize.width, renderEngine, textModel]);

  useEffect(() => () => {
    if (textSelectionFrameRef.current !== null) cancelAnimationFrame(textSelectionFrameRef.current);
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

  return (
    <div
      className="page-layer"
      data-page-number={pageNumber}
      data-render-engine={renderEngine}
      style={{ width: pageSize.width, height: pageSize.height, "--text-hit-slop": `${Math.min(0.02 + reading.scale * 0.018, 0.065)}em` } as CSSProperties}
      onPointerDown={(event) => {
        if (!pageSize.width || event.button !== 0) return;
        onClearSelection();
        if (tool.mode === "select") {
          if (textSelection) onClearTextSelection();
          return;
        }
        event.currentTarget.setPointerCapture(event.pointerId);
        const point = getPoint(event);
        dragStartRef.current = point;
        setDraftGeometry({ rect: normalizeRect(point, point) });
      }}
      onPointerMove={(event) => {
        if (tool.mode === "select") return;
        if (!dragStartRef.current) return;
        setDraftGeometry({ rect: normalizeRect(dragStartRef.current, getPoint(event)) });
      }}
      onPointerUp={(event) => {
        if (tool.mode === "select") return;
        if (!dragStartRef.current) return;
        const startPoint = dragStartRef.current;
        const endPoint = getPoint(event);
        const rect = normalizeRect(startPoint, endPoint);
        dragStartRef.current = null;
        setDraftGeometry(null);
        if (rect.width > 0.01 && rect.height > 0.006) {
          onCreateAnnotation(pageNumber, rect);
        }
      }}
    >
      <canvas ref={canvasRef} />
      <canvas className="highlight-canvas" ref={highlightCanvasRef} />
      <div
        className={`textLayer text-layer ${tool.mode === "select" ? "selectable" : ""}`}
        ref={textLayerRef}
        onPointerDown={(event) => {
          if (tool.mode !== "select") return;
          event.preventDefault();
          event.stopPropagation();
          onClearSelection();
          if (textSelection) {
            onClearTextSelection();
            return;
          }
          const point = getPoint(event);
          const start = hitTestTextChar(textModel, point, "start");
          if (start === null) {
            onClearTextSelection();
            return;
          }
          event.currentTarget.setPointerCapture(event.pointerId);
          textDragStartRef.current = start;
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
          const normalEnd = hitTestTextChar(textModel, point);
          const affinity = normalEnd !== null && normalEnd < textDragStartRef.current ? "backwardEnd" : "forwardEnd";
          const end = hitTestTextChar(textModel, point, affinity);
          if (end !== null) {
            textDragEndRef.current = end;
            if (Math.abs(end - textDragStartRef.current) > 0) {
              updateTextSelectionDraft({ start: textDragStartRef.current, end });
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
          const normalEnd = hitTestTextChar(textModel, point);
          const affinity = normalEnd !== null && normalEnd < textDragStartRef.current ? "backwardEnd" : "forwardEnd";
          const end = hitTestTextChar(textModel, point, affinity) ?? textDragEndRef.current;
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
          const customSelection = end === null ? null : buildCustomTextSelection(textModel, dragStart, end, pageSize);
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
            page: pageNumber,
            rects: selection.rects,
            range: selection.range,
            position: {
              left: bounds.left + selection.toolbarPoint.left,
              top: Math.max(8, bounds.top + selection.toolbarPoint.top - 42)
            }
          });
        }}
      />
      <div className="annotation-visual-layer">
        {annotations.map((annotation) => (
          <AnnotationVisual annotation={annotation} key={annotation.id} pageSize={pageSize} textModel={textModel} />
        ))}
      </div>
      {tool.mode === "select" && textSelectionDraft && (
        <div className="custom-text-selection-layer">
          {buildCustomTextSelection(
            textModel,
            textSelectionDraft.start,
            textSelectionDraft.end,
            pageSize
          )?.rects.map((rect, index) => (
            <div className="custom-text-selection" key={index} style={textSelectionRectToStyle(rect, pageSize)} />
          ))}
        </div>
      )}
      {tool.mode === "select" && !textSelectionDraft && textSelection?.rects?.length ? (
        <div className="custom-text-selection-layer">
          {textSelection.rects.map((rect, index) => (
            <div className="custom-text-selection settled" key={index} style={textSelectionRectToStyle(rect, pageSize)} />
          ))}
        </div>
      ) : null}
      <div className="annotation-layer">
        {getAnnotationClickOrder(annotations).map((annotation, orderIndex) => {
          const noteIndex = noteOrder.findIndex((item) => item.id === annotation.id) + 1;
          return (
            <button
              className={`annotation-mark ${annotation.style} ${annotationRects(annotation).length > 1 ? "multi" : ""} ${activeAnnotationId === annotation.id ? "active" : ""}`}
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
              {annotation.hasNote && <span style={noteBadgeStyle(pageSize)}>{noteIndex}</span>}
            </button>
          );
        })}
        {pendingAnnotationId && annotations.some((annotation) => annotation.id === pendingAnnotationId && !annotation.hasNote) && (
          <button
            className="add-note-bubble"
            style={bubbleStyle(annotations.find((annotation) => annotation.id === pendingAnnotationId), pageSize)}
            title={t("addNote")}
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => {
              event.stopPropagation();
              onCreateNote(pendingAnnotationId);
            }}
          >
            <MessageSquarePlus size={15} />
          </button>
        )}
        {activeAnnotationId && annotations.some((annotation) => annotation.id === activeAnnotationId) && (
          <div
            className="annotation-action-popover"
            style={popoverStyle(annotations.find((annotation) => annotation.id === activeAnnotationId), pageSize)}
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => event.stopPropagation()}
          >
            <div className="annotation-action-row">
              <button title={t("addOrOpenNote")} onClick={() => onCreateNote(activeAnnotationId)}>
                <MessageSquarePlus size={15} />
                {t("note")}
              </button>
              <button className="danger" title={t("deleteAnnotation")} onClick={() => onDeleteAnnotation(activeAnnotationId)}>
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
                  const currentColor = annotations.find((annotation) => annotation.id === activeAnnotationId)?.color;
                  return (
                    <button
                      className={`annotation-color-swatch ${currentColor === color ? "active" : ""}`}
                      key={color}
                      style={{ "--swatch-color": color } as CSSProperties}
                      title={t("changeColor")}
                      onClick={() => {
                        onChangeAnnotationColor(activeAnnotationId, color);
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
          <div className={`annotation-draft ${tool.style}`} style={markStyle({ ...draftGeometry, id: "draft", paperKey: "", page: pageNumber, color: tool.color, style: tool.style, kind: "area", hasNote: false, note: "", createdAt: "", updatedAt: "" }, pageSize)} />
        )}
      </div>
    </div>
  );
}

function AnnotationVisual({
  annotation,
  pageSize,
  textModel
}: {
  annotation: PaperAnnotation;
  pageSize: { width: number; height: number };
  textModel?: TextPageModel | null;
}) {
  if (annotation.style === "highlight") return null;
  const rects = resolvedAnnotationRects(annotation, textModel ?? null, pageSize);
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
  settings,
  onClose,
  onLanguageChange,
  onSettingsChange
}: {
  freeQuota: FreeQuota | null;
  language: AppLanguage;
  settings: AssistantSettings;
  onClose: () => void;
  onLanguageChange: (language: AppLanguage) => void;
  onSettingsChange: (settings: AssistantSettings) => void;
}) {
  const theme: AppTheme = "default";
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

  const updateApiKey = (provider: CloudProvider, value: string) => {
    onSettingsChange({
      ...settings,
      apiKeys: {
        ...settings.apiKeys,
        [provider]: value
      }
    });
  };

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
          <div>
            <h2>{t("settings")}</h2>
            <p>{t("localPreferences")}</p>
          </div>
          <button title={t("closeSettings")} onClick={onClose}>
            <X size={17} />
          </button>
        </header>

        <div className="settings-section">
          <div className="settings-section-title">
            <h3>{t("theme")}</h3>
            <span>{t("defaultThemeOnly")}</span>
          </div>
          <label className="settings-field">
            <span>{t("theme")}</span>
            <select value={theme} disabled>
              <option value="default">{t("defaultTheme")}</option>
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
          <div className="api-key-row">
            <div className="api-key-heading">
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
            <h3>{t("api")}</h3>
            <span>{t("apiDescription")}</span>
          </div>
          <div className="api-key-row">
            <div className="api-key-heading">
              <strong>{t("freeQuota")}</strong>
              <span className={freeQuota ? "set" : ""}>
                {freeQuota
                  ? t("freeQuotaRemaining", { remaining: freeQuota.remaining, limit: freeQuota.limit })
                  : t("freeQuotaUnavailable")}
              </span>
            </div>
            <span className="api-key-description">{t("defaultFreeModel")}</span>
          </div>
          <div className="api-key-list">
            {Object.entries(cloudProviderPresets).map(([provider, preset]) => {
              const typedProvider = provider as CloudProvider;
              const value = settings.apiKeys[typedProvider] ?? "";
              const isSet = Boolean(value.trim());
              return (
                <div className="api-key-row" key={provider}>
                  <div className="api-key-heading">
                    <strong>{preset.label}</strong>
                    <span className={isSet ? "set" : ""}>{isSet ? t("configured") : t("notConfigured")}</span>
                  </div>
                  <div className="api-key-control">
                    <input
                      type="password"
                      value={value}
                      placeholder={t("apiKeyPlaceholder", { provider: preset.label })}
                      onChange={(event) => updateApiKey(typedProvider, event.target.value)}
                    />
                    <button disabled={!isSet} onClick={() => updateApiKey(typedProvider, "")}>
                      {t("clear")}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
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
    onChange({ ...assistantDraft, mode, status: "idle", result: "", error: "", provider: null });
  const runDisabled = assistantDraft.status === "loading" || (assistantDraft.mode === "ask" && !assistantDraft.question.trim());
  const isAskMode = assistantDraft.mode === "ask";
  const showCloudSettings = isAskMode || settings.providerMode !== "local";
  const selectedProvider = cloudProviderPresets[settings.cloudProvider];
  const hasPersonalKey = Boolean(settings.apiKeys[settings.cloudProvider]?.trim());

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
          onChange={(event) => onChange({ ...assistantDraft, question: event.target.value })}
        />
      )}
      <section className="ai-settings">
        {!isAskMode && (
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
        )}
        {showCloudSettings && (
          <label>
            <span>{t("model")}</span>
            <select
              value={settings.cloudProvider}
              onChange={(event) => onSettingsChange({ ...settings, cloudProvider: event.target.value as CloudProvider })}
            >
              {Object.entries(cloudProviderPresets).map(([provider, preset]) => (
                <option key={provider} value={provider}>
                  {preset.label}
                </option>
              ))}
            </select>
          </label>
        )}
      </section>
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
        ) : (
          <p>
            {!hasPersonalKey
              ? t("freeModelHint", { provider: selectedProvider.label })
              : assistantDraft.mode === "translate"
                ? t("autoModelHint", { provider: selectedProvider.label })
                : t("askModelHint", { provider: selectedProvider.label })}
          </p>
        )}
      </div>
      {historyList}
    </div>
  );
}

function assistantHistorySourceLabel(item: AssistantHistoryItem, t: (key: string, params?: TranslationParams) => string) {
  if (item.source === "local") return t("localSource");
  const provider = item.cloudProvider ? cloudProviderPresets[item.cloudProvider]?.label : "Qwen";
  return `${provider} / ${item.source === "personal" ? t("ownApi") : t("freeQuotaSource")}`;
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

function resolvedAnnotationRects(
  annotation: PaperAnnotation,
  _textModel: TextPageModel | null,
  _pageSize: { width: number; height: number }
) {
  return annotationRects(annotation);
}

function annotationAnchorRect(annotation: PaperAnnotation, edge: "start" | "end") {
  const rects = annotationRects(annotation);
  return edge === "end" ? rects[rects.length - 1] : rects[0];
}

function textSelectionRectToStyle(rect: AnnotationRect, pageSize: { width: number; height: number }) {
  const top = rect.y * pageSize.height;
  const height = rect.height * pageSize.height;
  const center = top + height / 2;
  const targetHeight = Math.max(height * 1.05, 19);
  const visualTop = Math.max(0, center - targetHeight / 2);
  const visualBottom = Math.min(pageSize.height, center + targetHeight / 2);
  return {
    left: rect.x * pageSize.width,
    top: visualTop,
    width: rect.width * pageSize.width,
    height: visualBottom - visualTop
  };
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
    "--highlight-color": highlightDisplayColor(color)
  } as CSSProperties;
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
  const rect = annotation.rect;
  return Math.max(0, rect.width) * Math.max(0, rect.height);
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
    "--highlight-color": highlightDisplayColor(color)
  } as CSSProperties;
}

function segmentStyle(annotation: PaperAnnotation, rect: AnnotationRect, pageSize: { width: number; height: number }) {
  return segmentStyleForRect(annotation.rect, annotation.color, rect, pageSize);
}















