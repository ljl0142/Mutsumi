import type { AssistantSettings, DocumentSaveData, PaperAnnotation } from "./types";

const namespace = "pdf-reading";
const documentVersion = 2;

type DesktopStorageBridge = {
  loadDocument: (paperKey: string) => DocumentSaveData | null;
  saveDocument: (data: DocumentSaveData) => boolean;
  loadAssistantSettings: () => Partial<AssistantSettings> | null;
  saveAssistantSettings: (settings: AssistantSettings) => boolean;
};

type DesktopTranslatorBridge = {
  translate: (request: { text: string; sourceLanguage: string; targetLanguage: string }) => Promise<string>;
};

type DesktopAssistantBridge = {
  run: (request: {
    mode: "translate" | "ask";
    provider: "gpt" | "gemini" | "deepseek" | "qwen";
    text: string;
    page: number;
    question?: string;
    targetLanguage: string;
  }) => Promise<string>;
  quota: () => Promise<{ month: string; used: number; limit: number; remaining: number }>;
};

type DesktopTextBridge = {
  extractPage: (request: {
    data: ArrayBuffer;
    page: number;
    scale: number;
    rotation: number;
  }) => Promise<unknown>;
  selectText: (request: {
    data: ArrayBuffer;
    page: number;
    scale: number;
    rotation: number;
    start: { x: number; y: number };
    end: { x: number; y: number };
  }) => Promise<unknown>;
};

type DesktopRenderBridge = {
  renderPage: (request: {
    data: ArrayBuffer;
    page: number;
    scale: number;
    rotation: number;
    annotations?: Array<{
      color: string;
      style: string;
      rects: Array<{ x: number; y: number; width: number; height: number }>;
    }>;
  }) => Promise<unknown>;
};

type DesktopOcrBridge = {
  extractPage: (request: {
    data: ArrayBuffer;
    page: number;
    width: number;
    height: number;
    scale: number;
    rotation: number;
  }) => Promise<unknown>;
};

type DesktopFileBridge = {
  savePdf: (request: { defaultName: string; data: ArrayBuffer; title?: string }) => Promise<{ canceled: boolean; filePath?: string }>;
};

type DesktopAppBridge = {
  ready: () => void;
  getDataDirectory: () => Promise<{ path: string; usingCustom: boolean }>;
  chooseDataDirectory: () => Promise<{ canceled: boolean; path?: string }>;
  setDataDirectory: (payload: { path: string; migrate?: boolean }) => Promise<{ changed: boolean; path: string; restartRequired: boolean }>;
  restart: () => Promise<{ ok: boolean }>;
};

declare global {
  interface Window {
    pdfReadingStorage?: DesktopStorageBridge;
    pdfReadingTranslator?: DesktopTranslatorBridge;
    pdfReadingAssistant?: DesktopAssistantBridge;
    pdfReadingText?: DesktopTextBridge;
    pdfReadingRender?: DesktopRenderBridge;
    pdfReadingOcr?: DesktopOcrBridge;
    pdfReadingFile?: DesktopFileBridge;
    pdfReadingApp?: DesktopAppBridge;
  }
}

export const defaultAssistantSettings: AssistantSettings = {
  providerMode: "auto",
  cloudProvider: "gpt",
  apiKeys: {
    gpt: "",
    gemini: "",
    deepseek: "",
    qwen: ""
  },
  sourceLanguage: "en",
  targetLanguage: "zh"
};

function documentStorageKey(paperKey: string) {
  return `${namespace}:document:${paperKey}`;
}

function assistantSettingsKey() {
  return `${namespace}:assistant-settings`;
}

export function getPaperKey(file: File) {
  return `${file.name}:${file.size}:${file.lastModified}`;
}

function parseJson<T>(value: string | null): T | null {
  if (!value) return null;
  try {
    return JSON.parse(value) as T;
  } catch {
    return null;
  }
}

type LegacyAssistantSettings = Partial<AssistantSettings> & { apiKey?: string };

function normalizeAssistantSettings(saved?: LegacyAssistantSettings | null): AssistantSettings {
  const legacyApiKey = saved?.apiKey?.trim();
  return {
    ...defaultAssistantSettings,
    ...saved,
    apiKeys: {
      ...defaultAssistantSettings.apiKeys,
      ...(saved?.apiKeys ?? {}),
      ...(legacyApiKey ? { gpt: legacyApiKey } : {})
    }
  };
}

function normalizeAnnotation(annotation: PaperAnnotation): PaperAnnotation {
  return {
    ...annotation,
    kind: annotation.kind === "text" ? "text" : "area",
    textRange:
      annotation.kind === "text" && annotation.textRange && typeof annotation.textRange.start === "number" && typeof annotation.textRange.end === "number"
        ? {
            start: Math.max(0, Math.min(annotation.textRange.start, annotation.textRange.end)),
            end: Math.max(annotation.textRange.start, annotation.textRange.end),
            text: annotation.textRange.text
          }
        : undefined,
    hasNote: annotation.hasNote ?? annotation.note.trim().length > 0
  };
}

function normalizeDocument(saved: DocumentSaveData | null): DocumentSaveData | null {
  if (!saved || typeof saved !== "object" || !Array.isArray(saved.annotations) || !Array.isArray(saved.sheetNotes)) return null;

  return {
    ...saved,
    version: documentVersion,
    annotations: saved.annotations.map((annotation) => normalizeAnnotation(annotation as PaperAnnotation)),
    assistantHistory: saved.assistantHistory ?? []
  };
}

export const appBridge = {
  async getDataDirectory() {
    return window.pdfReadingApp?.getDataDirectory() ?? { path: "", usingCustom: false };
  },

  async chooseDataDirectory() {
    return window.pdfReadingApp?.chooseDataDirectory() ?? { canceled: true, path: undefined };
  },

  async setDataDirectory(path: string, migrate = true) {
    if (!window.pdfReadingApp?.setDataDirectory) {
      throw new Error("DATA_DIRECTORY_UNAVAILABLE");
    }
    return window.pdfReadingApp.setDataDirectory({ path, migrate });
  },

  async restart() {
    return window.pdfReadingApp?.restart?.();
  }
};

export const storage = {
  loadDocument(paperKey: string): DocumentSaveData {
    const desktopDocument = normalizeDocument(window.pdfReadingStorage?.loadDocument(paperKey) ?? null);
    if (desktopDocument) return desktopDocument;

    const savedDocument = normalizeDocument(parseJson<DocumentSaveData>(window.localStorage.getItem(documentStorageKey(paperKey))));
    if (savedDocument) return savedDocument;

    return {
      version: documentVersion,
      paperKey,
      annotations: [],
      sheetNotes: [],
      assistantHistory: [],
      updatedAt: new Date().toISOString()
    };
  },

  saveDocument(data: Omit<DocumentSaveData, "version" | "updatedAt">) {
    const payload: DocumentSaveData = {
      ...data,
      version: documentVersion,
      updatedAt: new Date().toISOString()
    };

    if (window.pdfReadingStorage?.saveDocument(payload)) return;
    window.localStorage.setItem(documentStorageKey(data.paperKey), JSON.stringify(payload));
  },

  loadAssistantSettings(): AssistantSettings {
    const desktopSettings = window.pdfReadingStorage?.loadAssistantSettings();
    if (desktopSettings) return normalizeAssistantSettings(desktopSettings);

    const saved = parseJson<LegacyAssistantSettings>(window.localStorage.getItem(assistantSettingsKey()));
    return normalizeAssistantSettings(saved);
  },

  saveAssistantSettings(settings: AssistantSettings) {
    if (window.pdfReadingStorage?.saveAssistantSettings(settings)) return;
    window.localStorage.setItem(assistantSettingsKey(), JSON.stringify(settings));
  }
};

